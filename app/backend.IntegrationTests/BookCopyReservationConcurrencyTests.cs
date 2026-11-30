using backend.src.Data;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.IntegrationTests;

[Collection("Book copy reservation tests")]
public sealed class BookCopyReservationConcurrencyTests
{
    [PostgresFact]
    public async Task ConcurrentSaleAndRentalClaims_OnlyOneOwnerSucceeds()
    {
        var seeded = await SeedAsync();
        var results = await Task.WhenAll(
            TryClaimAsync(PosReservationOwnerType.SALE, Guid.NewGuid(), seeded),
            TryClaimAsync(PosReservationOwnerType.RENTAL, Guid.NewGuid(), seeded));

        Assert.Single(results, result => result);
        Assert.Single(results, result => !result);

        await using var db = CreateDbContext();
        var reservation = await db.BookCopyReservations.SingleAsync(x => x.CopyId == seeded.CopyId);
        Assert.True(reservation.OwnerType is PosReservationOwnerType.SALE or PosReservationOwnerType.RENTAL);
    }

    [PostgresFact]
    public async Task ExpiredClaim_CanBeTakenByAnotherOwner()
    {
        var seeded = await SeedAsync();
        var firstOwner = Guid.NewGuid();
        await ClaimAsync(PosReservationOwnerType.SALE, firstOwner, seeded);

        await using (var db = CreateDbContext())
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE public.book_copy_reservations SET \"ExpiresAt\" = now() - interval '1 second' WHERE \"CopyId\" = {seeded.CopyId}");

        var secondOwner = Guid.NewGuid();
        await ClaimAsync(PosReservationOwnerType.RENTAL, secondOwner, seeded);

