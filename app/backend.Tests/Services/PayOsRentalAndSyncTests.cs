using System.Net;
using System.Security.Claims;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.PaymentDto;
using backend.src.Infrastructure.PayOs;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Options;
using Xunit;

namespace backend.Tests.Services;

public sealed class PayOsRentalAndSyncTests
{
    private sealed class StubPayOsClient : IPayOsClient
    {
        public PayOsPaymentLinkInfo? NextLinkInfo { get; set; }
        public long LastOrderCode { get; private set; }

        public Task<PayOsCreatePaymentLinkOutput> CreatePaymentLinkAsync(
            PayOsCredentials credentials,
            PayOsCreatePaymentLinkInput request,
            CancellationToken ct = default)
        {
            LastOrderCode = request.OrderCode;
            return Task.FromResult(new PayOsCreatePaymentLinkOutput(
                request.OrderCode,
                $"plink-{request.OrderCode}",
                $"https://pay.payos.vn/web/plink-{request.OrderCode}",
                "PENDING"));
        }

        public Task<bool> CancelPaymentLinkAsync(PayOsCredentials credentials, string paymentLinkIdOrOrderCode, string? cancellationReason = null, CancellationToken ct = default)
            => Task.FromResult(true);

        public Task<PayOsPaymentLinkInfo?> GetPaymentLinkAsync(PayOsCredentials credentials, string paymentLinkIdOrOrderCode, CancellationToken ct = default)
            => Task.FromResult(NextLinkInfo);
    }

