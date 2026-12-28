using System.Net;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.RentalDto;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Npgsql;
using Xunit;

namespace backend.Tests.Services;

/// <summary>
/// PDR-012 §2 on PostgreSQL: holding several copies when the rental draft is created must survive a competing
/// counter taking one copy between the eligibility check and the save (partial unique index on active lines).
/// </summary>
public sealed class RentalBatchHoldPostgresTests : IAsyncLifetime
{
    private string? connection;
    private readonly Guid actorId = Guid.NewGuid();
    private readonly Guid tierId = Guid.NewGuid();
    private readonly Guid customerId = Guid.NewGuid();
    private readonly Guid rivalCustomerId = Guid.NewGuid();
    private readonly Guid raceCopyId = Guid.NewGuid();

    private sealed class InventoryPostgresFact : FactAttribute
    {
        public InventoryPostgresFact()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("CLOUDBOOK_INVENTORY_TEST_POSTGRES")))
                Skip = "Set CLOUDBOOK_INVENTORY_TEST_POSTGRES for disposable PostgreSQL inventory tests.";
        }
    }

    /// <summary>Inserts a rival hold on the race copy right before the first save that adds a line for it.</summary>
    private sealed class RivalHoldInterceptor(Func<Task> insertRival, Guid raceCopyId) : SaveChangesInterceptor
    {
        private bool fired;

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            var addsRaceLine = eventData.Context!.ChangeTracker.Entries<RentalLineModel>()
                .Any(e => e.State == EntityState.Added && e.Entity.CopyId == raceCopyId);
            if (addsRaceLine && !fired)
            {
                fired = true;
                await insertRival();
            }
            return result;
        }
    }

    private AppDbContext Db(params IInterceptor[] interceptors) => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseNpgsql(connection ?? throw new InvalidOperationException("PostgreSQL test connection is required."))
        .AddInterceptors(interceptors).Options);

    private RentalService Service(AppDbContext db) => new(
        db,
        new AuditLogService(db),
        new SystemSettingsService(db, TimeProvider.System, new EphemeralDataProtectionProvider(), new RolePermissionService(db)),
        new MembershipService(db),
        TimeProvider.System);

    private AuditLogContext Actor => new(actorId, IPAddress.Loopback);

    public async Task InitializeAsync()
    {
        var source = Environment.GetEnvironmentVariable("CLOUDBOOK_INVENTORY_TEST_POSTGRES");
        if (string.IsNullOrWhiteSpace(source)) return;
        connection = new NpgsqlConnectionStringBuilder(source) { Database = $"rental_hold_tests_{Guid.NewGuid():N}", Pooling = false }.ConnectionString;

        await using var db = Db();
        await db.Database.EnsureCreatedAsync();
        await db.Database.OpenConnectionAsync();
        // Copies reference receipt lines that are irrelevant here; skip FK triggers for the seed session only.
        await db.Database.ExecuteSqlRawAsync("SET session_replication_role = replica");

        var role = new RoleModel { RoleName = RoleName.CASHIER, IsActive = true };
        db.AddRange(
            role,
            new EmployeeModel { Id = actorId, RoleId = role.Id, FullName = "Thu ngân", Email = "cashier@test.io", Phone = "0900000001", Status = EmployeeStatus.ACTIVE },
            new MembershipTierModel { Id = tierId, Name = MembershipTierName.REGULAR, RankOrder = 1, MaxBooks = 5, MaxRentalDays = 14 },
            new CustomerModel { Id = customerId, FullName = "Khách A", Phone = "0911000001", TierId = tierId, NationalId = "001", Address = "HCM" },
            new CustomerModel { Id = rivalCustomerId, FullName = "Khách B", Phone = "0911000002", TierId = tierId, NationalId = "002", Address = "HCM" });
        var title = new TitleModel { Name = "Doraemon", VolumeLabel = "Tập 1" };
        var edition = new EditionModel { TitleId = title.Id, CoverPrice = 25_000 };
        db.AddRange(title, edition);
        foreach (var (id, barcode) in new[] { (raceCopyId, "BC-RACE"), (Guid.NewGuid(), "BC-NEXT"), (Guid.NewGuid(), "BC-RIVAL-OWN") })
        {
            db.BookCopies.Add(new BookCopyModel
            {
                Id = id, CopyBarcode = barcode, EditionId = edition.Id, ReceiptLineId = Guid.NewGuid(),
                Status = BookCopyStatus.AVAILABLE, Availability = BookChannelAvailability.BOTH,
                ConditionGrade = ConditionGrade.A, SellingPrice = 50_000, RentalRate = 2_000
            });
        }
        await db.SaveChangesAsync();
    }

    public async Task DisposeAsync()
    {
        if (connection is null) return;
        await using var db = Db();
        await db.Database.EnsureDeletedAsync();
    }

    [InventoryPostgresFact]
    public async Task Rival_hold_between_check_and_save_is_reported_per_line_and_later_copies_are_still_held()
    {
        await using (var rivalDb = Db())
        {
            await Service(rivalDb).CreateDraftAsync(new CreateRentalRequest(rivalCustomerId, 3, ["BC-RIVAL-OWN"]), Actor);
        }

        async Task InsertRivalHold()
        {
            await using var rival = Db();
            var rivalSlip = await rival.RentalSlips.SingleAsync(s => s.CustomerId == rivalCustomerId);
            rival.RentalLines.Add(new RentalLineModel
            {
                SlipId = rivalSlip.Id, CopyId = raceCopyId, DailyRate = 2_000, BookPriceSnapshot = 50_000,
                DepositAmount = 50_000, InitialDays = 3, TotalDays = 3, DueAt = DateTime.UtcNow.AddDays(3),
                Status = RentalLineStatus.PENDING_DEPOSIT
            });
            await rival.SaveChangesAsync();
        }

        await using var db = Db(new RivalHoldInterceptor(InsertRivalHold, raceCopyId));
        var draft = await Service(db).CreateDraftAsync(
            new CreateRentalRequest(customerId, 3, ["BC-RACE", "BC-NEXT"]), Actor);

        Assert.Equal(["BC-NEXT"], draft.Lines.Select(l => l.CopyBarcode));
        var rejected = Assert.Single(draft.RejectedLines);
        Assert.Equal("BC-RACE", rejected.CopyBarcode);

        await using var verify = Db();
        Assert.Equal(1, await verify.RentalLines.CountAsync(l => l.CopyId == raceCopyId));
        var holder = await verify.RentalLines.Where(l => l.CopyId == raceCopyId)
            .Join(verify.RentalSlips, l => l.SlipId, s => s.Id, (_, s) => s.CustomerId).SingleAsync();
        Assert.Equal(rivalCustomerId, holder);
    }

    [InventoryPostgresFact]
    public async Task Removing_an_undelivered_line_with_a_stray_extension_succeeds_instead_of_a_500()
    {
        // Mirrors seed slip PT-000001: a PENDING_DEPOSIT line that already owns a rental_extensions row.
        Guid slipId, lineId;
        await using (var db = Db())
        {
            var draft = await Service(db).CreateDraftAsync(new CreateRentalRequest(customerId, 3, ["BC-NEXT"]), Actor);
            slipId = draft.Id;
            lineId = Assert.Single(draft.Lines).Id;
            db.RentalExtensions.Add(new RentalExtensionModel
            {
                RentalLineId = lineId, Seq = 1, DaysAdded = 3, PerformedBy = actorId,
                ExtendedAt = DateTime.UtcNow, OldDueAt = DateTime.UtcNow, NewDueAt = DateTime.UtcNow.AddDays(3)
            });
            await db.SaveChangesAsync();
        }

        await using (var db = Db())
        {
            var updated = await Service(db).RemoveLineAsync(slipId, lineId);
            Assert.Empty(updated.Lines);
        }

        await using var verify = Db();
        Assert.False(await verify.RentalLines.AnyAsync(l => l.Id == lineId));
        Assert.False(await verify.RentalExtensions.AnyAsync(e => e.RentalLineId == lineId));
    }
}
