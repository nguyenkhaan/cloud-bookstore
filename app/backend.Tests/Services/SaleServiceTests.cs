using System.Security.Claims;
using System.IdentityModel.Tokens.Jwt;
using backend.src.Dto.PaymentDto;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using System.Net;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.SaleDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public sealed class SaleServiceTests
{
    internal sealed class MutableTimeProvider(DateTimeOffset initialUtc) : TimeProvider
    {
        private DateTimeOffset _utcNow = initialUtc;

        public void Advance(TimeSpan delta) => _utcNow = _utcNow.Add(delta);

        public override DateTimeOffset GetUtcNow() => _utcNow;
    }

    internal static AppDbContext CreateDbContext()
        => new(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"sale-service-tests-{Guid.NewGuid()}")
            .Options);

    internal sealed record FixtureIds(
        Guid EmployeeId,
        Guid CashSessionId,
        Guid RegularTierId,
        Guid SilverTierId,
        Guid GoldTierId,
        Guid RegularCustomerId,
        Guid SilverCustomerId,
        Guid GoldCustomerId,
        Guid EditionId,
        Guid CopyBothId,
        Guid CopySaleOnlyId,
        Guid CopyRentalOnlyId,
        Guid CopyRentedId);

    internal static (SaleService Service, MutableTimeProvider Clock, FixtureIds Ids) CreateFixture(
        AppDbContext dbContext,
        bool includeOpenCashSession = true)
    {
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 12, 16, 10, 0, 0, TimeSpan.Zero));
        var roleId = Guid.NewGuid();
        var employeeId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();

        dbContext.Roles.Add(new RoleModel { Id = roleId, RoleName = RoleName.CASHIER, IsActive = true });
        dbContext.Employees.Add(new EmployeeModel
        {
            Id = employeeId,
            Email = "cashier@cloud.io",
            FullName = "Thu Ngân Test",
            Password = "hash",
            Phone = "0901112223",
            RoleId = roleId,
            Status = EmployeeStatus.ACTIVE
        });

        if (includeOpenCashSession)
        {
            dbContext.CashSessions.Add(new CashSessionModel
            {
                Id = sessionId,
                OpenedBy = employeeId,
                OpenedAt = clock.GetUtcNow().UtcDateTime.AddHours(-1),
                OpeningBalance = 500_000L,
                Status = CashSessionStatus.OPEN
            });
        }

        var regularTier = new MembershipTierModel
        {
            Id = Guid.NewGuid(),
            Name = MembershipTierName.REGULAR,
            RankOrder = 1,
            MinSpend = 0L,
            MaxBooks = 3,
            MaxRentalDays = 14,
            RentDiscountPct = 0m,
            SaleDiscountPct = 0m
        };
        var silverTier = new MembershipTierModel
        {
            Id = Guid.NewGuid(),
            Name = MembershipTierName.SILVER,
            RankOrder = 2,
            MinSpend = 1_000_000L,
            MaxBooks = 5,
            MaxRentalDays = 21,
            RentDiscountPct = 5m,
            SaleDiscountPct = 5m
        };
        var goldTier = new MembershipTierModel
        {
            Id = Guid.NewGuid(),
            Name = MembershipTierName.GOLD,
            RankOrder = 3,
            MinSpend = 3_000_000L,
            MaxBooks = 8,
            MaxRentalDays = 30,
            RentDiscountPct = 10m,
            SaleDiscountPct = 10m
        };
        dbContext.MembershipTiers.AddRange(regularTier, silverTier, goldTier);

        var regularCustomer = new CustomerModel
        {
            Id = Guid.NewGuid(),
            FullName = "Khách Thường",
            Phone = "0900000001",
            TierId = regularTier.Id,
            EligibleSpend = 950_000L
        };
        var silverCustomer = new CustomerModel
        {
            Id = Guid.NewGuid(),
            FullName = "Khách Bạc",
            Phone = "0900000002",
            TierId = silverTier.Id,
            EligibleSpend = 1_200_000L
        };
        var goldCustomer = new CustomerModel
        {
            Id = Guid.NewGuid(),
            FullName = "Khách Vàng",
            Phone = "0900000003",
            TierId = goldTier.Id,
            EligibleSpend = 3_500_000L
        };
        dbContext.Customers.AddRange(regularCustomer, silverCustomer, goldCustomer);

        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();
        var supplierId = Guid.NewGuid();
        var receiptId = Guid.NewGuid();
        var receiptLineId = Guid.NewGuid();

        dbContext.Titles.Add(new TitleModel { Id = titleId, Name = "Conan", VolumeLabel = "Tập 10", IsActive = true });
        dbContext.Editions.Add(new EditionModel
        {
            Id = editionId,
            TitleId = titleId,
            Publisher = "NXB Kim Đồng",
            PublishYear = 2025,
            CoverPrice = 80_000L,
            IsActive = true
        });
        dbContext.Suppliers.Add(new SupplierModel { Id = supplierId, Name = "NCC", Phone = "0281234567", TaxCode = "0101", IsActive = true });
        dbContext.StockReceipts.Add(new StockReceiptModel
        {
            Id = receiptId,
            Code = "PN-000001",
            SourceType = StockReceiptSourceType.SUPPLIER,
            SupplierId = supplierId,
            Status = ApprovalStatus.COMPLETED,
            CreatedBy = employeeId
        });
        dbContext.StockReceiptLines.Add(new StockReceiptLineModel
        {
            Id = receiptLineId,
            ReceiptId = receiptId,
            EditionId = editionId,
            Quantity = 10,
            UnitCost = 40_000L,
            ConditionGrade = ConditionGrade.A
        });

        var copyBoth = new BookCopyModel
        {
            Id = Guid.NewGuid(),
            CopyBarcode = "BC00000001",
            EditionId = editionId,
            Availability = BookChannelAvailability.BOTH,
            Status = BookCopyStatus.AVAILABLE,
            ConditionGrade = ConditionGrade.A,
            CostPrice = 40_000L,
            SellingPrice = 75_000L,
            RentalRate = 5_000L,
            ReceiptLineId = receiptLineId
        };
        var copySaleOnly = new BookCopyModel
        {
            Id = Guid.NewGuid(),
            CopyBarcode = "BC00000002",
            EditionId = editionId,
            Availability = BookChannelAvailability.SALE_ONLY,
            Status = BookCopyStatus.AVAILABLE,
            ConditionGrade = ConditionGrade.B,
            CostPrice = 30_000L,
            SellingPrice = 65_555L,
            ReceiptLineId = receiptLineId
        };
        var copyRentalOnly = new BookCopyModel
        {
            Id = Guid.NewGuid(),
            CopyBarcode = "BC00000003",
            EditionId = editionId,
            Availability = BookChannelAvailability.RENTAL_ONLY,
            Status = BookCopyStatus.AVAILABLE,
            ConditionGrade = ConditionGrade.A,
            CostPrice = 40_000L,
            SellingPrice = 70_000L,
            RentalRate = 4_000L,
            ReceiptLineId = receiptLineId
        };
        var copyRented = new BookCopyModel
        {
            Id = Guid.NewGuid(),
            CopyBarcode = "BC00000004",
            EditionId = editionId,
            Availability = BookChannelAvailability.BOTH,
            Status = BookCopyStatus.RENTED,
            ConditionGrade = ConditionGrade.A,
            CostPrice = 40_000L,
            SellingPrice = 70_000L,
            RentalRate = 4_000L,
            ReceiptLineId = receiptLineId
        };

        dbContext.BookCopies.AddRange(copyBoth, copySaleOnly, copyRentalOnly, copyRented);
        dbContext.SaveChanges();

        var service = new SaleService(
            dbContext,
            new MembershipService(dbContext),
            new AuditLogService(dbContext),
            clock);

        return (service, clock, new FixtureIds(
            employeeId,
            sessionId,
            regularTier.Id,
            silverTier.Id,
            goldTier.Id,
            regularCustomer.Id,
            silverCustomer.Id,
            goldCustomer.Id,
            editionId,
            copyBoth.Id,
            copySaleOnly.Id,
            copyRentalOnly.Id,
            copyRented.Id));
    }

    private static AuditLogContext Actor(Guid employeeId) => new(employeeId, IPAddress.Loopback);

    [Fact]
    public async Task CreateSaleAsync_requires_open_cash_session_and_supports_walk_in()
    {
        await using var dbNoSession = CreateDbContext();
        var (serviceNoSession, _, idsNoSession) = CreateFixture(dbNoSession, includeOpenCashSession: false);

        await Assert.ThrowsAsync<ConflictException>(() =>
            serviceNoSession.CreateSaleAsync(null, Actor(idsNoSession.EmployeeId)));

        await using var db = CreateDbContext();
        var (service, _, ids) = CreateFixture(db);

        var draft = await service.CreateSaleAsync(null, Actor(ids.EmployeeId));

        Assert.Equal(SaleInvoiceStatus.DRAFT, draft.Status);
        Assert.Null(draft.InvoiceNo);
        Assert.True(draft.IsWalkIn);
        Assert.Equal(ids.CashSessionId, draft.CashSessionId);
        Assert.Equal(MembershipTierName.REGULAR, draft.AppliedTierName);
        Assert.Equal(0m, draft.AppliedDiscountPct);
    }

    [Fact]
    public async Task CompleteSale_with_cash_rejects_a_closed_session()
    {
        await using var db = CreateDbContext();
        var (service, _, ids) = CreateFixture(db);
        var draft = await service.CreateSaleAsync(null, Actor(ids.EmployeeId));
        await service.AddSaleLineAsync(draft.Id, new AddSaleLineRequest { CopyBarcode = "BC00000001" }, Actor(ids.EmployeeId));
        var session = await db.CashSessions.FindAsync(ids.CashSessionId);
        session!.Status = CashSessionStatus.CLOSED;
        await db.SaveChangesAsync();

        await Assert.ThrowsAsync<ConflictException>(() => service.CompleteSaleAsync(draft.Id, new CompleteSaleRequest
        {
            IdempotencyKey = "closed-cash-session-sale",
            Method = PaymentMethod.CASH,
            CashReceived = 100_000
        }, Actor(ids.EmployeeId)));

        Assert.Empty(db.Payments);
    }

    [Fact]
    public async Task AddSaleLine_enforces_availability_status_uniqueness_and_applies_away_from_zero_rounding()
    {
        await using var db = CreateDbContext();
        var (service, _, ids) = CreateFixture(db);

        var draft = await service.CreateSaleAsync(new CreateSaleRequest(ids.SilverCustomerId), Actor(ids.EmployeeId));

        // RENTAL_ONLY and RENTED copies are rejected
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.AddSaleLineAsync(draft.Id, new AddSaleLineRequest { CopyBarcode = "BC00000003" }, Actor(ids.EmployeeId)));
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.AddSaleLineAsync(draft.Id, new AddSaleLineRequest { CopyBarcode = "BC00000004" }, Actor(ids.EmployeeId)));

        // Lowercase barcode normalized; SALE_ONLY allowed; 5% of 65,555 = 3,277.75 -> AwayFromZero = 3,278
        var afterFirst = await service.AddSaleLineAsync(
            draft.Id,
            new AddSaleLineRequest { CopyBarcode = " bc00000002 " },
            Actor(ids.EmployeeId));

        var line = Assert.Single(afterFirst.Lines);
        Assert.Equal("BC00000002", line.CopyBarcode);
        Assert.Equal(65_555L, line.ListPrice);
        Assert.Equal(5m, line.DiscountPct);
        Assert.Equal(3_278L, line.DiscountAmount);
        Assert.Equal(62_277L, line.FinalPrice);

        // Duplicate scan in same invoice is rejected
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.AddSaleLineAsync(draft.Id, new AddSaleLineRequest { CopyBarcode = "BC00000002" }, Actor(ids.EmployeeId)));

        // Another draft cannot scan the already-locked copy
        var otherDraft = await service.CreateSaleAsync(null, Actor(ids.EmployeeId));
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.AddSaleLineAsync(otherDraft.Id, new AddSaleLineRequest { CopyBarcode = "BC00000002" }, Actor(ids.EmployeeId)));
    }

    [Fact]
    public async Task AddSaleLine_rejects_copy_locked_by_active_rental_line()
    {
        await using var db = CreateDbContext();
        var (service, _, ids) = CreateFixture(db);

        var slip = new RentalSlipModel
        {
            Id = Guid.NewGuid(),
            SlipNo = "PT-000001",
            CustomerId = ids.RegularCustomerId,
            TierId = ids.RegularTierId,
            RentDate = new DateOnly(2026, 12, 16),
            Status = RentalSlipStatus.DRAFT,
            CreatedBy = ids.EmployeeId
        };
        db.RentalSlips.Add(slip);
        db.RentalLines.Add(new RentalLineModel
        {
            Id = Guid.NewGuid(),
            SlipId = slip.Id,
            CopyId = ids.CopyBothId,
            DepositAmount = 75_000L,
            DailyRate = 5_000L,
            BookPriceSnapshot = 75_000L,
            InitialDays = 7,
            TotalDays = 7,
            DueAt = DateTime.UtcNow.AddDays(7),
            Status = RentalLineStatus.PENDING_DEPOSIT
        });
        await db.SaveChangesAsync();

        var draft = await service.CreateSaleAsync(null, Actor(ids.EmployeeId));
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.AddSaleLineAsync(draft.Id, new AddSaleLineRequest { CopyBarcode = "BC00000001" }, Actor(ids.EmployeeId)));
    }

    [Fact]
    public async Task UpdateSaleCustomer_recalculates_discounts_and_totals_across_tiers()
    {
        await using var db = CreateDbContext();
        var (service, _, ids) = CreateFixture(db);

        var draft = await service.CreateSaleAsync(null, Actor(ids.EmployeeId));
        draft = await service.AddSaleLineAsync(draft.Id, new AddSaleLineRequest { CopyBarcode = "BC00000001" }, Actor(ids.EmployeeId));
        Assert.Equal(75_000L, draft.TotalPayable);

        // Switch to GOLD (10%)
        var goldDraft = await service.UpdateSaleCustomerAsync(
            draft.Id,
            new UpdateSaleCustomerRequest(ids.GoldCustomerId),
            Actor(ids.EmployeeId));
        Assert.Equal(MembershipTierName.GOLD, goldDraft.AppliedTierName);
        Assert.Equal(7_500L, goldDraft.DiscountTotal);
        Assert.Equal(67_500L, goldDraft.TotalPayable);

        // Switch back to walk-in (0%)
        var walkInDraft = await service.UpdateSaleCustomerAsync(
            draft.Id,
            new UpdateSaleCustomerRequest(null),
            Actor(ids.EmployeeId));
        Assert.True(walkInDraft.IsWalkIn);
        Assert.Equal(0L, walkInDraft.DiscountTotal);
        Assert.Equal(75_000L, walkInDraft.TotalPayable);
    }

    [Fact]
    public async Task QuoteSale_previews_price_changes_without_mutating_until_applyToDraft_is_true()
    {
        await using var db = CreateDbContext();
        var (service, _, ids) = CreateFixture(db);

        var draft = await service.CreateSaleAsync(new CreateSaleRequest(ids.SilverCustomerId), Actor(ids.EmployeeId));
        draft = await service.AddSaleLineAsync(draft.Id, new AddSaleLineRequest { CopyBarcode = "BC00000001" }, Actor(ids.EmployeeId));

        // Price changes in catalog after scan
        var copy = await db.BookCopies.FirstAsync(c => c.Id == ids.CopyBothId);
        copy.SellingPrice = 100_000L;
        await db.SaveChangesAsync();

        // Preview-only quote
        var preview = await service.QuoteSaleAsync(draft.Id, new QuoteSaleRequest(ids.GoldCustomerId, ApplyToDraft: false), Actor(ids.EmployeeId));
        Assert.False(preview.AppliedToDraft);
        Assert.Equal(100_000L, preview.Subtotal);
        Assert.Equal(10_000L, preview.DiscountTotal);
        Assert.Equal(90_000L, preview.TotalPayable);
        Assert.True(Assert.Single(preview.Lines).PriceChangedSinceScan);

        // Draft in DB remains unchanged
        var unchanged = await service.GetSaleByIdAsync(draft.Id);
        Assert.Equal(75_000L, unchanged.Subtotal);
        Assert.Equal(71_250L, unchanged.TotalPayable);

        // Sync draft prices using invoice's customer (SILVER 5%)
        var applied = await service.QuoteSaleAsync(draft.Id, new QuoteSaleRequest(ApplyToDraft: true), Actor(ids.EmployeeId));
        Assert.True(applied.AppliedToDraft);
        Assert.Equal(95_000L, applied.TotalPayable);

        var updated = await service.GetSaleByIdAsync(draft.Id);
        Assert.Equal(100_000L, updated.Subtotal);
        Assert.Equal(5_000L, updated.DiscountTotal);
        Assert.Equal(95_000L, updated.TotalPayable);
    }

    [Fact]
    public async Task RemoveLine_and_CancelSale_physically_delete_draft_lines_and_release_copy_locks()
    {
        await using var db = CreateDbContext();
        var (service, _, ids) = CreateFixture(db);

        var draft1 = await service.CreateSaleAsync(null, Actor(ids.EmployeeId));
        draft1 = await service.AddSaleLineAsync(draft1.Id, new AddSaleLineRequest { CopyBarcode = "BC00000001" }, Actor(ids.EmployeeId));
        draft1 = await service.AddSaleLineAsync(draft1.Id, new AddSaleLineRequest { CopyBarcode = "BC00000002" }, Actor(ids.EmployeeId));

        // Remove BC00000001 line -> copy BC00000001 is immediately available for draft2
        var firstLine = draft1.Lines.Single(l => l.CopyBarcode == "BC00000001");
        var afterRemove = await service.RemoveSaleLineAsync(draft1.Id, firstLine.Id, Actor(ids.EmployeeId));
        Assert.Single(afterRemove.Lines);

        var draft2 = await service.CreateSaleAsync(null, Actor(ids.EmployeeId));
        draft2 = await service.AddSaleLineAsync(draft2.Id, new AddSaleLineRequest { CopyBarcode = "BC00000001" }, Actor(ids.EmployeeId));
        Assert.Single(draft2.Lines);

        // Cancel draft1 -> copy BC00000002 is freed and AuditLog captures released barcode
        var cancelled = await service.CancelSaleAsync(draft1.Id, new CancelSaleRequest { Reason = "Khách đổi ý" }, Actor(ids.EmployeeId));
        Assert.Equal(SaleInvoiceStatus.CANCELLED, cancelled.Status);
        Assert.Empty(cancelled.Lines);

        var cancelAudit = await db.AuditLogs.AsNoTracking()
            .FirstOrDefaultAsync(a => a.EntityId == draft1.Id && a.Action == "SALE_INVOICE_CANCEL");
        Assert.NotNull(cancelAudit);
        Assert.Contains("BC00000002", cancelAudit!.BeforeData);

        // draft2 can now scan BC00000002
        draft2 = await service.AddSaleLineAsync(draft2.Id, new AddSaleLineRequest { CopyBarcode = "BC00000002" }, Actor(ids.EmployeeId));
        Assert.Equal(2, draft2.Lines.Count);
    }

    [Fact]
    public async Task CompleteSale_with_cash_updates_invoice_copies_eligible_spend_tier_and_is_idempotent()
    {
        await using var db = CreateDbContext();
        var (service, clock, ids) = CreateFixture(db);

        // Regular customer has 950,000 EligibleSpend -> adding 75,000 crosses 1,000,000 -> upgrades to SILVER
        var draft = await service.CreateSaleAsync(new CreateSaleRequest(ids.RegularCustomerId), Actor(ids.EmployeeId));
        await service.AddSaleLineAsync(draft.Id, new AddSaleLineRequest { CopyBarcode = "BC00000001" }, Actor(ids.EmployeeId));

        // Insufficient cash fails
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.CompleteSaleAsync(draft.Id, new CompleteSaleRequest
            {
                IdempotencyKey = "sale-cash-short",
                Method = PaymentMethod.CASH,
                CashReceived = 50_000L
            }, Actor(ids.EmployeeId)));

        // Valid cash completion
        var completed = await service.CompleteSaleAsync(draft.Id, new CompleteSaleRequest
        {
            IdempotencyKey = "sale-cash-ok-1",
            Method = PaymentMethod.CASH,
            CashReceived = 100_000L
        }, Actor(ids.EmployeeId));

        Assert.Equal(SaleInvoiceStatus.PAID, completed.Status);
        Assert.Equal("HD-000001", completed.InvoiceNo);
        Assert.NotNull(completed.PaidAt);
        Assert.True(completed.IsWithinReversalWindow);
        var payment = Assert.Single(completed.Payments);
        Assert.Equal(PaymentStatus.SUCCEEDED, payment.Status);
        Assert.Equal(75_000L, payment.Amount);
        Assert.Equal(25_000L, payment.ChangeAmount);

        var soldCopy = await db.BookCopies.AsNoTracking().FirstAsync(c => c.Id == ids.CopyBothId);
        Assert.Equal(BookCopyStatus.SOLD, soldCopy.Status);

        var upgradedCustomer = await db.Customers.Include(c => c.MembershipTier).AsNoTracking()
            .FirstAsync(c => c.Id == ids.RegularCustomerId);
        Assert.Equal(1_025_000L, upgradedCustomer.EligibleSpend);
        Assert.Equal(MembershipTierName.SILVER, upgradedCustomer.MembershipTier.Name);

        // Idempotent retry returns same result without double-counting
        var retry = await service.CompleteSaleAsync(draft.Id, new CompleteSaleRequest
        {
            IdempotencyKey = "sale-cash-ok-1",
            Method = PaymentMethod.CASH,
            CashReceived = 100_000L
        }, Actor(ids.EmployeeId));
        Assert.Equal(completed.InvoiceNo, retry.InvoiceNo);
        Assert.Equal(1, await db.Payments.CountAsync(p => p.SaleInvoiceId == draft.Id));
        var customerAfterRetry = await db.Customers.AsNoTracking().FirstAsync(c => c.Id == ids.RegularCustomerId);
        Assert.Equal(1_025_000L, customerAfterRetry.EligibleSpend);

        // After 24h, reversal window closes
        clock.Advance(TimeSpan.FromHours(25));
        var afterWindow = await service.GetSaleByIdAsync(draft.Id);
        Assert.False(afterWindow.IsWithinReversalWindow);
    }

    [Fact]
    public async Task CompleteSale_with_bank_transfer_requires_succeeded_matching_payment()
    {
        await using var db = CreateDbContext();
        var (service, _, ids) = CreateFixture(db);

        var draft = await service.CreateSaleAsync(null, Actor(ids.EmployeeId));
        await service.AddSaleLineAsync(draft.Id, new AddSaleLineRequest { CopyBarcode = "BC00000001" }, Actor(ids.EmployeeId));

        // Missing PaymentId rejected
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.CompleteSaleAsync(draft.Id, new CompleteSaleRequest
            {
                IdempotencyKey = "bank-missing-1",
                Method = PaymentMethod.BANK_TRANSFER
            }, Actor(ids.EmployeeId)));

        // PENDING payment rejected (client cannot self-approve)
        var pendingPayment = new PaymentModel
        {
            Id = Guid.NewGuid(),
            PaymentNo = "TT-261216-PENDING1",
            IdempotencyKey = "qr-pending-1",
            Direction = PaymentDirection.IN,
            PaymentType = PaymentType.SALE,
            Method = PaymentMethod.BANK_TRANSFER,
            Amount = 75_000L,
            Status = PaymentStatus.PENDING,
            SaleInvoiceId = draft.Id,
            PayOsOrderCode = 1,
            CreatedBy = ids.EmployeeId
        };
        db.Payments.Add(pendingPayment);
        await db.SaveChangesAsync();

        await Assert.ThrowsAsync<ConflictException>(() =>
            service.CompleteSaleAsync(draft.Id, new CompleteSaleRequest
            {
                IdempotencyKey = "bank-pending-1",
                Method = PaymentMethod.BANK_TRANSFER,
                PaymentId = pendingPayment.Id
            }, Actor(ids.EmployeeId)));

        // Wrong amount SUCCEEDED payment rejected
        var wrongAmountPayment = new PaymentModel
        {
            Id = Guid.NewGuid(),
            PaymentNo = "TT-261216-SHORT001",
            IdempotencyKey = "qr-short-1",
            Direction = PaymentDirection.IN,
            PaymentType = PaymentType.SALE,
            Method = PaymentMethod.BANK_TRANSFER,
            Amount = 70_000L,
            Status = PaymentStatus.SUCCEEDED,
            SaleInvoiceId = draft.Id,
            PayOsOrderCode = 2,
            BankReference = "VCB-123",
            CreatedBy = ids.EmployeeId,
            PaidAt = DateTime.UtcNow
        };
        db.Payments.Add(wrongAmountPayment);
        await db.SaveChangesAsync();

        await Assert.ThrowsAsync<ConflictException>(() =>
            service.CompleteSaleAsync(draft.Id, new CompleteSaleRequest
            {
                IdempotencyKey = "bank-wrong-amt-1",
                Method = PaymentMethod.BANK_TRANSFER,
                PaymentId = wrongAmountPayment.Id
            }, Actor(ids.EmployeeId)));

        // Matching SUCCEEDED payment succeeds + supports idempotent retry
        var succeededPayment = new PaymentModel
        {
            Id = Guid.NewGuid(),
            PaymentNo = "TT-261216-MATCH001",
            IdempotencyKey = "qr-match-1",
            Direction = PaymentDirection.IN,
            PaymentType = PaymentType.SALE,
            Method = PaymentMethod.BANK_TRANSFER,
            Amount = 75_000L,
            Status = PaymentStatus.SUCCEEDED,
            SaleInvoiceId = draft.Id,
            PayOsOrderCode = 3,
            BankReference = "VCB-999",
            CreatedBy = ids.EmployeeId,
            PaidAt = DateTime.UtcNow
        };
        db.Payments.Add(succeededPayment);
        await db.SaveChangesAsync();

        var completed = await service.CompleteSaleAsync(draft.Id, new CompleteSaleRequest
        {
            IdempotencyKey = "bank-complete-1",
            Method = PaymentMethod.BANK_TRANSFER,
            PaymentId = succeededPayment.Id
        }, Actor(ids.EmployeeId));

        Assert.Equal(SaleInvoiceStatus.PAID, completed.Status);
        Assert.Equal("HD-000001", completed.InvoiceNo);

        var retry = await service.CompleteSaleAsync(draft.Id, new CompleteSaleRequest
        {
            IdempotencyKey = "bank-complete-1",
            Method = PaymentMethod.BANK_TRANSFER,
            PaymentId = succeededPayment.Id
        }, Actor(ids.EmployeeId));
        Assert.Equal("HD-000001", retry.InvoiceNo);
    }

    [Fact]
    public async Task Payment_cash_creation_completes_sale_and_retries_without_an_explicit_amount()
    {
        await using var db = CreateDbContext();
        var (sales, clock, ids) = CreateFixture(db);
        var invoice = await sales.CreateSaleAsync(new CreateSaleRequest(), Actor(ids.EmployeeId));
        await sales.AddSaleLineAsync(invoice.Id, new AddSaleLineRequest { CopyBarcode = "BC00000001" }, Actor(ids.EmployeeId));
        var httpContext = new HttpContextAccessor { HttpContext = new DefaultHttpContext() };
        httpContext.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim(JwtRegisteredClaimNames.Sub, ids.EmployeeId.ToString())], "test"));
        var settings = new SystemSettingsService(db, clock, new EphemeralDataProtectionProvider(), new RolePermissionService(db));
        var payments = new PaymentService(db, settings, clock, httpContext, sales, new(db, httpContext),
            new FixturePayOsClient(), new Microsoft.Extensions.Configuration.ConfigurationBuilder().Build());
        var request = new CreatePaymentRequest("payment-cash-idempotency", PaymentDirection.IN, PaymentType.SALE,
            PaymentMethod.CASH, null, 500_000, SaleInvoiceId: invoice.Id);
        var first = await payments.CreatePaymentAsync(request, default);
        var retry = await payments.CreatePaymentAsync(request, default);
        Assert.True(first.Created);
        Assert.False(retry.Created);
        Assert.Equal(first.Payment.Id, retry.Payment.Id);
        Assert.Equal(PaymentStatus.SUCCEEDED, first.Payment.Status);
        Assert.Equal(SaleInvoiceStatus.PAID, (await db.SaleInvoices.FindAsync(invoice.Id))!.Status);
        Assert.Equal(BookCopyStatus.SOLD, (await db.BookCopies.FindAsync(ids.CopyBothId))!.Status);
        Assert.Single(await db.Payments.ToListAsync());
    }

    [Fact]
    public async Task Payment_bank_transfer_stays_pending_and_rejects_conflicting_requests()
    {
        await using var db = CreateDbContext();
        var (sales, clock, ids) = CreateFixture(db);
        var invoice = await sales.CreateSaleAsync(new CreateSaleRequest(), Actor(ids.EmployeeId));
        await sales.AddSaleLineAsync(invoice.Id, new AddSaleLineRequest { CopyBarcode = "BC00000001" }, Actor(ids.EmployeeId));
        var httpContext = new HttpContextAccessor { HttpContext = new DefaultHttpContext() };
        httpContext.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim(JwtRegisteredClaimNames.Sub, ids.EmployeeId.ToString())], "test"));
        var settings = new SystemSettingsService(db, clock, new EphemeralDataProtectionProvider(), new RolePermissionService(db));
        var payments = new PaymentService(db, settings, clock, httpContext, sales, new(db, httpContext),
            new FixturePayOsClient(), new Microsoft.Extensions.Configuration.ConfigurationBuilder().Build());
        var request = new CreatePaymentRequest("payment-bank-idempotency", PaymentDirection.IN, PaymentType.SALE,
            PaymentMethod.BANK_TRANSFER, null, null, SaleInvoiceId: invoice.Id);
        var first = await payments.CreatePaymentAsync(request, default);
        Assert.Equal(PaymentStatus.PENDING, first.Payment.Status);
        Assert.Null(first.Payment.PaidAt);
        Assert.Null(first.Payment.BankReference);
        Assert.Equal(SaleInvoiceStatus.DRAFT, (await db.SaleInvoices.FindAsync(invoice.Id))!.Status);
        Assert.False((await payments.CreatePaymentAsync(request, default)).Created);
        await Assert.ThrowsAsync<ConflictException>(() => payments.CreatePaymentAsync(request with { Amount = first.Payment.Amount + 1 }, default));
        await Assert.ThrowsAsync<BadRequestException>(() => payments.CreatePaymentAsync(request with { IdempotencyKey = "invalid-source", RentalSlipId = Guid.NewGuid() }, default));
        Assert.Single(await db.Payments.ToListAsync());
    }

}
