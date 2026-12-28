using backend.src.Data;
using backend.src.Dto.ApprovalDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using backend.src.Services.ApprovalServices;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

/// <summary>Spec UX-2026-12-27 A2.6: one Admin inbox, filterable by status so decided requests stay reviewable.</summary>
public sealed class ApprovalsInboxServiceTests
{
    private static readonly DateTime T0 = new(2026, 12, 20, 8, 0, 0, DateTimeKind.Utc);

    private static AppDbContext NewDb() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase($"approvals-inbox-{Guid.NewGuid():N}").Options);

    private static (Guid Staff, Guid Admin) Seed(AppDbContext db)
    {
        var role = new RoleModel { RoleName = RoleName.ADMIN, IsActive = true };
        var staff = new EmployeeModel { FullName = "Thu ngân A", Email = "a@test.io", Phone = "0900000001", RoleId = role.Id, Status = EmployeeStatus.ACTIVE };
        var admin = new EmployeeModel { FullName = "Admin B", Email = "b@test.io", Phone = "0900000002", RoleId = role.Id, Status = EmployeeStatus.ACTIVE };
        db.AddRange(role, staff, admin);

        // Buyback: pending + approved + draft (drafts never reached an Admin).
        db.StockReceipts.AddRange(
            new StockReceiptModel { Code = "TM-1", SourceType = StockReceiptSourceType.CUSTOMER_BUYBACK, NeedsApproval = true, Status = ApprovalStatus.PENDING_APPROVAL, TotalAmount = 500_000, CreatedBy = staff.Id, CreatedAt = T0.AddHours(1) },
            new StockReceiptModel { Code = "TM-2", SourceType = StockReceiptSourceType.CUSTOMER_BUYBACK, NeedsApproval = true, Status = ApprovalStatus.COMPLETED, TotalAmount = 700_000, CreatedBy = staff.Id, CreatedAt = T0, ApprovedBy = admin.Id, ApprovedAt = T0.AddHours(2) },
            new StockReceiptModel { Code = "TM-DRAFT", SourceType = StockReceiptSourceType.CUSTOMER_BUYBACK, NeedsApproval = true, Status = ApprovalStatus.DRAFT, CreatedBy = staff.Id, CreatedAt = T0.AddHours(9) });

        // Inventory adjustments: pending + rejected.
        var check1 = new InventoryCheckModel { CheckCode = "KK-1", CopyId = Guid.NewGuid(), CheckedBy = staff.Id, CheckedAt = T0 };
        var check2 = new InventoryCheckModel { CheckCode = "KK-2", CopyId = Guid.NewGuid(), CheckedBy = staff.Id, CheckedAt = T0 };
        db.InventoryChecks.AddRange(check1, check2);
        db.InventoryAdjustmentRequests.AddRange(
            new InventoryAdjustmentRequestModel { InventoryCheckId = check1.Id, RequestedStatus = BookCopyStatus.LOST, Reason = "x", Status = InventoryAdjustmentStatus.PENDING_APPROVAL, RequestedBy = staff.Id, RequestedAt = T0.AddHours(3) },
            new InventoryAdjustmentRequestModel { InventoryCheckId = check2.Id, RequestedStatus = BookCopyStatus.DAMAGED, Reason = "y", Status = InventoryAdjustmentStatus.REJECTED, RequestedBy = staff.Id, RequestedAt = T0.AddMinutes(30), ApprovedBy = admin.Id, ApprovedAt = T0.AddHours(4) });

        // Reversal request approved.
        db.ApprovalRequests.Add(new ApprovalRequestModel { RequestType = "ĐẢO_THANH_TOÁN", ReferenceCode = "PAY-9", TitleName = "Hóa đơn HD-9", Amount = 120_000, Reason = "quét nhầm", Status = ApprovalStatus.APPROVED, RequestedBy = staff.Id, RequestedAt = T0.AddMinutes(10), DecidedBy = admin.Id, DecidedAt = T0.AddMinutes(20) });

        // Cash variance pending, and a closed session without variance (never requested approval).
        db.CashSessions.AddRange(
            new CashSessionModel { OpenedBy = staff.Id, OpenedAt = T0, Status = CashSessionStatus.PENDING_VARIANCE_APPROVAL, ClosingExpected = 1_000_000, ClosingCounted = 950_000, VarianceSubmittedAt = T0.AddHours(5), ClosedBy = staff.Id },
            new CashSessionModel { OpenedBy = staff.Id, OpenedAt = T0, Status = CashSessionStatus.CLOSED, ClosingExpected = 10, ClosingCounted = 10 });

        // Cash adjustments: pending, plus an auto-approved one without reviewer (not an approval).
        db.CashSessionAdjustments.AddRange(
            new CashSessionAdjustmentModel { AdjustmentNo = "DC-1", CashSessionId = Guid.NewGuid(), Direction = CashAdjustmentDirection.OUT, Amount = 50_000, Reason = "r", Status = CashAdjustmentStatus.PENDING_APPROVAL, RequestedBy = staff.Id, RequestedAt = T0.AddHours(6) },
            new CashSessionAdjustmentModel { AdjustmentNo = "DC-AUTO", CashSessionId = Guid.NewGuid(), Direction = CashAdjustmentDirection.IN, Amount = 1, Reason = "r", Status = CashAdjustmentStatus.APPROVED, RequestedBy = staff.Id, RequestedAt = T0.AddHours(8) });

        // HR requests: pending + approved.
        db.HrRequests.AddRange(
            new HrRequestModel { RequestCode = "DT-1", Type = HrRequestType.LEAVE, RequesterId = staff.Id, ApplyDate = new DateOnly(2026, 12, 24), ShiftNo = 1, Reason = "nghỉ", Status = HrRequestStatus.PENDING, CreatedAt = T0.AddHours(7) },
            new HrRequestModel { RequestCode = "DT-2", Type = HrRequestType.SHIFT_SWAP, RequesterId = staff.Id, ApplyDate = new DateOnly(2026, 12, 21), ShiftNo = 1, Reason = "đổi", Status = HrRequestStatus.APPROVED, CreatedAt = T0.AddMinutes(5), ReviewedBy = admin.Id, ReviewedAt = T0.AddHours(1) });

        db.SaveChanges();
        return (staff.Id, admin.Id);
    }

    [Fact]
    public async Task Default_status_lists_only_pending_requests_newest_first_with_requester_names()
    {
        await using var db = NewDb();
        Seed(db);

        var inbox = await new ApprovalsInboxService(db).GetInboxAsync(new ApprovalInboxQuery());

        Assert.Equal(["DT-1", "DC-1", "CA-20261220-0800", "KK-1", "TM-1"], inbox.Items.Select(i => i.ReferenceCode));
        Assert.All(inbox.Items, i => Assert.Equal(ApprovalInboxStatuses.Pending, i.Status));
        Assert.All(inbox.Items, i => Assert.Equal("Thu ngân A", i.RequestedByName));
        Assert.Equal(5, inbox.TotalCount);
        var variance = inbox.Items.Single(i => i.Type == ApprovalInboxTypes.CashVariance);
        Assert.Equal(-50_000, variance.Amount);
        var adjustment = inbox.Items.Single(i => i.Type == ApprovalInboxTypes.CashAdjustment);
        Assert.NotNull(adjustment.ParentId);
        Assert.Equal(db.CashSessionAdjustments.Single(x => x.AdjustmentNo == "DC-1").CashSessionId, adjustment.ParentId);
        Assert.Null(variance.ParentId);
    }

    [Fact]
    public async Task Decided_requests_stay_visible_under_approved_rejected_and_all()
    {
        await using var db = NewDb();
        Seed(db);
        var service = new ApprovalsInboxService(db);

        var approved = await service.GetInboxAsync(new ApprovalInboxQuery(Status: "approved"));
        Assert.Equal(["DT-2", "PAY-9", "TM-2"], approved.Items.Select(i => i.ReferenceCode).OrderBy(c => c, StringComparer.Ordinal));
        Assert.All(approved.Items, i => Assert.Equal("Admin B", i.DecidedByName));
        Assert.Contains(approved.Items, i => i.Title == "Đảo thanh toán · Hóa đơn HD-9");

        var rejected = await service.GetInboxAsync(new ApprovalInboxQuery(Status: "REJECTED"));
        var single = Assert.Single(rejected.Items);
        Assert.Equal("KK-2", single.ReferenceCode);
        Assert.Equal("Điều chỉnh kho → Hư hỏng", single.Title);
        Assert.False(single.BulkApprovable);

        var all = await service.GetInboxAsync(new ApprovalInboxQuery(Status: "ALL"));
        Assert.Equal(9, all.TotalCount);
        Assert.DoesNotContain(all.Items, i => i.ReferenceCode is "TM-DRAFT" or "DC-AUTO");
    }

    [Fact]
    public async Task Type_filter_paging_pending_counts_and_bulk_flags()
    {
        await using var db = NewDb();
        Seed(db);
        var service = new ApprovalsInboxService(db);

        var hr = await service.GetInboxAsync(new ApprovalInboxQuery(Type: "hr_request", Status: "ALL"));
        Assert.Equal(["DT-1", "DT-2"], hr.Items.Select(i => i.ReferenceCode));
        Assert.True(hr.Items[0].BulkApprovable);
        Assert.False(hr.Items[1].BulkApprovable);

        var page2 = await service.GetInboxAsync(new ApprovalInboxQuery(Page: 2, PageSize: 2));
        Assert.Equal(["CA-20261220-0800", "KK-1"], page2.Items.Select(i => i.ReferenceCode));
        Assert.Equal(3, page2.TotalPages);

        var pending = page2.PendingByType.ToDictionary(c => c.Type, c => c.Pending);
        Assert.Equal(1, pending[ApprovalInboxTypes.Buyback]);
        Assert.Equal(1, pending[ApprovalInboxTypes.InventoryAdjustment]);
        Assert.Equal(0, pending[ApprovalInboxTypes.Reversal]);
        Assert.Equal(1, pending[ApprovalInboxTypes.HrRequest]);
        Assert.Equal(1, pending[ApprovalInboxTypes.CashAdjustment]);
    }

    [Fact]
    public async Task Unknown_status_or_type_is_rejected_and_the_endpoint_is_admin_only()
    {
        await using var db = NewDb();
        var service = new ApprovalsInboxService(db);
        await Assert.ThrowsAsync<BadRequestException>(() => service.GetInboxAsync(new ApprovalInboxQuery(Status: "DONE")));
        await Assert.ThrowsAsync<BadRequestException>(() => service.GetInboxAsync(new ApprovalInboxQuery(Type: "PAYROLL")));

        var item = Assert.Single(RolePermissionService.Defaults, x => x.PermissionCode == "ApprovalsInbox.GetInbox");
        Assert.True(item.AdminOnly);
        Assert.False(item.CashierAllowed);
        Assert.False(item.WarehouseAllowed);
    }
}
