using backend.src.Data;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public sealed class PosLookupServiceTests
{
    [Fact]
    public async Task SalePickerReturnsOnlyAvailableSaleCopiesAndKeepsSameIsbnEditionsDistinct()
    {
        await using var db = CreateDb();
        var series = new BookSeriesModel { Name = "Series" };
        var title = new TitleModel { Name = "Title", SeriesId = series.Id };
        var firstEdition = new EditionModel { TitleId = title.Id, Isbn = "same-isbn", CoverPrice = 100 };
        var secondEdition = new EditionModel { TitleId = title.Id, Isbn = "same-isbn", CoverPrice = 100 };
        var eligible = Copy(firstEdition.Id, "COPY-1", BookChannelAvailability.BOTH);
        var rentalOnly = Copy(firstEdition.Id, "COPY-2", BookChannelAvailability.RENTAL_ONLY);
        var sold = Copy(secondEdition.Id, "COPY-3", BookChannelAvailability.SALE_ONLY, BookCopyStatus.SOLD);
        db.AddRange(series, title, firstEdition, secondEdition, eligible, rentalOnly, sold);
        await db.SaveChangesAsync();

        var result = await new PosLookupService(db).GetSeriesPickerAsync(series.Id, "sale");

        var editions = Assert.Single(result.Titles).Editions;
        Assert.Equal(2, editions.Count);
        Assert.NotEqual(editions[0].EditionId, editions[1].EditionId);
        Assert.Contains(editions.SelectMany(item => item.AvailableCopies), item => item.CopyBarcode == "COPY-1");
        Assert.DoesNotContain(editions.SelectMany(item => item.AvailableCopies), item => item.CopyBarcode != "COPY-1");
        Assert.Empty(editions.Single(item => item.EditionId == secondEdition.Id).AvailableCopies);
    }

    [Fact]
    public async Task BuybackPickerKeepsEditionSelectionWhenCopyHasNoBarcode()
    {
        await using var db = CreateDb();
        var series = new BookSeriesModel { Name = "Series" };
        var title = new TitleModel { Name = "Title", SeriesId = series.Id };
        var edition = new EditionModel { TitleId = title.Id, CoverPrice = 100 };
        db.AddRange(series, title, edition);
        await db.SaveChangesAsync();

        var result = await new PosLookupService(db).GetSeriesPickerAsync(series.Id, "buyback");

        var selectedEdition = Assert.Single(Assert.Single(result.Titles).Editions);
        Assert.Equal(edition.Id, selectedEdition.EditionId);
        Assert.Empty(selectedEdition.AvailableCopies);
    }

    private static AppDbContext CreateDb() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString())
        .Options);

    private static BookCopyModel Copy(Guid editionId, string barcode, BookChannelAvailability channel, BookCopyStatus status = BookCopyStatus.AVAILABLE) => new()
    {
        EditionId = editionId,
        CopyBarcode = barcode,
        Availability = channel,
        Status = status,
        SellingPrice = 100,
        CostPrice = 5
    };
}
