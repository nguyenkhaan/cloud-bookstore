using System.Net;
using System.Security.Claims;
using backend.src.Data;
using backend.src.Dto.ApprovalDto;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.BuybackDto;
using backend.src.Dto.PaymentDto;
using backend.src.Dto.SaleDto;
using backend.src.Exceptions;
using backend.src.Infrastructure.PayOs;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using backend.src.Services.ApprovalServices;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace backend.Tests.Services;

public sealed class SaleListAndReversalTests
{
    private sealed class MutableTimeProvider(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Current { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => Current;
    }

    private static AppDbContext CreateDb() => new(
        new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"sale-reversal-tests-{Guid.NewGuid()}")
            .Options);

    [Fact]
    public async Task GetSales_FiltersAndPaginates_And_SaleReversalThroughApprovalQueueExecutesRealReversal()
    {
        await using var db = CreateDb();
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 12, 20, 10, 0, 0, TimeSpan.Zero));

        var adminRole = new RoleModel { Id = Guid.NewGuid(), RoleName = RoleName.ADMIN, IsActive = true };
        var admin = new EmployeeModel
        {
            Id = Guid.NewGuid(), Email = "admin@rev.test", FullName = "Admin Rev", Password = "hash",
            Phone = "0900000100", RoleId = adminRole.Id, Status = EmployeeStatus.ACTIVE
        };
        var approver = new EmployeeModel
        {
            Id = Guid.NewGuid(), Email = "approver@rev.test", FullName = "Approver Rev", Password = "hash",
            Phone = "0900000200", RoleId = adminRole.Id, Status = EmployeeStatus.ACTIVE
        };
        var regularTier = new MembershipTierModel { Id = Guid.NewGuid(), Name = MembershipTierName.REGULAR, RankOrder = 1, MinSpend = 0, MaxBooks = 3, MaxRentalDays = 14, SaleDiscountPct = 0 };
        var silverTier = new MembershipTierModel { Id = Guid.NewGuid(), Name = MembershipTierName.SILVER, RankOrder = 2, MinSpend = 1_000_000, MaxBooks = 5, MaxRentalDays = 21, SaleDiscountPct = 5 };
        var customer = new CustomerModel { Id = Guid.NewGuid(), FullName = "Nguyễn Thanh Tâm", Phone = "0912345678", TierId = regularTier.Id, EligibleSpend = 950_000 };
        var title = new TitleModel { Id = Guid.NewGuid(), Name = "Dế Mèn Phiêu Lưu Ký", IsActive = true };
        var edition = new EditionModel { Id = Guid.NewGuid(), TitleId = title.Id, CoverPrice = 100_000, IsActive = true };
        var copy = new BookCopyModel
        {
            Id = Guid.NewGuid(), CopyBarcode = "BC-REV-001", EditionId = edition.Id, ReceiptLineId = Guid.NewGuid(),
            Status = BookCopyStatus.AVAILABLE, Availability = BookChannelAvailability.BOTH,
            ConditionGrade = ConditionGrade.A, CostPrice = 50_000, SellingPrice = 100_000, RentalRate = 5_000
        };
        var cashSession = new CashSessionModel { Id = Guid.NewGuid(), OpenedBy = admin.Id, OpeningBalance = 500_000, Status = CashSessionStatus.OPEN };

        db.Roles.Add(adminRole);
        db.Employees.AddRange(admin, approver);
        db.MembershipTiers.AddRange(regularTier, silverTier);
        db.Customers.Add(customer);
        db.Titles.Add(title);
        db.Editions.Add(edition);
        db.BookCopies.Add(copy);
        db.CashSessions.Add(cashSession);
        await db.SaveChangesAsync();

        var audit = new AuditLogService(db);
        var membership = new MembershipService(db);
        var saleService = new SaleService(db, membership, audit, clock);
        var buybackService = new CustomerBuybackService(db, audit);
        var approvalService = new DisposalReversalApprovalService(db, audit, null, saleService, buybackService);
        var actor = new AuditLogContext(admin.Id, IPAddress.Loopback);

        // Create and complete sale (customer spend: 950k + 100k = 1.05M -> upgrades to SILVER)
        var draft = await saleService.CreateSaleAsync(new CreateSaleRequest(customer.Id, cashSession.Id), actor);
        await saleService.AddSaleLineAsync(draft.Id, new AddSaleLineRequest { CopyBarcode = "BC-REV-001" }, actor);
        var paid = await saleService.CompleteSaleAsync(draft.Id, new CompleteSaleRequest
        {
            IdempotencyKey = "sale-rev-1",
            Method = PaymentMethod.CASH,
            CashReceived = 100_000
        }, actor);

        Assert.Equal(SaleInvoiceStatus.PAID, paid.Status);
        Assert.Equal(BookCopyStatus.SOLD, (await db.BookCopies.FindAsync(copy.Id))!.Status);
        Assert.Equal(1_050_000L, (await db.Customers.FindAsync(customer.Id))!.EligibleSpend);
        Assert.Equal(silverTier.Id, (await db.Customers.FindAsync(customer.Id))!.TierId);

        // A5: GET /api/sales list & search by CopyBarcode / InvoiceNo / Customer
        var byBarcode = await saleService.GetSalesAsync(new SaleQuery(Search: "BC-REV-001", Status: SaleInvoiceStatus.PAID));
        var listed = Assert.Single(byBarcode.Items);
        Assert.Equal(paid.Id, listed.Id);
        Assert.True(listed.IsWithinReversalWindow);
        Assert.False(listed.HasReversedLines);

        // BR-SALE-005: After 24h reversal request is rejected
        clock.Current = clock.Current.AddHours(25);
        await Assert.ThrowsAsync<ConflictException>(() =>
            saleService.RequestReversalAsync(paid.Id, new RequestSaleReversalRequest("Quá 24h"), actor));

        // Within 24h reversal request succeeds and enters ApprovalRequests (P1)
        clock.Current = clock.Current.AddHours(-23);
        var approvalReq = await saleService.RequestReversalAsync(
            paid.Id,
            new RequestSaleReversalRequest("Quét nhầm CopyBarcode", PaymentMethod.CASH),
            actor);
        Assert.Equal(ApprovalStatus.PENDING_APPROVAL, approvalReq.Status);

        // Admin approves via DisposalReversalApprovalService -> executes real reversal
        var approverActor = new AuditLogContext(approver.Id, IPAddress.Loopback);
        var decided = await approvalService.UpdateStatusAsync(
            approvalReq.Id,
            new UpdateApprovalStatusRequestDto(ApprovalStatus.APPROVED, "Duyệt đảo hóa đơn"),
            isAdmin: true,
            approverActor);
        Assert.Equal(ApprovalStatus.APPROVED, decided.Status);

        // Verify: copy restored to AVAILABLE, line REVERSED, reversal OUT payment added, original IN payment intact, spend & tier rolled back
        Assert.Equal(BookCopyStatus.AVAILABLE, (await db.BookCopies.FindAsync(copy.Id))!.Status);
        var line = await db.SaleInvoiceLines.SingleAsync(l => l.InvoiceId == paid.Id);
        Assert.Equal(SaleInvoiceLineStatus.REVERSED, line.Status);

        var payments = await db.Payments.Where(p => p.SaleInvoiceId == paid.Id).ToListAsync();
        Assert.Equal(2, payments.Count);
        Assert.Contains(payments, p => p.Direction == PaymentDirection.IN && p.Amount == 100_000 && p.Status == PaymentStatus.SUCCEEDED);
        Assert.Contains(payments, p => p.Direction == PaymentDirection.OUT && p.Amount == 100_000 && p.Status == PaymentStatus.SUCCEEDED);

        var updatedCustomer = await db.Customers.FindAsync(customer.Id);
        Assert.Equal(950_000L, updatedCustomer!.EligibleSpend);
        Assert.Equal(regularTier.Id, updatedCustomer.TierId);
    }

    [Fact]
    public async Task BuybackReversalThroughApprovalQueue_DiscontinuesCopiesAndRecordsReversalPayment()
    {
        await using var db = CreateDb();
        var adminRole = new RoleModel { Id = Guid.NewGuid(), RoleName = RoleName.ADMIN, IsActive = true };
        var admin = new EmployeeModel
        {
            Id = Guid.NewGuid(), Email = "admin2@rev.test", FullName = "Admin Rev 2", Password = "hash",
            Phone = "0900000101", RoleId = adminRole.Id, Status = EmployeeStatus.ACTIVE
        };
        var approver = new EmployeeModel
        {
            Id = Guid.NewGuid(), Email = "approver2@rev.test", FullName = "Approver Rev 2", Password = "hash",
            Phone = "0900000201", RoleId = adminRole.Id, Status = EmployeeStatus.ACTIVE
        };
        var title = new TitleModel { Id = Guid.NewGuid(), Name = "Naruto", IsActive = true };
        var edition = new EditionModel { Id = Guid.NewGuid(), TitleId = title.Id, CoverPrice = 50_000, IsActive = true };
        var cashSession = new CashSessionModel { Id = Guid.NewGuid(), OpenedBy = admin.Id, OpeningBalance = 500_000, Status = CashSessionStatus.OPEN };

        db.Roles.Add(adminRole);
        db.Employees.AddRange(admin, approver);
        db.Titles.Add(title);
        db.Editions.Add(edition);
        db.CashSessions.Add(cashSession);
        await db.SaveChangesAsync();

        var audit = new AuditLogService(db);
        var buybackService = new CustomerBuybackService(db, audit);
        var approvalService = new DisposalReversalApprovalService(db, audit, null, null, buybackService);
        var actor = new AuditLogContext(admin.Id, IPAddress.Loopback);

        var completed = await buybackService.CreateBuybackAsync(
            new CreateCustomerBuybackRequest(
                SellerName: "Phạm Minh",
                SellerPhone: "0987654321",
                CompleteImmediately: true,
                Lines: [new CreateCustomerBuybackLineRequest(edition.Id, null, "Naruto", ConditionGrade.B, 25_000, 0, 1)]),
            isAdmin: true,
            actor);

        Assert.Equal(ApprovalStatus.COMPLETED, completed.Status);
        var barcode = Assert.Single(completed.Lines[0].Barcodes);

        var req = await buybackService.RequestReversalAsync(
            completed.Id,
            new RequestBuybackReversalRequest("Khách đổi ý không bán nữa"),
            actor);
        Assert.Equal(ApprovalStatus.PENDING_APPROVAL, req.Status);

        var approverActor = new AuditLogContext(approver.Id, IPAddress.Loopback);
        var decided = await approvalService.UpdateStatusAsync(
            req.Id,
            new UpdateApprovalStatusRequestDto(ApprovalStatus.APPROVED, "Duyệt đảo phiếu thu mua"),
            isAdmin: true,
            approverActor);
        Assert.Equal(ApprovalStatus.APPROVED, decided.Status);

        Assert.Equal(ApprovalStatus.CANCELLED, (await db.StockReceipts.FindAsync(completed.Id))!.Status);
        Assert.Equal(BookCopyStatus.DISCONTINUED, (await db.BookCopies.SingleAsync(c => c.CopyBarcode == barcode)).Status);
        var payments = await db.Payments.Where(p => p.StockReceiptId == completed.Id).ToListAsync();
        Assert.Equal(2, payments.Count);
        Assert.Contains(payments, p => p.Direction == PaymentDirection.OUT && p.Amount == 25_000);
        Assert.Contains(payments, p => p.Direction == PaymentDirection.IN && p.Amount == 25_000);
    }

    private sealed class DummyPayOsClient : IPayOsClient
    {
        public Task<PayOsCreatePaymentLinkOutput> CreatePaymentLinkAsync(PayOsCredentials credentials, PayOsCreatePaymentLinkInput request, CancellationToken ct = default)
            => throw new NotImplementedException();
        public Task<bool> CancelPaymentLinkAsync(PayOsCredentials credentials, string paymentLinkIdOrOrderCode, string? cancellationReason = null, CancellationToken ct = default)
            => Task.FromResult(true);
        public Task<PayOsPaymentLinkInfo?> GetPaymentLinkAsync(PayOsCredentials credentials, string paymentLinkIdOrOrderCode, CancellationToken ct = default)
            => Task.FromResult<PayOsPaymentLinkInfo?>(null);
    }

    [Fact]
    public async Task Payment_List_And_Reversal_CreatesOppositeDirectionPayment_ViaApprovalQueue()
    {
        await using var db = CreateDb();
        var now = new DateTimeOffset(2026, 12, 22, 12, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);

        var adminRole = new RoleModel { Id = Guid.NewGuid(), RoleName = RoleName.ADMIN, IsActive = true };
        var admin = new EmployeeModel { Id = Guid.NewGuid(), FullName = "Admin Payment", Email = "adm3@test.local", Password = "hash", Phone = "0900000103", RoleId = adminRole.Id, Status = EmployeeStatus.ACTIVE };
        var approver = new EmployeeModel { Id = Guid.NewGuid(), FullName = "Approver Payment", Email = "apr3@test.local", Password = "hash", Phone = "0900000203", RoleId = adminRole.Id, Status = EmployeeStatus.ACTIVE };
        var session = new CashSessionModel { Id = Guid.NewGuid(), OpenedBy = admin.Id, OpeningBalance = 500_000, Status = CashSessionStatus.OPEN, OpenedAt = now.UtcDateTime.AddHours(-1) };
        var payment = new PaymentModel
        {
            Id = Guid.NewGuid(),
            PaymentNo = "PAY-20261222-001",
            IdempotencyKey = "orig-pay-1",
            Direction = PaymentDirection.IN,
            PaymentType = PaymentType.SALE,
            Method = PaymentMethod.CASH,
            Amount = 120_000,
            Status = PaymentStatus.SUCCEEDED,
            CashSessionId = session.Id,
            CreatedBy = admin.Id,
            CreatedAt = now.UtcDateTime,
            PaidAt = now.UtcDateTime
        };

        db.Roles.Add(adminRole);
        db.Employees.AddRange(admin, approver);
        db.CashSessions.Add(session);
        db.Payments.Add(payment);
        await db.SaveChangesAsync();

        var httpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, admin.Id.ToString())], "test"))
        };
        var httpAccessor = new HttpContextAccessor { HttpContext = httpContext };
        var config = new ConfigurationBuilder().Build();
        var audit = new AuditLogService(db);
        var settings = new SystemSettingsService(db, clock, new EphemeralDataProtectionProvider(), new RolePermissionService(db));
        var membership = new MembershipService(db);
        var saleService = new SaleService(db, membership, audit, clock);
        var paymentService = new PaymentService(db, settings, clock, httpAccessor, saleService, audit, new DummyPayOsClient(), config);
        var approvalService = new DisposalReversalApprovalService(db, audit, null, saleService, null, paymentService);
        var actor = new AuditLogContext(admin.Id, IPAddress.Loopback);

        var list = await paymentService.GetPaymentsAsync(new PaymentQuery(Search: "PAY-20261222-001", Page: 1, PageSize: 10));
        var listed = Assert.Single(list.Items);
        Assert.False(listed.IsReversed);

        var req = await paymentService.RequestReversalAsync(payment.Id, new RequestPaymentReversalRequest("Thu nhầm số tiền"));
        Assert.Equal(ApprovalStatus.PENDING_APPROVAL, req.Status);

        var approverActor = new AuditLogContext(approver.Id, IPAddress.Loopback);
        var decided = await approvalService.UpdateStatusAsync(
            req.Id,
            new UpdateApprovalStatusRequestDto(ApprovalStatus.APPROVED, "Duyệt đảo thanh toán"),
            isAdmin: true,
            approverActor);
        Assert.Equal(ApprovalStatus.APPROVED, decided.Status);

        var allPayments = await db.Payments.ToListAsync();
        Assert.Equal(2, allPayments.Count);
        Assert.Contains(allPayments, p => p.Direction == PaymentDirection.OUT && p.Amount == 120_000 && p.IdempotencyKey == $"payment-reversal-{payment.Id:N}");

        var listAfter = await paymentService.GetPaymentsAsync(new PaymentQuery(Search: "PAY-20261222-001"));
        Assert.True(Assert.Single(listAfter.Items).IsReversed);
    }
}
