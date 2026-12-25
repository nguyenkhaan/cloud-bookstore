using backend.src.Data;
using backend.src.Dto.ApprovalDto;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.SaleDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using backend.src.Services.ApprovalServices;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public class ApprovalRegressionTests
{
    private static readonly DateTime Now = new(2026, 12, 26, 10, 0, 0, DateTimeKind.Utc);
    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(Now);
    }

    private static AppDbContext CreateDb() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    [Fact]
    public async Task DamageApproval_UsesLatestRequestCreatorAndTime_InsteadOfRentalCreator()
    {
        await using var db = CreateDb();
        var rentalCreator = new EmployeeModel { FullName = "Rental creator", Email = "rental@test.io" };
        var firstRequester = Guid.NewGuid();
        var requester = new EmployeeModel { FullName = "Actual requester", Email = "request@test.io" };
        var slip = new RentalSlipModel { CreatedBy = rentalCreator.Id, CreatedAt = Now.AddDays(-7), SlipNo = "REPRO-01" };
        var line = new RentalLineModel { SlipId = slip.Id, BookPriceSnapshot = 100000 };
        db.Employees.AddRange(rentalCreator, requester);
        db.RentalSlips.Add(slip);
        db.RentalLines.Add(line);
        db.AuditLogs.Add(new AuditLogModel { EntityType = DamagePenaltyApprovalService.AuditEntityType,
            EntityId = line.Id, Action = "DAMAGE_PENALTY_APPROVAL_CREATE", ActorId = firstRequester, OccurredAt = DateTime.UtcNow.AddDays(-1) });
        await db.SaveChangesAsync();
        var service = new DamagePenaltyApprovalService(db, new AuditLogService(db), new FixedClock());
        var actor = new AuditLogContext(requester.Id, null);
        var created = await service.CreateAsync(new CreateDamagePenaltyApprovalRequestDto(
            line.Id, "Hỏng", 50, 50000, "Ngoại lệ"), actor);
        var creation = await db.AuditLogs.SingleAsync(a => a.ActorId == requester.Id);
        Assert.Equal(requester.Id, created.RequestedBy);
        Assert.Equal(requester.FullName, created.RequestedByName);
        Assert.Equal(creation.OccurredAt, created.RequestedAt);
        var listed = Assert.Single((await service.GetPagedAsync(new ApprovalQuery())).Items);
        Assert.Equal(created.RequestedBy, listed.RequestedBy);
        Assert.Equal(created.RequestedAt, listed.RequestedAt);
        Assert.Equal(requester.FullName, listed.RequestedByName);
        await Assert.ThrowsAsync<ForbiddenException>(() => service.UpdateStatusAsync(line.Id,
            new UpdateApprovalStatusRequestDto(ApprovalStatus.APPROVED, "Tự duyệt"), true, actor));
        Assert.Null((await db.RentalLines.FindAsync(line.Id))!.DamageApprovedBy);
        var approved = await service.UpdateStatusAsync(line.Id,
            new UpdateApprovalStatusRequestDto(ApprovalStatus.APPROVED, "Duyệt"), true,
            new AuditLogContext(rentalCreator.Id, null));
        Assert.Equal(rentalCreator.Id, approved.ApprovedBy);
    }

    [Fact]
    public async Task DamageApproval_MissingCreationAudit_BlocksDecisionUntilResubmitted()
    {
        await using var db = CreateDb();
        var line = new RentalLineModel { DamageNeedsApproval = true, BookPriceSnapshot = 100000 };
        db.RentalLines.Add(line);
        await db.SaveChangesAsync();
        var service = new DamagePenaltyApprovalService(db, new AuditLogService(db), new FixedClock());
        await Assert.ThrowsAsync<ConflictException>(() => service.UpdateStatusAsync(line.Id,
            new UpdateApprovalStatusRequestDto(ApprovalStatus.APPROVED, "Duyệt"), true,
            new AuditLogContext(Guid.NewGuid(), null)));
        Assert.Null(line.DamageApprovedBy);
    }

    [Theory]
    [InlineData(23.999, true)]
    [InlineData(24, true)]
    [InlineData(24.001, false)]
    [InlineData(25, false)]
    public async Task GenericSaleReversal_UsesSalesValidation_AndOriginalInvoiceAmount(double hours, bool allowed)
    {
        await using var db = CreateDb();
        var requester = new EmployeeModel { FullName = "Requester", Email = "requester@repro.test", Status = EmployeeStatus.ACTIVE };
        var invoice = new SaleInvoiceModel { InvoiceNo = "REPRO-INV", Status = SaleInvoiceStatus.PAID,
            PaidAt = Now.AddHours(-hours), TotalPayable = 100000, CreatedBy = requester.Id };
        db.Employees.Add(requester);
        db.SaleInvoices.Add(invoice);
        db.SaleInvoiceLines.Add(new SaleInvoiceLineModel { InvoiceId = invoice.Id, FinalPrice = 100000 });
        await db.SaveChangesAsync();
        var audit = new AuditLogService(db);
        var sales = new SaleService(db, new MembershipService(db), audit, new FixedClock());
        var approvals = new DisposalReversalApprovalService(db, audit, saleService: sales);
        var actor = new AuditLogContext(requester.Id, null);
        var dto = new CreateDisposalReversalApprovalRequestDto(
            "HỦY_HÓA_ĐƠN_BÁN", invoice.Id, "Fake reference", 1, "Quét nhầm", "BANK_TRANSFER");
        if (!allowed)
        {
            await Assert.ThrowsAsync<ConflictException>(() => sales.RequestReversalAsync(invoice.Id,
                new RequestSaleReversalRequest("Quá 24h", PaymentMethod.BANK_TRANSFER), actor));
            await Assert.ThrowsAsync<ConflictException>(() => approvals.CreateAsync(dto, actor));
            Assert.Empty(db.ApprovalRequests);
            Assert.Empty(db.Payments);
            return;
        }

        var request = await approvals.CreateAsync(dto, actor);
        Assert.Equal(invoice.TotalPayable, request.Amount);
        Assert.Equal(invoice.InvoiceNo, request.ReferenceCode);
        await Assert.ThrowsAsync<ConflictException>(() => approvals.CreateAsync(dto, actor));
        var approved = await approvals.UpdateStatusAsync(request.Id,
            new UpdateApprovalStatusRequestDto(ApprovalStatus.APPROVED, "Duyệt"), true,
            new AuditLogContext(Guid.NewGuid(), null));
        Assert.Equal(ApprovalStatus.APPROVED, approved.Status);
        var payment = Assert.Single(db.Payments);
        Assert.Equal(invoice.TotalPayable, payment.Amount);
        Assert.Equal(PaymentMethod.BANK_TRANSFER, payment.Method);
    }

    [Fact]
    public async Task GenericSaleReversal_RequiresOriginalInvoice()
    {
        await using var db = CreateDb();
        var service = new DisposalReversalApprovalService(db, new AuditLogService(db));
        await Assert.ThrowsAsync<BadRequestException>(() => service.CreateAsync(
            new CreateDisposalReversalApprovalRequestDto("HỦY_HÓA_ĐƠN_BÁN", null, "INV-1", 1, "Lỗi"),
            new AuditLogContext(Guid.NewGuid(), null)));
        Assert.Empty(db.ApprovalRequests);
    }
}
