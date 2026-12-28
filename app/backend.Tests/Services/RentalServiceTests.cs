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
    private sealed class MutableTimeProvider(DateTimeOffset utcNow) : TimeProvider
    {
        public DateTimeOffset Current { get; set; } = utcNow;
        public override DateTimeOffset GetUtcNow() => Current;
    }

    private static AppDbContext NewDb() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
        .Options);

    private static (RentalService Service, Guid ActorId, MembershipTierModel Regular, MembershipTierModel Silver, MutableTimeProvider Clock)
        CreateSutWithClock(AppDbContext db, DateTimeOffset? now = null)
    {
        var clock = new MutableTimeProvider(now ?? new DateTimeOffset(2026, 12, 19, 10, 0, 0, TimeSpan.Zero));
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
        var membership = new MembershipService(db);
        var service = new RentalService(db, audit, settings, membership, clock);
        return (service, actor.Id, regular, silver, clock);
    }

    private static (RentalService Service, Guid ActorId, MembershipTierModel Regular, MembershipTierModel Silver)
        CreateSut(AppDbContext db, DateTimeOffset? now = null)
    {
        var (service, actorId, regular, silver, _) = CreateSutWithClock(db, now);
        return (service, actorId, regular, silver);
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
    public async Task CreateDraft_WithCopyBarcodes_HoldsValidCopies_AndReportsEachRejectedLine()
    {
        // PDR-012 §2 / spec A1.7: scan first, pick the customer later, hold every copy in one request.
        await using var db = NewDb();
        var (service, actorId, regular, _) = CreateSut(db);
        var customer = AddCustomer(db, regular);
        var other = AddCustomer(db, regular, phone: "0907777777", fullName: "Khách khác");
        AddCopy(db, "BC-H-01");
        AddCopy(db, "BC-H-02");
        AddCopy(db, "BC-H-03");
        AddCopy(db, "BC-H-04");
        AddCopy(db, "BC-SALE-ONLY", availability: BookChannelAvailability.SALE_ONLY);
        AddCopy(db, "BC-TAKEN");
        var otherDraft = await service.CreateDraftAsync(new CreateRentalRequest(other.Id), ActorContext(actorId));
        await service.AddLineAsync(otherDraft.Id, new AddRentalLineRequest("BC-TAKEN", 3));

        var draft = await service.CreateDraftAsync(
            new CreateRentalRequest(customer.Id, RentalDays: 5, CopyBarcodes:
                ["bc-h-01", "BC-H-01", "BC-SALE-ONLY", "BC-TAKEN", "BC-MISSING", "BC-H-02", "BC-H-03", "BC-H-04"]),
            ActorContext(actorId));

        // Regular tier holds at most 3 books; the fourth valid copy is rejected for quota.
        Assert.Equal(["BC-H-01", "BC-H-02", "BC-H-03"], draft.Lines.Select(l => l.CopyBarcode).Order());
        Assert.All(draft.Lines, l => Assert.Equal(5, l.InitialDays));
        Assert.Equal(["BC-H-04", "BC-MISSING", "BC-SALE-ONLY", "BC-TAKEN"], draft.RejectedLines.Select(r => r.CopyBarcode).Order());
        Assert.All(draft.RejectedLines, r => Assert.False(string.IsNullOrWhiteSpace(r.Reason)));
        Assert.Contains("hạn mức", draft.RejectedLines.Single(r => r.CopyBarcode == "BC-H-04").Reason);

        // The rejected copies stay free: the other customer still holds BC-TAKEN, BC-H-04 can be rented elsewhere.
        Assert.Equal(1, await db.RentalLines.CountAsync(l => l.SlipId == otherDraft.Id));
        Assert.Equal(3, await db.RentalLines.CountAsync(l => l.SlipId == draft.Id));
    }

    [Fact]
    public async Task CreateDraft_WithoutCopyBarcodes_KeepsEmptyRejectedLines_AndRejectsOversizedBatch()
    {
        await using var db = NewDb();
        var (service, actorId, regular, _) = CreateSut(db);
        var customer = AddCustomer(db, regular);

        var plain = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id), ActorContext(actorId));
        Assert.Empty(plain.Lines);
        Assert.Empty(plain.RejectedLines);

        var tooMany = Enumerable.Range(1, CreateRentalRequest.MaxCopyBarcodes + 1).Select(i => $"BC-{i:D4}").ToList();
        var other = AddCustomer(db, regular, phone: "0908888888");
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.CreateDraftAsync(new CreateRentalRequest(other.Id, CopyBarcodes: tooMany), ActorContext(actorId)));
    }

    [Fact]
    public async Task Complete_WithIdentityInRequest_SavesProfileInSameCall_AndBlankValuesKeepExisting()
    {
        // Spec A1.9: CCCD/address go with the deposit instead of a separate customer update.
        await using var db = NewDb();
        var (service, actorId, regular, _) = CreateSut(db);
        db.CashSessions.Add(new CashSessionModel { OpenedBy = actorId, OpeningBalance = 0, Status = CashSessionStatus.OPEN });
        await db.SaveChangesAsync();
        var customer = AddCustomer(db, regular, phone: "0933333333", nationalId: null, address: null);
        AddCopy(db, "BC-ID-01", sellingPrice: 1_500_000, rentalRate: 10_000);

        var draft = await service.CreateDraftAsync(
            new CreateRentalRequest(customer.Id, RentalDays: 3, CopyBarcodes: ["BC-ID-01"]), ActorContext(actorId));

        var completed = await service.CompleteAsync(
            draft.Id,
            new CompleteRentalRequest(PaymentMethod.CASH, "idem-identity-1", CashReceived: 1_500_000,
                NationalId: "  079123456789 ", Address: " 12 Lê Lợi, Quận 1 "),
            ActorContext(actorId));

        Assert.Equal(RentalSlipStatus.ACTIVE, completed.Status);
        var saved = await db.Customers.AsNoTracking().SingleAsync(c => c.Id == customer.Id);
        Assert.Equal("079123456789", saved.NationalId);
        Assert.Equal("12 Lê Lợi, Quận 1", saved.Address);

        // Blank identity on a later deposit does not erase the stored profile.
        AddCopy(db, "BC-ID-02", sellingPrice: 1_200_000, rentalRate: 10_000);
        var second = await service.CreateDraftAsync(
            new CreateRentalRequest(customer.Id, RentalDays: 3, CopyBarcodes: ["BC-ID-02"]), ActorContext(actorId));
        await service.CompleteAsync(
            second.Id,
            new CompleteRentalRequest(PaymentMethod.CASH, "idem-identity-2", CashReceived: 1_200_000, NationalId: " ", Address: ""),
            ActorContext(actorId));
        var unchanged = await db.Customers.AsNoTracking().SingleAsync(c => c.Id == customer.Id);
        Assert.Equal("079123456789", unchanged.NationalId);

        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.CompleteAsync(
                second.Id,
                new CompleteRentalRequest(PaymentMethod.CASH, "idem-identity-3", NationalId: new string('9', 21)),
                ActorContext(actorId)));
    }

    [Fact]
    public async Task RemoveLine_DropsStrayExtensionsAndImages_OfAnUndeliveredLine()
    {
        // Seed slip PT-000001 has a PENDING_DEPOSIT line with an extension row; removing it used to fail on the FK (500).
        await using var db = NewDb();
        var (service, actorId, regular, _) = CreateSut(db);
        var customer = AddCustomer(db, regular);
        AddCopy(db, "BC-STRAY-01");
        var draft = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id, 3, ["BC-STRAY-01"]), ActorContext(actorId));
        var line = Assert.Single(draft.Lines);
        db.RentalExtensions.Add(new RentalExtensionModel { RentalLineId = line.Id, Seq = 1, DaysAdded = 3, PerformedBy = actorId });
        db.RentalLineImages.Add(new RentalLineImageModel { RentalLineId = line.Id, PublicImageId = "stray" });
        await db.SaveChangesAsync();

        var updated = await service.RemoveLineAsync(draft.Id, line.Id);

        Assert.Empty(updated.Lines);
        Assert.False(await db.RentalExtensions.AnyAsync(e => e.RentalLineId == line.Id));
        Assert.False(await db.RentalLineImages.AnyAsync(i => i.RentalLineId == line.Id));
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

        Assert.Equal(10, rentalPerms.Count);
        Assert.All(rentalPerms, item =>
        {
            Assert.True(item.AdminAllowed);
            Assert.True(item.CashierAllowed);
            Assert.False(item.WarehouseAllowed);
        });
    }

    [Fact]
    public async Task Extend_AllowsUpToTwoTimesInTermWithoutPayment_AndRejectsThirdOrOverdue()
    {
        await using var db = NewDb();
        var start = new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);
        var (service, actorId, regular, _, clock) = CreateSutWithClock(db, start);
        var customer = AddCustomer(db, regular);
        var copy = AddCopy(db, "BC-EXT-01", sellingPrice: 100_000, rentalRate: 2_000);

        var draft = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id), ActorContext(actorId));
        await service.AddLineAsync(draft.Id, new AddRentalLineRequest(copy.CopyBarcode, 7));
        await service.CompleteAsync(draft.Id, new CompleteRentalRequest(PaymentMethod.CASH, "dep-ext-1"), ActorContext(actorId));

        // Invalid days > 7
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.ExtendAsync(draft.Id, new ExtendRentalRequest(8), ActorContext(actorId)));

        // Extension #1 (+5 days)
        clock.Current = start.AddDays(5);
        var ext1 = await service.ExtendAsync(draft.Id, new ExtendRentalRequest(5, "Khách đọc thêm"), ActorContext(actorId));
        Assert.Single(ext1.Extensions);
        Assert.Equal((short)1, ext1.Lines[0].ExtensionCount);
        Assert.Equal((short)12, ext1.Lines[0].TotalDays);
        Assert.Equal(start.UtcDateTime.AddDays(12), ext1.Lines[0].DueAt);
        Assert.Equal(10_000L, ext1.Lines[0].ExtensionFeeTotal);
        Assert.Equal(1, await db.Payments.CountAsync(p => p.RentalSlipId == draft.Id)); // no payment on extension

        // Extension #2 (+7 days)
        clock.Current = start.AddDays(11);
        var ext2 = await service.ExtendAsync(draft.Id, new ExtendRentalRequest(7), ActorContext(actorId));
        Assert.Equal(2, ext2.Extensions.Count);
        Assert.Equal((short)2, ext2.Lines[0].ExtensionCount);
        Assert.Equal((short)19, ext2.Lines[0].TotalDays);
        Assert.Equal(start.UtcDateTime.AddDays(19), ext2.Lines[0].DueAt);
        Assert.Equal(24_000L, ext2.Lines[0].ExtensionFeeTotal);

        // Extension #3 rejected
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.ExtendAsync(draft.Id, new ExtendRentalRequest(3), ActorContext(actorId)));

        // Overdue slip cannot be extended even with 0 extensions
        var copy2 = AddCopy(db, "BC-EXT-02", sellingPrice: 80_000, rentalRate: 2_000);
        var draft2 = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id), ActorContext(actorId));
        await service.AddLineAsync(draft2.Id, new AddRentalLineRequest(copy2.CopyBarcode, 3));
        await service.CompleteAsync(draft2.Id, new CompleteRentalRequest(PaymentMethod.CASH, "dep-ext-2"), ActorContext(actorId));

        clock.Current = start.AddDays(15); // past DueAt (start + 11 + 3 = 14)
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.ExtendAsync(draft2.Id, new ExtendRentalRequest(3), ActorContext(actorId)));
    }

    [Fact]
    public async Task QuoteReturn_ValidatesFullScan_EarlyReturn_ExtensionSplit_GracePeriod_AndLostBook()
    {
        await using var db = NewDb();
        var start = new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);
        var (service, actorId, _, silver, clock) = CreateSutWithClock(db, start);
        var customer = AddCustomer(db, silver);
        var copy1 = AddCopy(db, "BC-Q-01", sellingPrice: 100_000, rentalRate: 3_000);
        var copy2 = AddCopy(db, "BC-Q-02", sellingPrice: 80_000, rentalRate: 2_000);

        var draft = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id), ActorContext(actorId));
        await service.AddLineAsync(draft.Id, new AddRentalLineRequest(copy1.CopyBarcode, 7));
        await service.AddLineAsync(draft.Id, new AddRentalLineRequest(copy2.CopyBarcode, 7));
        await service.CompleteAsync(draft.Id, new CompleteRentalRequest(PaymentMethod.CASH, "dep-q-1"), ActorContext(actorId));

        // Partial return rejected
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.QuoteReturnAsync(draft.Id, new ReturnQuoteRequest([
                new ReturnLineEvaluationRequest(copy1.CopyBarcode, CopyCondition.NORMAL)
            ])));

        // Unknown barcode rejected
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.QuoteReturnAsync(draft.Id, new ReturnQuoteRequest([
                new ReturnLineEvaluationRequest(copy1.CopyBarcode, CopyCondition.NORMAL),
                new ReturnLineEvaluationRequest("BC-UNKNOWN", CopyCondition.NORMAL)
            ])));

        // Early return after 50 hours (3 days), copy1 NORMAL (-5% Silver), copy2 LOST
        var quoteEarly = await service.QuoteReturnAsync(draft.Id, new ReturnQuoteRequest(
            [
                new ReturnLineEvaluationRequest(copy1.CopyBarcode, CopyCondition.NORMAL),
                new ReturnLineEvaluationRequest(copy2.CopyBarcode, CopyCondition.LOST)
            ],
            ReturnedAt: start.UtcDateTime.AddHours(50)));

        Assert.True(quoteEarly.CanSettle);
        var q1 = quoteEarly.Lines.Single(l => l.CopyBarcode == "BC-Q-01");
        Assert.Equal((short)3, q1.ActualDaysHeld);
        Assert.Equal(8_550L, q1.ChargedRentFee);
        Assert.Equal(0L, q1.ChargedExtensionFee);
        Assert.Equal(BookCopyStatus.AVAILABLE, q1.CopyStatusAfter);

        var q2 = quoteEarly.Lines.Single(l => l.CopyBarcode == "BC-Q-02");
        Assert.Equal(80_000L, q2.LostRetainedAmount);
        Assert.Equal(0L, q2.ChargedRentFee);
        Assert.Equal(0L, q2.ChargedLatePenalty);
        Assert.Equal(BookCopyStatus.LOST, q2.CopyStatusAfter);

        Assert.Equal(180_000L, quoteEarly.TotalDeposit);
        Assert.Equal(88_550L, quoteEarly.TotalObligation);
        Assert.Equal(91_450L, quoteEarly.RefundAmount);
        Assert.Equal(0L, quoteEarly.AdditionalAmountDue);
        Assert.Equal(8_550L, quoteEarly.EligibleSpendGain);

        // Extend +5 days, return after 9 days -> split 7 base days + 2 extension days (no double count)
        clock.Current = start.AddDays(6);
        await service.ExtendAsync(draft.Id, new ExtendRentalRequest(5), ActorContext(actorId));

        var quoteExtended = await service.QuoteReturnAsync(draft.Id, new ReturnQuoteRequest(
            [
                new ReturnLineEvaluationRequest(copy1.CopyBarcode, CopyCondition.NORMAL),
                new ReturnLineEvaluationRequest(copy2.CopyBarcode, CopyCondition.DAMAGED, DamageConditionName: "Vẽ bẩn / Ố vàng trang")
            ],
            ReturnedAt: start.UtcDateTime.AddDays(9)));

        var extQ1 = quoteExtended.Lines.Single(l => l.CopyBarcode == "BC-Q-01");
        Assert.Equal(RentalPricingHelper.CalculateDiscountedFee(7, 3_000, 5m), extQ1.ChargedRentFee);
        Assert.Equal(RentalPricingHelper.CalculateDiscountedFee(2, 3_000, 5m), extQ1.ChargedExtensionFee);
        Assert.Equal(0L, extQ1.ChargedLatePenalty);

        var extQ2 = quoteExtended.Lines.Single(l => l.CopyBarcode == "BC-Q-02");
        Assert.Equal(32_000L, extQ2.ChargedDamagePenalty); // 40% of 80_000
        Assert.Equal(BookCopyStatus.DAMAGED, extQ2.CopyStatusAfter);

        // Grace period test: DueAt is start + 12d; +1h59m => 0 late, +2h01m => 1 day late (150% DailyRate, no discount)
        var quoteWithinGrace = await service.QuoteReturnAsync(draft.Id, new ReturnQuoteRequest(
            [
                new ReturnLineEvaluationRequest(copy1.CopyBarcode, CopyCondition.NORMAL),
                new ReturnLineEvaluationRequest(copy2.CopyBarcode, CopyCondition.NORMAL)
            ],
            ReturnedAt: start.UtcDateTime.AddDays(12).AddHours(1).AddMinutes(59)));
        Assert.Equal(0L, quoteWithinGrace.TotalLatePenalty);

        var quoteOverGrace = await service.QuoteReturnAsync(draft.Id, new ReturnQuoteRequest(
            [
                new ReturnLineEvaluationRequest(copy1.CopyBarcode, CopyCondition.NORMAL),
                new ReturnLineEvaluationRequest(copy2.CopyBarcode, CopyCondition.NORMAL)
            ],
            ReturnedAt: start.UtcDateTime.AddDays(12).AddHours(2).AddMinutes(1)));
        Assert.Equal(4_500L, quoteOverGrace.Lines.Single(l => l.CopyBarcode == "BC-Q-01").ChargedLatePenalty);
        Assert.Equal(3_000L, quoteOverGrace.Lines.Single(l => l.CopyBarcode == "BC-Q-02").ChargedLatePenalty);
    }

    [Fact]
    public async Task SettleReturn_RefundsSurplus_UpdatesCopies_EligibleSpend_Tier_AndIsIdempotent()
    {
        await using var db = NewDb();
        var start = new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);
        var (service, actorId, regular, _, clock) = CreateSutWithClock(db, start);

        var openSession = new CashSessionModel { OpenedBy = actorId, OpeningBalance = 500_000, Status = CashSessionStatus.OPEN };
        db.CashSessions.Add(openSession);

        var customer = AddCustomer(db, regular, phone: "0933333333");
        customer.EligibleSpend = 995_000; // 5_000 away from SILVER (1_000_000)
        await db.SaveChangesAsync();

        var copy1 = AddCopy(db, "BC-SET-01", sellingPrice: 100_000, rentalRate: 3_000);
        var copy2 = AddCopy(db, "BC-SET-02", sellingPrice: 100_000, rentalRate: 3_000);
        var copy3 = AddCopy(db, "BC-SET-03", sellingPrice: 100_000, rentalRate: 3_000);

        var draft = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id), ActorContext(actorId));
        await service.AddLineAsync(draft.Id, new AddRentalLineRequest(copy1.CopyBarcode, 5));
        await service.AddLineAsync(draft.Id, new AddRentalLineRequest(copy2.CopyBarcode, 5));
        await service.AddLineAsync(draft.Id, new AddRentalLineRequest(copy3.CopyBarcode, 5));
        await service.CompleteAsync(draft.Id, new CompleteRentalRequest(PaymentMethod.CASH, "dep-set-1"), ActorContext(actorId));

        clock.Current = start.AddDays(3);
        var settlementRequest = new SettleReturnRequest(
            [
                new ReturnLineEvaluationRequest(copy1.CopyBarcode, CopyCondition.NORMAL),
                new ReturnLineEvaluationRequest(copy2.CopyBarcode, CopyCondition.DAMAGED, DamageConditionName: "Mất bìa / Rách bìa nhẹ"),
                new ReturnLineEvaluationRequest(copy3.CopyBarcode, CopyCondition.LOST)
            ],
            IdempotencyKey: "ret-idem-1",
            SettlementMethod: PaymentMethod.CASH);

        var settled = await service.SettleReturnAsync(draft.Id, settlementRequest, ActorContext(actorId));

        Assert.Equal(ReturnStatus.SETTLED, settled.Status);
        // Copy1: 3d*3000=9000; Copy2: 9000 + 20% damage (20000) = 29000; Copy3 LOST: 100000 retained, 0 rent
        // Total obligation = 138_000; deposit = 300_000; refund = 162_000; eligibleSpendGain = 18_000
        Assert.Equal(138_000L, settled.Quote.TotalObligation);
        Assert.Equal(162_000L, settled.Quote.RefundAmount);
        Assert.Equal(18_000L, settled.Quote.EligibleSpendGain);
        Assert.Equal(1_013_000L, settled.NewEligibleSpend);
        Assert.Equal(MembershipTierName.REGULAR, settled.PreviousTierName);
        Assert.Equal(MembershipTierName.SILVER, settled.NewTierName);
        Assert.True(settled.TierChanged);

        Assert.NotNull(settled.Payment);
        Assert.Equal(PaymentType.DEPOSIT_REFUND, settled.Payment!.PaymentType);
        Assert.Equal(PaymentDirection.OUT, settled.Payment.Direction);
        Assert.Equal(162_000L, settled.Payment.Amount);
        Assert.Equal(openSession.Id, settled.Payment.CashSessionId);

        Assert.Equal(BookCopyStatus.AVAILABLE, (await db.BookCopies.SingleAsync(c => c.Id == copy1.Id)).Status);
        Assert.Equal(BookCopyStatus.DAMAGED, (await db.BookCopies.SingleAsync(c => c.Id == copy2.Id)).Status);
        Assert.Equal(BookCopyStatus.LOST, (await db.BookCopies.SingleAsync(c => c.Id == copy3.Id)).Status);
        Assert.All(await db.RentalLines.Where(l => l.SlipId == draft.Id).ToListAsync(), l => Assert.Null(l.DamageLevelId));

        // Idempotent retry does not double-add EligibleSpend or duplicate Payment
        var retried = await service.SettleReturnAsync(draft.Id, settlementRequest, ActorContext(actorId));
        Assert.Equal(settled.ReturnId, retried.ReturnId);
        Assert.Equal(1_013_000L, (await db.Customers.SingleAsync(c => c.Id == customer.Id)).EligibleSpend);
        Assert.Equal(1, await db.Payments.CountAsync(p => p.ReturnId == settled.ReturnId));
    }

    [Fact]
    public async Task SettleReturn_BlocksUnapprovedCustomDamage_AndCollectsAdditionalChargeWhenDepositInsufficient()
    {
        await using var db = NewDb();
        var start = new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);
        var (service, actorId, regular, _, clock) = CreateSutWithClock(db, start);
        var customer = AddCustomer(db, regular, phone: "0944444444");
        var copy = AddCopy(db, "BC-DMG-01", sellingPrice: 50_000, rentalRate: 5_000);

        var draft = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id), ActorContext(actorId));
        await service.AddLineAsync(draft.Id, new AddRentalLineRequest(copy.CopyBarcode, 5));
        var active = await service.CompleteAsync(draft.Id, new CompleteRentalRequest(PaymentMethod.CASH, "dep-dmg-1"), ActorContext(actorId));
        var rentalLineId = active.Lines[0].Id;

        // Submit custom damage penalty via DamagePenaltyApprovalService (pending approval)
        var approvalService = new backend.src.Services.ApprovalServices.DamagePenaltyApprovalService(
            db, new AuditLogService(db), clock);
        await approvalService.CreateAsync(
            new backend.src.Dto.ApprovalDto.CreateDamagePenaltyApprovalRequestDto(
                rentalLineId,
                "Bong gáy + thấm nước nặng",
                70m,
                35_000L,
                "Đề xuất 70% ngoài khung chuẩn",
                null),
            ActorContext(actorId));

        // DueAt = start + 5d, graceDeadline = start + 5d + 2h; at start + 10d + 1h overdue = 4d 23h -> 5 late days
        // rent 25_000 + late 5*5000*1.5=37_500 + custom damage 35_000 = 97_500 > 50_000 deposit!
        clock.Current = start.AddDays(10).AddHours(1);

        var quotePending = await service.QuoteReturnAsync(draft.Id, new ReturnQuoteRequest([
            new ReturnLineEvaluationRequest(copy.CopyBarcode, CopyCondition.DAMAGED, IsCustomDamage: true)
        ]));
        Assert.False(quotePending.CanSettle);
        Assert.NotEmpty(quotePending.BlockingReasons);

        // Settlement blocked until Admin approves
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.SettleReturnAsync(draft.Id, new SettleReturnRequest(
                [new ReturnLineEvaluationRequest(copy.CopyBarcode, CopyCondition.DAMAGED, IsCustomDamage: true)],
                IdempotencyKey: "ret-dmg-1",
                SettlementMethod: PaymentMethod.BANK_TRANSFER),
                ActorContext(actorId)));

        // The requester cannot approve; a separate Admin must decide.
        var decision = new backend.src.Dto.ApprovalDto.UpdateApprovalStatusRequestDto(ApprovalStatus.APPROVED, "Duyệt mức 35k");
        await Assert.ThrowsAsync<ForbiddenException>(() =>
            approvalService.UpdateStatusAsync(rentalLineId, decision, isAdmin: true, ActorContext(actorId)));
        var adminRole = new RoleModel { RoleName = RoleName.ADMIN, IsActive = true };
        var admin = new EmployeeModel { FullName = "Admin duyệt", Email = "admin@cloud.io", RoleId = adminRole.Id, Status = EmployeeStatus.ACTIVE };
        db.AddRange(adminRole, admin);
        await db.SaveChangesAsync();
        await approvalService.UpdateStatusAsync(rentalLineId, decision, isAdmin: true, ActorContext(admin.Id));

        var quoteApproved = await service.QuoteReturnAsync(draft.Id, new ReturnQuoteRequest([
            new ReturnLineEvaluationRequest(copy.CopyBarcode, CopyCondition.DAMAGED, IsCustomDamage: true)
        ]));
        Assert.True(quoteApproved.CanSettle);
        Assert.Equal(35_000L, quoteApproved.TotalDamagePenalty);
        Assert.Equal(47_500L, quoteApproved.AdditionalAmountDue); // 97_500 - 50_000

        // Insufficient cash rejected
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.SettleReturnAsync(draft.Id, new SettleReturnRequest(
                [new ReturnLineEvaluationRequest(copy.CopyBarcode, CopyCondition.DAMAGED, IsCustomDamage: true)],
                IdempotencyKey: "ret-dmg-low",
                SettlementMethod: PaymentMethod.CASH,
                CashReceived: 20_000),
                ActorContext(actorId)));

        // Settle with BANK_TRANSFER
        var settled = await service.SettleReturnAsync(draft.Id, new SettleReturnRequest(
            [new ReturnLineEvaluationRequest(copy.CopyBarcode, CopyCondition.DAMAGED, IsCustomDamage: true)],
            IdempotencyKey: "ret-dmg-2",
            SettlementMethod: PaymentMethod.BANK_TRANSFER,
            BankReference: "VCB-ADD-01"),
            ActorContext(actorId));

        Assert.NotNull(settled.Payment);
        Assert.Equal(PaymentType.RETURN_CHARGE, settled.Payment!.PaymentType);
        Assert.Equal(PaymentDirection.IN, settled.Payment.Direction);
        Assert.Equal(47_500L, settled.Payment.Amount);
        Assert.Equal("VCB-ADD-01", settled.Payment.BankReference);

        // Verify CustomerHistoryService sees 0 outstanding after settlement
        var history = new CustomerHistoryService(db);
        var summary = await history.GetSummaryAsync(customer.Id);
        Assert.Equal(0L, summary.OutstandingAmount);
        Assert.Equal(25_000L, summary.RentalSpend);
        Assert.Equal(summary.ComputedEligibleSpend, summary.StoredEligibleSpend);
    }

    [Fact]
    public async Task OverdueBlock_RespectsConfiguredGracePeriodHours_BeforeBlockingNewRental()
    {
        await using var db = NewDb();
        var start = new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);
        var (service, actorId, regular, _, clock) = CreateSutWithClock(db, start);
        var customer = AddCustomer(db, regular);
        var copy1 = AddCopy(db, "BC-GRACE-01", sellingPrice: 80_000, rentalRate: 2_000);

        var activeSlip = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id), ActorContext(actorId));
        await service.AddLineAsync(activeSlip.Id, new AddRentalLineRequest(copy1.CopyBarcode, 3));
        await service.CompleteAsync(activeSlip.Id, new CompleteRentalRequest(PaymentMethod.CASH, "dep-grace-1"), ActorContext(actorId));

        // DueAt is start + 3 days. Default GracePeriodHours is 2 hours.
        // At +1 hour past DueAt (still inside 2h grace period), customer is NOT blocked from creating a new rental draft.
        clock.Current = start.AddDays(3).AddHours(1);
        var allowedDraft = await service.CreateDraftAsync(new CreateRentalRequest(customer.Id), ActorContext(actorId));
        Assert.Equal(RentalSlipStatus.DRAFT, allowedDraft.Status);
        await service.CancelDraftAsync(allowedDraft.Id, new CancelRentalRequest("cleanup"), ActorContext(actorId));

        // At +2 hours + 1 minute past DueAt (outside grace period), customer IS blocked as overdue.
        clock.Current = start.AddDays(3).AddHours(2).AddMinutes(1);
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.CreateDraftAsync(new CreateRentalRequest(customer.Id), ActorContext(actorId)));
    }
}
