using System.Net;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.RentalDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public sealed class RentalServiceTests
{
    private sealed class FixedTimeProvider(DateTimeOffset utcNow) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => utcNow;
    }

    private static AppDbContext NewDb() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
        .Options);

    private static (RentalService Service, Guid ActorId, MembershipTierModel Regular, MembershipTierModel Silver)
        CreateSut(AppDbContext db, DateTimeOffset? now = null)
    {
        var clock = new FixedTimeProvider(now ?? new DateTimeOffset(2026, 12, 19, 10, 0, 0, TimeSpan.Zero));
        var role = new RoleModel { RoleName = RoleName.CASHIER, IsActive = true };
        var actor = new EmployeeModel
        {
            Email = "cashier@cloud.io",
            FullName = "Thu ngân mẫu",
            Phone = "0900000003",
            EmployeeCode = "NV-0002",
            RoleId = role.Id,
            Status = EmployeeStatus.ACTIVE
        };
        var regular = new MembershipTierModel
        {
            Name = MembershipTierName.REGULAR,
            RankOrder = 1,
            MinSpend = 0,
            MaxBooks = 3,
            MaxRentalDays = 14,
            RentDiscountPct = 0m,
            SaleDiscountPct = 0m
        };
        var silver = new MembershipTierModel
        {
            Name = MembershipTierName.SILVER,
            RankOrder = 2,
            MinSpend = 1_000_000,
            MaxBooks = 5,
            MaxRentalDays = 21,
            RentDiscountPct = 5m,
            SaleDiscountPct = 5m
        };

        db.AddRange(role, actor, regular, silver);
        db.SaveChanges();

        var audit = new AuditLogService(db);
        var settings = new SystemSettingsService(db, clock, new EphemeralDataProtectionProvider(), new RolePermissionService(db));
        var service = new RentalService(db, audit, settings, clock);
        return (service, actor.Id, regular, silver);
    }

    private static CustomerModel AddCustomer(
        AppDbContext db,
        MembershipTierModel tier,
        string phone = "0901234567",
        string fullName = "Nguyễn Văn A",
        string? nationalId = "001234567890",
        string? address = "Quận 1, TP.HCM",
        bool isFlagged = false,
        string? flagReason = null)
    {
        var customer = new CustomerModel
        {
            FullName = fullName,
            Phone = phone,
            NationalId = nationalId,
            Address = address,
            TierId = tier.Id,
            IsFlagged = isFlagged,
            FlagReason = flagReason
        };
        db.Customers.Add(customer);
        db.SaveChanges();
        return customer;
    }

    private static BookCopyModel AddCopy(
        AppDbContext db,
        string barcode,
        long? sellingPrice = 100_000,
        long? rentalRate = 3_000,
        BookCopyStatus status = BookCopyStatus.AVAILABLE,
        BookChannelAvailability availability = BookChannelAvailability.BOTH,
        string titleName = "Doraemon",
        string? volume = "Tập 01")
    {
        var title = new TitleModel { Name = titleName, VolumeLabel = volume };
        var edition = new EditionModel { TitleId = title.Id, Publisher = "Kim Đồng", PublishYear = 2024 };
        var copy = new BookCopyModel
        {
            CopyBarcode = barcode,
            EditionId = edition.Id,
            ReceiptLineId = Guid.NewGuid(),
            ConditionGrade = ConditionGrade.A,
            CostPrice = 50_000,
            SellingPrice = sellingPrice,
            RentalRate = rentalRate,
            Status = status,
            Availability = availability
        };
        db.AddRange(title, edition, copy);
        db.SaveChanges();
        return copy;
    }

    private static AuditLogContext ActorContext(Guid actorId) => new(actorId, IPAddress.Loopback);

    [Fact]
    public void PricingHelper_Follows_PDR010_DayBlocks_And_VndRounding()
    {
        Assert.Equal(2_423L, RentalPricingHelper.RoundVnd(2_422.5m));
        Assert.Equal(8_550L, RentalPricingHelper.CalculateDiscountedFee(3, 3_000, 5m));

        var start = new DateTime(2026, 12, 1, 10, 0, 0, DateTimeKind.Utc);
        Assert.Equal((short)1, RentalPricingHelper.CalculateHeldDays(start, start.AddHours(2)));
        Assert.Equal((short)3, RentalPricingHelper.CalculateHeldDays(start, start.AddHours(50)));

        var due = start.AddDays(7);
        Assert.Equal((short)0, RentalPricingHelper.CalculateLateDays(due, due.AddHours(1).AddMinutes(59), 2));
        Assert.Equal((short)1, RentalPricingHelper.CalculateLateDays(due, due.AddHours(2).AddMinutes(1), 2));
        Assert.Equal(4_500L, RentalPricingHelper.CalculateLatePenalty(1, 3_000, 100_000, 150m));
        Assert.Equal(50_000L, RentalPricingHelper.CalculateLatePenalty(20, 3_000, 50_000, 150m));
    }

    [Fact]
    public async Task CreateDraft_Blocks_Flagged_Overdue_Unpaid_And_QuotaExceeded_Customers()
    {
        await using var db = NewDb();
        var now = new DateTimeOffset(2026, 12, 19, 10, 0, 0, TimeSpan.Zero);
        var (service, actorId, regular, _) = CreateSut(db, now);

        var flagged = AddCustomer(db, regular, phone: "0900001111", isFlagged: true, flagReason: "Nợ cũ");
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.CreateDraftAsync(new CreateRentalRequest(flagged.Id), ActorContext(actorId)));

        var overdueCustomer = AddCustomer(db, regular, phone: "0900002222");
        var overdueCopy = AddCopy(db, "BC-OVR-01", status: BookCopyStatus.RENTED);
        var activeSlip = new RentalSlipModel
        {
            SlipNo = "RENT-20261201-0001",
            CustomerId = overdueCustomer.Id,
            TierId = regular.Id,
            RentDate = new DateOnly(2026, 12, 1),
            Status = RentalSlipStatus.ACTIVE,
            CreatedBy = actorId
        };
        db.RentalSlips.Add(activeSlip);
        db.RentalLines.Add(new RentalLineModel
        {
            SlipId = activeSlip.Id,
            CopyId = overdueCopy.Id,
            Status = RentalLineStatus.RENTING,
            DueAt = now.UtcDateTime.AddHours(-5)
        });
        await db.SaveChangesAsync();

        await Assert.ThrowsAsync<ConflictException>(() =>
            service.CreateDraftAsync(new CreateRentalRequest(overdueCustomer.Id), ActorContext(actorId)));

        var unpaidCustomer = AddCustomer(db, regular, phone: "0900003333");
        var unpaidCopy = AddCopy(db, "BC-UNP-01");
        var returnedSlip = new RentalSlipModel
        {
            SlipNo = "RENT-20261202-0001",
            CustomerId = unpaidCustomer.Id,
            TierId = regular.Id,
            RentDate = new DateOnly(2026, 12, 2),
            Status = RentalSlipStatus.RETURNED,
            CreatedBy = actorId
        };
        db.RentalSlips.Add(returnedSlip);
        db.RentalLines.Add(new RentalLineModel
        {
            SlipId = returnedSlip.Id,
            CopyId = unpaidCopy.Id,
            Status = RentalLineStatus.RETURNED,
            AdditionalAmountDue = 50_000,
            AdditionalAmountPaid = 10_000
        });
        await db.SaveChangesAsync();

        await Assert.ThrowsAsync<ConflictException>(() =>
            service.CreateDraftAsync(new CreateRentalRequest(unpaidCustomer.Id), ActorContext(actorId)));

        var maxedCustomer = AddCustomer(db, regular, phone: "0900004444");
        var maxSlip = new RentalSlipModel
        {
            SlipNo = "RENT-20261215-0001",
            CustomerId = maxedCustomer.Id,
            TierId = regular.Id,
            RentDate = new DateOnly(2026, 12, 15),
            Status = RentalSlipStatus.ACTIVE,
            CreatedBy = actorId
        };
        db.RentalSlips.Add(maxSlip);
        for (var i = 1; i <= 3; i++)
        {
            var copy = AddCopy(db, $"BC-MAX-0{i}", status: BookCopyStatus.RENTED);
            db.RentalLines.Add(new RentalLineModel
            {
                SlipId = maxSlip.Id,
                CopyId = copy.Id,
                Status = RentalLineStatus.RENTING,
                DueAt = now.UtcDateTime.AddDays(5)
            });
        }
        await db.SaveChangesAsync();

        await Assert.ThrowsAsync<ConflictException>(() =>
            service.CreateDraftAsync(new CreateRentalRequest(maxedCustomer.Id), ActorContext(actorId)));

        Assert.Equal(3, await db.RentalSlips.CountAsync());
    }

    [Fact]
    public async Task AddLine_Enforces_Channel_RentalRate_Locks_And_DepositWithoutDiscount()
    {
        await using var db = NewDb();
        var (service, actorId, _, silver) = CreateSut(db);
        var customer = AddCustomer(db, silver);

        var draft = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id, 7), ActorContext(actorId));

        var validCopy = AddCopy(db, "BC-RENT-01", sellingPrice: 120_000, rentalRate: 3_000);
        var saleOnlyCopy = AddCopy(db, "BC-SALE-01", availability: BookChannelAvailability.SALE_ONLY);
        var noRateCopy = AddCopy(db, "BC-NORATE-01", rentalRate: null);
        var rentedCopy = AddCopy(db, "BC-BUSY-01", status: BookCopyStatus.RENTED);

        var afterAdd = await service.AddLineAsync(draft.Id, new AddRentalLineRequest("bc-rent-01", 7));
        var line = Assert.Single(afterAdd.Lines);
        Assert.Equal("BC-RENT-01", line.CopyBarcode);
        Assert.Equal(120_000L, line.DepositAmount);
        Assert.Equal(120_000L, afterAdd.TotalDeposit);
        Assert.Equal(5m, line.RentDiscountPct);
        Assert.Equal(RentalPricingHelper.CalculateDiscountedFee(7, 3_000, 5m), line.BaseRentFee);
        Assert.Equal(4, afterAdd.Tier.RemainingBookQuota);

        await Assert.ThrowsAsync<ConflictException>(() =>
            service.AddLineAsync(draft.Id, new AddRentalLineRequest("BC-RENT-01", 7)));
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.AddLineAsync(draft.Id, new AddRentalLineRequest(saleOnlyCopy.CopyBarcode, 7)));
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.AddLineAsync(draft.Id, new AddRentalLineRequest(noRateCopy.CopyBarcode, 7)));
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.AddLineAsync(draft.Id, new AddRentalLineRequest(rentedCopy.CopyBarcode, 7)));
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.AddLineAsync(draft.Id, new AddRentalLineRequest(validCopy.CopyBarcode, 22)));

        // Another draft cannot lock the same copy while it is PENDING_DEPOSIT
        var secondCustomer = AddCustomer(db, silver, phone: "0909888777", fullName: "Trần B");
        var secondDraft = await service.CreateDraftAsync(new CreateRentalRequest(secondCustomer.Id), ActorContext(actorId));
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.AddLineAsync(secondDraft.Id, new AddRentalLineRequest("BC-RENT-01", 5)));

        // Removing the line releases the lock
        await service.RemoveLineAsync(draft.Id, line.Id);
        var secondAfterAdd = await service.AddLineAsync(secondDraft.Id, new AddRentalLineRequest("BC-RENT-01", 5));
        Assert.Single(secondAfterAdd.Lines);
    }

    [Fact]
    public async Task CancelDraft_ReleasesCopyLocks_AndRejectsActiveSlip()
    {
        await using var db = NewDb();
        var (service, actorId, regular, _) = CreateSut(db);
        var customer = AddCustomer(db, regular);
        var copy = AddCopy(db, "BC-CANCEL-01", sellingPrice: 90_000, rentalRate: 2_500);

        var draft = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id), ActorContext(actorId));
        await service.AddLineAsync(draft.Id, new AddRentalLineRequest(copy.CopyBarcode, 7));

        var cancelled = await service.CancelDraftAsync(
            draft.Id,
            new CancelRentalRequest("Khách đổi ý"),
            ActorContext(actorId));

        Assert.Equal(RentalSlipStatus.CANCELLED, cancelled.Status);
        Assert.All(cancelled.Lines, l => Assert.Equal(RentalLineStatus.CANCELLED, l.Status));
        Assert.True(await db.AuditLogs.AnyAsync(a => a.Action == "RENTAL_SLIP_CANCEL" && a.EntityId == draft.Id));

        // Copy can be added to a new draft immediately
        var newDraft = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id), ActorContext(actorId));
        var added = await service.AddLineAsync(newDraft.Id, new AddRentalLineRequest(copy.CopyBarcode, 7));
        Assert.Single(added.Lines);
    }

    [Fact]
    public async Task Complete_RequiresIdentityOverOneMillion_ActivatesSlip_AndIsIdempotent()
    {
        await using var db = NewDb();
        var now = new DateTimeOffset(2026, 12, 19, 14, 0, 0, TimeSpan.Zero);
        var (service, actorId, regular, _) = CreateSut(db, now);

        var openSession = new CashSessionModel
        {
            OpenedBy = actorId,
            OpeningBalance = 500_000,
            Status = CashSessionStatus.OPEN
        };
        db.CashSessions.Add(openSession);
        await db.SaveChangesAsync();

        var customerWithoutId = AddCustomer(
            db,
            regular,
            phone: "0911111111",
            nationalId: null,
            address: null);
        var expensiveCopy = AddCopy(db, "BC-EXP-01", sellingPrice: 1_200_000, rentalRate: 10_000);

        var draftHigh = await service.CreateDraftAsync(new CreateRentalRequest(customerWithoutId.Id), ActorContext(actorId));
        await service.AddLineAsync(draftHigh.Id, new AddRentalLineRequest(expensiveCopy.CopyBarcode, 5));

        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.CompleteAsync(
                draftHigh.Id,
                new CompleteRentalRequest(PaymentMethod.CASH, "idem-high-1", CashReceived: 1_200_000),
                ActorContext(actorId)));

        // Customer with full CCCD + Address succeeds
        var customerFull = AddCustomer(db, regular, phone: "0922222222");
        var normalCopy = AddCopy(db, "BC-OK-01", sellingPrice: 1_100_000, rentalRate: 8_000);
        var draft = await service.CreateDraftAsync(new CreateRentalRequest(customerFull.Id), ActorContext(actorId));
        await service.AddLineAsync(draft.Id, new AddRentalLineRequest(normalCopy.CopyBarcode, 6));

        var completed = await service.CompleteAsync(
            draft.Id,
            new CompleteRentalRequest(PaymentMethod.CASH, "idem-ok-1", CashReceived: 1_200_000),
            ActorContext(actorId));

        Assert.Equal(RentalSlipStatus.ACTIVE, completed.Status);
        Assert.Equal(now.UtcDateTime, completed.ActivatedAt);
        var activeLine = Assert.Single(completed.Lines);
        Assert.Equal(RentalLineStatus.RENTING, activeLine.Status);
        Assert.Equal(now.UtcDateTime.AddDays(6), activeLine.DueAt);

        var dbCopy = await db.BookCopies.SingleAsync(c => c.Id == normalCopy.Id);
        Assert.Equal(BookCopyStatus.RENTED, dbCopy.Status);

        var payment = Assert.Single(completed.Payments);
        Assert.Equal(PaymentType.RENTAL_DEPOSIT, payment.PaymentType);
        Assert.Equal(PaymentDirection.IN, payment.Direction);
        Assert.Equal(1_100_000L, payment.Amount);
        Assert.Equal(openSession.Id, payment.CashSessionId);

        // Idempotent retry returns same active slip without creating second payment
        var retried = await service.CompleteAsync(
            draft.Id,
            new CompleteRentalRequest(PaymentMethod.CASH, "idem-ok-1", CashReceived: 1_200_000),
            ActorContext(actorId));
        Assert.Equal(RentalSlipStatus.ACTIVE, retried.Status);
        Assert.Equal(1, await db.Payments.CountAsync(p => p.RentalSlipId == draft.Id));

        // Cannot cancel an ACTIVE slip
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.CancelDraftAsync(draft.Id, new CancelRentalRequest("Thử hủy"), ActorContext(actorId)));
    }

    [Fact]
    public async Task SearchAndDetail_SupportsSlipNo_CopyBarcode_Customer_AndPreviewDays()
    {
        await using var db = NewDb();
        var (service, actorId, _, silver) = CreateSut(db);
        var customer = AddCustomer(db, silver, phone: "0988776655", fullName: "Lê Minh Hoàng");
        var copy = AddCopy(db, "BC-FIND-99", sellingPrice: 100_000, rentalRate: 4_000);

        var draft = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id), ActorContext(actorId));
        await service.AddLineAsync(draft.Id, new AddRentalLineRequest(copy.CopyBarcode, 5));

        var byBarcode = await service.GetRentalsAsync(new RentalQuery(Search: "BC-FIND-99"));
        Assert.Single(byBarcode.Items);
        Assert.Equal(draft.SlipNo, byBarcode.Items[0].SlipNo);

        var byPhone = await service.GetRentalsAsync(new RentalQuery(Search: "0988776655"));
        Assert.Single(byPhone.Items);

        var detailWithPreview = await service.GetRentalByIdAsync(draft.Id, previewDays: 10);
        Assert.Equal((short)10, detailWithPreview.PreviewDays);
        Assert.Equal(RentalPricingHelper.CalculateDiscountedFee(10, 4_000, 5m), detailWithPreview.PreviewFeeForRequestedDays);
    }

    [Fact]
    public void RolePermissionCatalog_GrantsAdminAndCashier_AndDeniesInventoryManager_ForRentals()
    {
        var rentalPerms = RolePermissionService.Defaults
            .Where(item => item.PermissionCode.StartsWith("Rentals.", StringComparison.Ordinal))
            .ToList();

        Assert.Equal(7, rentalPerms.Count);
        Assert.All(rentalPerms, item =>
        {
            Assert.True(item.AdminAllowed);
            Assert.True(item.CashierAllowed);
            Assert.False(item.WarehouseAllowed);
        });
    }
}