        await using var verify = CreateDbContext();
        var reservation = await verify.BookCopyReservations.SingleAsync(x => x.CopyId == seeded.CopyId);
        Assert.Equal(PosReservationOwnerType.RENTAL, reservation.OwnerType);
        Assert.Equal(secondOwner, reservation.OwnerId);
        Assert.Equal(2, reservation.Version);
    }

    [PostgresFact]
    public async Task PendingPayment_PreventsReservationRelease()
    {
        var seeded = await SeedAsync();
        var invoice = await CreateSaleInvoiceAsync(seeded);
        await ClaimAsync(PosReservationOwnerType.SALE, invoice.Id, seeded);
        await AddPendingPaymentAsync(seeded, invoice.Id);

        await using var db = CreateDbContext();
        var service = new BookCopyReservationService(db);
        await Assert.ThrowsAsync<ConflictException>(() => service.ReleaseOwnerAsync(
            PosReservationOwnerType.SALE, invoice.Id));
    }

    [PostgresFact]
    public async Task SameIdempotencyKeyAndPayload_ReplaysResourceButChangedPayloadConflicts()
    {
        var seeded = await SeedAsync();
        var operationKey = $"sale.create.{Guid.NewGuid():N}";
        var resourceId = Guid.NewGuid();

        await using (var db = CreateDbContext())
        await using (var transaction = await db.Database.BeginTransactionAsync())
        {
            var service = new PosCommandIdempotencyService(db);
            var command = await service.BeginAsync(seeded.EmployeeId, "sale.create", operationKey, new { seeded.CopyId });
            Assert.False(command.IsReplay);
            await service.CompleteAsync(command.Id, "SALE", resourceId);
            await transaction.CommitAsync();
        }

        await using (var db = CreateDbContext())
        await using (var transaction = await db.Database.BeginTransactionAsync())
        {
            var service = new PosCommandIdempotencyService(db);
            var replay = await service.BeginAsync(seeded.EmployeeId, "sale.create", operationKey, new { seeded.CopyId });
            Assert.True(replay.IsReplay);
            Assert.Equal(resourceId, replay.ResourceId);
            await transaction.CommitAsync();
        }

        await using (var db = CreateDbContext())
        await using (var transaction = await db.Database.BeginTransactionAsync())
        {
            var service = new PosCommandIdempotencyService(db);
            await Assert.ThrowsAsync<ConflictException>(() => service.BeginAsync(
                seeded.EmployeeId, "sale.create", operationKey, new { CopyId = Guid.NewGuid() }));
        }
    }

    [PostgresFact]
    public async Task ConcurrentUpdates_OnlyOneVersionedSaleInvoiceWriteSucceeds()
    {
        var seeded = await SeedAsync();
        var invoice = await CreateSaleInvoiceAsync(seeded);
        await using var first = CreateDbContext();
        await using var second = CreateDbContext();
        var firstInvoice = await first.SaleInvoices.SingleAsync(x => x.Id == invoice.Id);
        var secondInvoice = await second.SaleInvoices.SingleAsync(x => x.Id == invoice.Id);

        firstInvoice.Subtotal = 100;
        await first.SaveChangesAsync();
        secondInvoice.Subtotal = 200;

        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => second.SaveChangesAsync());
        Assert.Equal(2, firstInvoice.Version);
    }

    private static async Task<bool> TryClaimAsync(PosReservationOwnerType ownerType, Guid ownerId, SeededCopy seeded)
    {
        try
        {
            await ClaimAsync(ownerType, ownerId, seeded);
            return true;
        }
        catch (ConflictException)
        {
            return false;
        }
    }

    private static async Task ClaimAsync(PosReservationOwnerType ownerType, Guid ownerId, SeededCopy seeded)
    {
        await using var db = CreateDbContext();
        await new BookCopyReservationService(db).ClaimAsync(
            ownerType, ownerId, [seeded.CopyId], seeded.EmployeeId, DateTimeOffset.UtcNow.AddMinutes(5));
    }

    private static AppDbContext CreateDbContext()
    {
        var connectionString = PostgresConnectionGuard.Validate(
            Environment.GetEnvironmentVariable("TEST_POSTGRES_CONNECTION")
            ?? throw new InvalidOperationException("TEST_POSTGRES_CONNECTION is required."));
        return new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(connectionString)
            .Options);
    }

    private static async Task<SeededCopy> SeedAsync()
    {
        await using var db = CreateDbContext();
        var role = await db.Roles.SingleOrDefaultAsync(x => x.RoleName == RoleName.CASHIER);
        var addRole = role is null;
        role ??= new RoleModel { RoleName = RoleName.CASHIER };
        var employee = new EmployeeModel
        {
            RoleId = role.Id,
            Email = $"{Guid.NewGuid():N}@integration.test",
            FullName = "Integration Cashier",
            Password = "not-used",
            Phone = "0000000000",
            Status = EmployeeStatus.ACTIVE
        };
        var series = new BookSeriesModel { Name = $"Series {Guid.NewGuid():N}" };
        var title = new TitleModel { Name = $"Title {Guid.NewGuid():N}", SeriesId = series.Id };
        var edition = new EditionModel { TitleId = title.Id, CoverPrice = 1000 };
        var receipt = new StockReceiptModel
        {
            Code = $"IT-{Guid.NewGuid():N}"[..20],
            SourceType = StockReceiptSourceType.SUPPLIER,
            CreatedBy = employee.Id
        };
        var receiptLine = new StockReceiptLineModel
        {
            ReceiptId = receipt.Id,
            EditionId = edition.Id,
            Availability = BookChannelAvailability.BOTH,
            ConditionGrade = ConditionGrade.A
        };
        var copy = new BookCopyModel
        {
            CopyBarcode = $"IT-{Guid.NewGuid():N}"[..30],
            EditionId = edition.Id,
            ReceiptLineId = receiptLine.Id,
            Availability = BookChannelAvailability.BOTH,
            Status = BookCopyStatus.AVAILABLE,
            ConditionGrade = ConditionGrade.A,
            SellingPrice = 1000,
            RentalRate = 100
        };

        if (addRole)
            db.Roles.Add(role);
        db.AddRange(employee, series, title, edition, receipt, receiptLine, copy);
        await db.SaveChangesAsync();
        return new SeededCopy(copy.Id, employee.Id);
    }

    private static async Task<SaleInvoiceModel> CreateSaleInvoiceAsync(SeededCopy seeded)
    {
        await using var db = CreateDbContext();
        var cashSession = new CashSessionModel
        {
            OpenedBy = seeded.EmployeeId,
            OpeningBalance = 0,
            Status = CashSessionStatus.CLOSED,
            ClosedBy = seeded.EmployeeId,
            ClosedAt = DateTime.UtcNow
        };
        var invoice = new SaleInvoiceModel { CashSessionId = cashSession.Id, CreatedBy = seeded.EmployeeId };
        db.AddRange(cashSession, invoice);
        await db.SaveChangesAsync();
        return invoice;
    }

    private static async Task AddPendingPaymentAsync(SeededCopy seeded, Guid invoiceId)
    {
        await using var db = CreateDbContext();
        db.Payments.Add(new PaymentModel
        {
            PaymentNo = $"IT-{Guid.NewGuid():N}"[..20],
            IdempotencyKey = Guid.NewGuid().ToString("N"),
            Direction = PaymentDirection.IN,
            PaymentType = PaymentType.SALE,
            Method = PaymentMethod.BANK_TRANSFER,
            Amount = 1000,
            Status = PaymentStatus.PENDING,
            SaleInvoiceId = invoiceId,
            CreatedBy = seeded.EmployeeId
        });
        await db.SaveChangesAsync();
    }

    private sealed record SeededCopy(Guid CopyId, Guid EmployeeId);
}

[CollectionDefinition("Book copy reservation tests", DisableParallelization = true)]
public sealed class BookCopyReservationTestCollection;