    [Fact]
    public async Task RentalDeposit_PayOsLink_And_SyncPayOs_ActivatesRentalSlipAndCopies()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"payos-rental-{Guid.NewGuid()}").Options);

        var role = new RoleModel { Id = Guid.NewGuid(), RoleName = RoleName.ADMIN, IsActive = true };
        var admin = new EmployeeModel { Id = Guid.NewGuid(), FullName = "Admin PayOS", Email = "admin@payos.test", Password = "x", Phone = "0900000999", RoleId = role.Id, Status = EmployeeStatus.ACTIVE };
        var tier = new MembershipTierModel { Id = Guid.NewGuid(), Name = MembershipTierName.REGULAR, RankOrder = 1, MinSpend = 0, MaxBooks = 5, MaxRentalDays = 14, SaleDiscountPct = 0 };
        var customer = new CustomerModel { Id = Guid.NewGuid(), FullName = "Nguyễn Văn A", Phone = "0911111111", TierId = tier.Id };
        var title = new TitleModel { Id = Guid.NewGuid(), Name = "Conan Tập 1", IsActive = true };
        var edition = new EditionModel { Id = Guid.NewGuid(), TitleId = title.Id, CoverPrice = 50_000, IsActive = true };
        var copy = new BookCopyModel
        {
            Id = Guid.NewGuid(),
            CopyBarcode = "BC-PAYOS-RENT-01",
            EditionId = edition.Id,
            ReceiptLineId = Guid.NewGuid(),
            Status = BookCopyStatus.AVAILABLE,
            Availability = BookChannelAvailability.BOTH,
            ConditionGrade = ConditionGrade.A,
            CostPrice = 30_000,
            SellingPrice = 80_000,
            RentalRate = 5_000
        };
        var slip = new RentalSlipModel
        {
            Id = Guid.NewGuid(),
            SlipNo = "RENT-PAYOS-001",
            CustomerId = customer.Id,
            TierId = tier.Id,
            Status = RentalSlipStatus.DRAFT,
            CreatedBy = admin.Id,
            CreatedAt = DateTime.UtcNow
        };
        var line = new RentalLineModel
        {
            Id = Guid.NewGuid(),
            SlipId = slip.Id,
            CopyId = copy.Id,
            DepositAmount = 80_000,
            DailyRate = 5_000,
            Status = RentalLineStatus.PENDING_DEPOSIT
        };

        db.Roles.Add(role);
        db.Employees.Add(admin);
        db.MembershipTiers.Add(tier);
        db.Customers.Add(customer);
        db.Titles.Add(title);
        db.Editions.Add(edition);
        db.BookCopies.Add(copy);
        db.RentalSlips.Add(slip);
        db.RentalLines.Add(line);
        await db.SaveChangesAsync();

        var payOsOptions = Options.Create(new PayOsOptions
        {
            ClientId = "real-client-id-123",
            ApiKey = "real-api-key-456",
            ChecksumKey = "real-checksum-key-7890123456789012",
            ReturnUrl = "http://localhost:5173/pos",
            CancelUrl = "http://localhost:5173/pos"
        });
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Email:FrontendBaseUrl"] = "http://localhost:5173"
            })
            .Build();
        var httpAccessor = new HttpContextAccessor
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, admin.Id.ToString())], "test"))
            }
        };

        var audit = new AuditLogService(db);
        var settings = new SystemSettingsService(db, TimeProvider.System, new EphemeralDataProtectionProvider(), new RolePermissionService(db), payOsOptions);
        var membership = new MembershipService(db);
        var saleService = new SaleService(db, membership, audit, TimeProvider.System);
        var rentalService = new RentalService(db, audit, settings, membership, TimeProvider.System);
        var payOsClient = new StubPayOsClient();
        var paymentService = new PaymentService(db, settings, TimeProvider.System, httpAccessor, saleService, audit, payOsClient, config, rentalService);

        var (payment, created) = await paymentService.CreatePaymentAsync(new CreatePaymentRequest(
            IdempotencyKey: "payos-rent-dep-1",
            Direction: PaymentDirection.IN,
            PaymentType: PaymentType.RENTAL_DEPOSIT,
            Method: PaymentMethod.BANK_TRANSFER,
            Amount: 80_000,
            CashReceived: null,
            RentalSlipId: slip.Id), default);

        Assert.True(created);
        Assert.Equal(PaymentStatus.PENDING, payment.Status);
        Assert.NotNull(payment.SourceSummary);
        Assert.Single(payment.SourceSummary!.Lines);

        var link = await paymentService.CreatePayOsLinkAsync(payment.Id, new CreatePayOsLinkRequest(), default);
        Assert.Equal(payOsClient.LastOrderCode, link.PayOsOrderCode);
        Assert.StartsWith("https://pay.payos.vn/web/", link.CheckoutUrl);

        // Simulate customer paid on PayOS and cashier clicks "Kiểm tra thanh toán PayOS"
        payOsClient.NextLinkInfo = new PayOsPaymentLinkInfo(
            link.PayOsPaymentLinkId,
            link.PayOsOrderCode,
            Amount: 80_000,
            AmountPaid: 80_000,
            AmountRemaining: 0,
            Status: "PAID");

        var synced = await paymentService.SyncPayOsPaymentAsync(payment.Id, default);
        Assert.Equal(PaymentStatus.SUCCEEDED, synced.Status);

        var updatedSlip = await db.RentalSlips.FindAsync(slip.Id);
        var updatedCopy = await db.BookCopies.FindAsync(copy.Id);
        Assert.Equal(RentalSlipStatus.ACTIVE, updatedSlip!.Status);
        Assert.Equal(BookCopyStatus.RENTED, updatedCopy!.Status);
    }

    [Fact]
    public async Task HrShiftService_PublishRoster_PersistsStatusAndWritesAuditLog()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"roster-publish-{Guid.NewGuid()}").Options);

        var role = new RoleModel { Id = Guid.NewGuid(), RoleName = RoleName.ADMIN, IsActive = true };
        var admin = new EmployeeModel { Id = Guid.NewGuid(), FullName = "Admin Roster", Email = "roster@test.local", Password = "x", Phone = "0900000888", RoleId = role.Id, Status = EmployeeStatus.ACTIVE };
        var weekStart = new DateOnly(2026, 12, 21);
        db.Roles.Add(role);
        db.Employees.Add(admin);
        db.EmployeeWorkRecords.Add(new EmployeeWorkRecordModel { EmployeeId = admin.Id, WorkDate = weekStart, ShiftNo = 1 });
        await db.SaveChangesAsync();

        var service = new HrShiftService(db, new AuditLogService(db), TimeProvider.System);
        var before = await service.GetRosterPublishStatusAsync(weekStart);
        Assert.False(before.IsPublished);
        Assert.Equal(1, before.ShiftCount);

        var published = await service.PublishRosterAsync(weekStart, new AuditLogContext(admin.Id, IPAddress.Loopback));
        Assert.True(published.IsPublished);
        Assert.Equal("Admin Roster", published.PublishedByName);
        Assert.Equal(1, published.ShiftCount);

        var after = await service.GetRosterPublishStatusAsync(weekStart);
        Assert.True(after.IsPublished);
        Assert.NotNull(after.PublishedAtUtc);
        Assert.Single(await db.AuditLogs.Where(a => a.Action == "HR_ROSTER_PUBLISHED").ToListAsync());
    }
}
