using backend.src.Data;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

/// <summary>B8: buyback ISBN lookup matches a full ISBN exactly and never picks another edition from a fragment.</summary>
public sealed class BuybackIsbnLookupTests
{
    private static async Task<(AppDbContext Db, Guid Conan, Guid Doraemon)> SeedAsync()
    {
        var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"buyback-lookup-{Guid.NewGuid()}").Options);
        var conanTitle = new TitleModel { Id = Guid.NewGuid(), Name = "Conan - Tập 01", IsActive = true };
        var doraemonTitle = new TitleModel { Id = Guid.NewGuid(), Name = "Doraemon - Tập 05", IsActive = true };
        var conan = new EditionModel { Id = Guid.NewGuid(), TitleId = conanTitle.Id, Isbn = "978-604-2-22721-6", CoverPrice = 25_000, IsActive = true };
        var doraemon = new EditionModel { Id = Guid.NewGuid(), TitleId = doraemonTitle.Id, Isbn = "9786042227223", CoverPrice = 20_000, IsActive = true };
        db.Titles.AddRange(conanTitle, doraemonTitle);
        db.Editions.AddRange(conan, doraemon);
        await db.SaveChangesAsync();
        return (db, conan.Id, doraemon.Id);
    }

    private static CustomerBuybackService Service(AppDbContext db) => new(db, new AuditLogService(db));

    [Fact]
    public async Task Full_isbn_matches_exactly_ignoring_hyphens()
    {
        var (db, conan, doraemon) = await SeedAsync();
        await using var _ = db;

        Assert.Equal(conan, (await Service(db).LookupByIsbnAsync("9786042227216")).EditionId);
        Assert.Equal(doraemon, (await Service(db).LookupByIsbnAsync("978-604-2-22722-3")).EditionId);
    }

    [Fact]
    public async Task Isbn_fragment_does_not_select_an_edition()
    {
        var (db, _, _) = await SeedAsync();
        await using var __ = db;

        await Assert.ThrowsAsync<NotFoundException>(() => Service(db).LookupByIsbnAsync("6042227"));
    }

    [Fact]
    public async Task Non_isbn_query_searches_title_names()
    {
        var (db, _, doraemon) = await SeedAsync();
        await using var _ = db;

        Assert.Equal(doraemon, (await Service(db).LookupByIsbnAsync("doraemon")).EditionId);
    }
}
