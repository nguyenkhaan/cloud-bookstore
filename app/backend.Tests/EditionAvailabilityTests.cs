using backend.src.Data;
using backend.src.Dto.EditionDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Xunit;

namespace backend.Tests;

/// <summary>Acceptance criteria of docs/specs/BOOK-004-BOOK-006-pos-stock-lookup.md.</summary>
public class EditionAvailabilityTests
{
    private static AppDbContext CreateDbContext() => new(
        new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"edition-availability-tests-{Guid.NewGuid()}")
            .Options);

    private sealed record Seed(Guid EditionId, Guid OtherEditionId, Dictionary<string, Guid> Copies);

    private static async Task<Seed> SeedAsync(AppDbContext db)
    {
        var titleId = Guid.NewGuid();
        var otherTitleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();
        var otherEditionId = Guid.NewGuid();
        var receiptLineId = Guid.NewGuid();

        db.Titles.AddRange(
            new TitleModel { Id = titleId, Name = "Thám tử lừng danh Conan", VolumeLabel = "Tập 10", Author = "Gosho Aoyama", IsActive = true },
            new TitleModel { Id = otherTitleId, Name = "Doraemon", VolumeLabel = "Tập 1", IsActive = true });
        db.Editions.AddRange(
            new EditionModel { Id = editionId, TitleId = titleId, Isbn = "978-604-2-12345-6", CoverPrice = 25000, IsActive = true },
            new EditionModel { Id = otherEditionId, TitleId = otherTitleId, Isbn = "9786042000001", CoverPrice = 20000, IsActive = true },
            new EditionModel { Id = Guid.NewGuid(), TitleId = titleId, Isbn = "9786042999999", EditionStatement = "Bản cũ", CoverPrice = 20000, IsActive = false });

        var copies = new Dictionary<string, Guid>();
        void AddCopy(string barcode, Guid edition, BookCopyStatus status, BookChannelAvailability availability,
            long? sellingPrice = 30000, long? rentalRate = 3000, string? shelf = "A1")
        {
            var id = Guid.NewGuid();
            copies[barcode] = id;
            db.BookCopies.Add(new BookCopyModel
            {
                Id = id, CopyBarcode = barcode, EditionId = edition, ReceiptLineId = receiptLineId,
                Status = status, Availability = availability, ConditionGrade = ConditionGrade.A,
                SellingPrice = sellingPrice, RentalRate = rentalRate, ShelfCode = shelf
            });
        }

        AddCopy("BC-BOTH", editionId, BookCopyStatus.AVAILABLE, BookChannelAvailability.BOTH, shelf: "B2");
        AddCopy("BC-SALE", editionId, BookCopyStatus.AVAILABLE, BookChannelAvailability.SALE_ONLY, shelf: "A1");
        AddCopy("BC-RENT", editionId, BookCopyStatus.AVAILABLE, BookChannelAvailability.RENTAL_ONLY, shelf: "A1");
        AddCopy("BC-RENTED", editionId, BookCopyStatus.RENTED, BookChannelAvailability.BOTH);
        AddCopy("BC-SOLD", editionId, BookCopyStatus.SOLD, BookChannelAvailability.BOTH);
        AddCopy("BC-LOCKED", editionId, BookCopyStatus.INVENTORY_LOCKED, BookChannelAvailability.BOTH);
        AddCopy("BC-DAMAGED", editionId, BookCopyStatus.DAMAGED, BookChannelAvailability.BOTH);
        AddCopy("BC-NOPRICE", editionId, BookCopyStatus.AVAILABLE, BookChannelAvailability.BOTH, sellingPrice: null);
        AddCopy("BC-NORATE", editionId, BookCopyStatus.AVAILABLE, BookChannelAvailability.BOTH, rentalRate: null, shelf: "C3");
        AddCopy("BC-IN-SALE-DRAFT", editionId, BookCopyStatus.AVAILABLE, BookChannelAvailability.BOTH);
        AddCopy("BC-IN-RENT-DRAFT", editionId, BookCopyStatus.AVAILABLE, BookChannelAvailability.BOTH);
        AddCopy("BC-REVERSED-LINE", editionId, BookCopyStatus.AVAILABLE, BookChannelAvailability.SALE_ONLY, shelf: "D4");

        db.SaleInvoiceLines.AddRange(
            new SaleInvoiceLineModel { Id = Guid.NewGuid(), InvoiceId = Guid.NewGuid(), CopyId = copies["BC-IN-SALE-DRAFT"], Status = SaleInvoiceLineStatus.ACTIVE },
            new SaleInvoiceLineModel { Id = Guid.NewGuid(), InvoiceId = Guid.NewGuid(), CopyId = copies["BC-REVERSED-LINE"], Status = SaleInvoiceLineStatus.REVERSED });
        db.RentalLines.Add(new RentalLineModel
        {
            Id = Guid.NewGuid(), SlipId = Guid.NewGuid(), CopyId = copies["BC-IN-RENT-DRAFT"], Status = RentalLineStatus.PENDING_DEPOSIT
        });

        await db.SaveChangesAsync();
        return new Seed(editionId, otherEditionId, copies);
    }

    [Fact]
    public async Task Copy_search_by_title_lists_only_transactable_copies_for_the_channel_with_edition_counts()
    {
        await using var db = CreateDbContext();
        var seed = await SeedAsync(db);

        var sale = await EditionAvailabilityHelper.SearchCopiesAsync(db, new AvailableCopySearchQuery("conan", "SALE"));
        // Sale: BOTH, SALE, NORATE, REVERSED-LINE; never RENT/RENTED/SOLD/LOCKED/DAMAGED/NOPRICE/held drafts.
        Assert.Equal(["BC-BOTH", "BC-NORATE", "BC-REVERSED-LINE", "BC-SALE"], sale.Select(c => c.CopyBarcode));
        Assert.All(sale, c =>
        {
            Assert.True(c.CanSell);
            Assert.Equal(seed.EditionId, c.EditionId);
            Assert.Equal(4, c.EditionAvailableForSale);
            Assert.Equal(2, c.EditionAvailableForRental);
        });

        var rental = await EditionAvailabilityHelper.SearchCopiesAsync(db, new AvailableCopySearchQuery("conan", "rental"));
        Assert.Equal(["BC-BOTH", "BC-RENT"], rental.Select(c => c.CopyBarcode));
        Assert.DoesNotContain(rental, c => c.Availability == BookChannelAvailability.SALE_ONLY);
    }

    [Fact]
    public async Task Copy_search_puts_barcode_prefix_matches_first_and_respects_limit()
    {
        await using var db = CreateDbContext();
        await SeedAsync(db);

        var byBarcode = await EditionAvailabilityHelper.SearchCopiesAsync(db, new AvailableCopySearchQuery("bc-re", "SALE"));
        Assert.Equal(["BC-REVERSED-LINE"], byBarcode.Select(c => c.CopyBarcode));

        var limited = await EditionAvailabilityHelper.SearchCopiesAsync(db, new AvailableCopySearchQuery("BC-", "SALE", Limit: 2));
        Assert.Equal(2, limited.Count);
    }

    [Theory]
    [InlineData("9786042123456")]
    [InlineData("978-604-2-12345-6")]
    [InlineData("GOSHO")]
    [InlineData("tập 10")]
    public async Task Copy_search_matches_isbn_without_separators_author_and_volume(string search)
    {
        await using var db = CreateDbContext();
        var seed = await SeedAsync(db);

        var result = await EditionAvailabilityHelper.SearchCopiesAsync(db, new AvailableCopySearchQuery(search));

        Assert.NotEmpty(result);
        Assert.All(result, c => Assert.Equal(seed.EditionId, c.EditionId));
    }

    [Fact]
    public async Task Copy_search_ignores_terms_shorter_than_two_characters_and_rejects_unknown_channel()
    {
        await using var db = CreateDbContext();
        await SeedAsync(db);

        Assert.Empty(await EditionAvailabilityHelper.SearchCopiesAsync(db, new AvailableCopySearchQuery("B", "SALE")));
        await Assert.ThrowsAsync<BadRequestException>(() =>
            EditionAvailabilityHelper.SearchCopiesAsync(db, new AvailableCopySearchQuery("conan", "BUYBACK")));
    }

    [Fact]
    public async Task Detail_lists_copies_for_requested_channel_sorted_by_shelf_then_barcode()
    {
        await using var db = CreateDbContext();
        var seed = await SeedAsync(db);

        var sale = await EditionAvailabilityHelper.GetDetailAsync(db, seed.EditionId, "sale");
        Assert.Equal(["BC-SALE", "BC-BOTH", "BC-NORATE", "BC-REVERSED-LINE"], sale.Copies.Select(c => c.CopyBarcode));
        Assert.All(sale.Copies, c => Assert.True(c.CanSell));

        var rental = await EditionAvailabilityHelper.GetDetailAsync(db, seed.EditionId, "RENTAL");
        Assert.Equal(["BC-RENT", "BC-BOTH"], rental.Copies.Select(c => c.CopyBarcode));
        Assert.DoesNotContain(rental.Copies, c => c.Availability == BookChannelAvailability.SALE_ONLY);
        Assert.Equal(4, rental.AvailableForSale);
        Assert.Equal(2, rental.AvailableForRental);

        var all = await EditionAvailabilityHelper.GetDetailAsync(db, seed.EditionId, null);
        Assert.Equal(5, all.Copies.Count);
        Assert.DoesNotContain(all.Copies, c => c.CopyBarcode is "BC-IN-SALE-DRAFT" or "BC-IN-RENT-DRAFT" or "BC-NOPRICE");
    }

    [Fact]
    public async Task Detail_rejects_unknown_channel_and_missing_edition()
    {
        await using var db = CreateDbContext();
        var seed = await SeedAsync(db);

        await Assert.ThrowsAsync<BadRequestException>(() =>
            EditionAvailabilityHelper.GetDetailAsync(db, seed.EditionId, "BUYBACK"));
        await Assert.ThrowsAsync<NotFoundException>(() =>
            EditionAvailabilityHelper.GetDetailAsync(db, Guid.NewGuid(), null));
    }

    [Fact]
    public async Task Cashier_is_allowed_by_default_and_blocked_when_admin_revokes_the_grant()
    {
        await using var db = CreateDbContext();
        var permissions = new RolePermissionService(db);

        Assert.True(await permissions.IsAllowedAsync("Editions.SearchAvailableCopies", "CASHIER"));
        Assert.True(await permissions.IsAllowedAsync("Editions.GetEditionAvailability", "CASHIER"));
        Assert.False(await permissions.IsAllowedAsync("Editions.GetStockAlerts", "CASHIER"));

        var revoked = RolePermissionService.Defaults
            .Select(i => i.PermissionCode == "Editions.SearchAvailableCopies" ? i with { CashierAllowed = false } : i)
            .ToList();
        db.SystemSettings.Add(new SystemSettingModel
        {
            Key = RolePermissionService.SettingKey,
            Description = System.Text.Json.JsonSerializer.Serialize(revoked, new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))
        });
        await db.SaveChangesAsync();

        var reloaded = new RolePermissionService(db);
        Assert.False(await reloaded.IsAllowedAsync("Editions.SearchAvailableCopies", "CASHIER"));
        Assert.True(await reloaded.IsAllowedAsync("Editions.GetEditionAvailability", "CASHIER"));
    }

    private sealed class InventoryPostgresFact : FactAttribute
    {
        public InventoryPostgresFact()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("CLOUDBOOK_INVENTORY_TEST_POSTGRES")))
                Skip = "Set CLOUDBOOK_INVENTORY_TEST_POSTGRES for disposable PostgreSQL inventory tests.";
        }
    }

    /// <summary>Same acceptance data on PostgreSQL to prove the correlated counts and ISBN normalisation translate.</summary>
    [InventoryPostgresFact]
    public async Task Search_and_detail_translate_and_count_correctly_on_postgres()
    {
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("CLOUDBOOK_INVENTORY_TEST_POSTGRES"))
        {
            Database = $"availability_tests_{Guid.NewGuid():N}",
            Pooling = false
        }.ConnectionString;
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(connection).Options);
        await db.Database.EnsureCreatedAsync();
        try
        {
            // Lines reference invoices/slips/receipt lines that are irrelevant here; skip FK triggers for this session only.
            await db.Database.OpenConnectionAsync();
            await db.Database.ExecuteSqlRawAsync("SET session_replication_role = replica");
            var seed = await SeedAsync(db);

            var byIsbn = await EditionAvailabilityHelper.SearchCopiesAsync(db, new AvailableCopySearchQuery("9786042123456", "SALE"));
            Assert.Equal(["BC-BOTH", "BC-NORATE", "BC-REVERSED-LINE", "BC-SALE"], byIsbn.Select(c => c.CopyBarcode));
            Assert.All(byIsbn, c => Assert.Equal((4, 2), (c.EditionAvailableForSale, c.EditionAvailableForRental)));

            var byBarcode = await EditionAvailabilityHelper.SearchCopiesAsync(db, new AvailableCopySearchQuery("bc-re", "RENTAL"));
            Assert.Equal(["BC-RENT"], byBarcode.Select(c => c.CopyBarcode));

            var rental = await EditionAvailabilityHelper.GetDetailAsync(db, seed.EditionId, "RENTAL");
            Assert.Equal(["BC-RENT", "BC-BOTH"], rental.Copies.Select(c => c.CopyBarcode));
        }
        finally
        {
            await db.Database.CloseConnectionAsync();
            await db.Database.EnsureDeletedAsync();
        }
    }

    [Fact]
    public void Responses_do_not_expose_supplier_threshold_or_cost_fields()
    {
        var forbidden = new[] { "Supplier", "MinStock", "Cost", "Threshold" };
        var names = typeof(AvailableCopySearchItemResponse).GetProperties()
            .Concat(typeof(EditionAvailabilityDetailResponse).GetProperties())
            .Concat(typeof(AvailableCopyResponse).GetProperties())
            .Select(p => p.Name);
        Assert.DoesNotContain(names, n => forbidden.Any(f => n.Contains(f, StringComparison.OrdinalIgnoreCase)));
    }
}
