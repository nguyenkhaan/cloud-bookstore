using backend.src.Data;
using backend.src.Dto.EditionDto;
using backend.src.Dto.UploadDto;
using backend.src.Infrastructure;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace backend.Tests.Services;

public sealed class EditionSearchPaginationTests
{
    private sealed class NoopCloudinaryService : ICloudinaryService
    {
        public CloudinaryUploadPolicy GetPolicy(UploadOwnerType ownerType)
            => throw new NotImplementedException();

        public CloudinaryUploadSignature CreateUploadSignature(UploadOwnerType ownerType, Guid intentId)
            => throw new NotImplementedException();

        public bool VerifyUploadResponse(string publicImageId, long version, string responseSignature) => true;

        public string BuildImageUrl(string publicImageId, UploadOwnerType ownerType)
            => $"https://res.cloudinary.com/demo/image/upload/{publicImageId}";

        public Task DestroyAsync(string publicImageId, UploadOwnerType ownerType, CancellationToken cancellationToken = default)
            => Task.CompletedTask;
    }

    private static EditionService CreateService(AppDbContext db)
    {
        var cloudinary = new NoopCloudinaryService();
        var audit = new AuditLogService(db);
        var uploadIntent = new UploadIntentService(db, cloudinary, audit);
        return new EditionService(db, uploadIntent, cloudinary, audit, NullLogger<EditionService>.Instance);
    }

    [Fact]
    public async Task GetEditionsAsync_FiltersBySearchAcrossTitleIsbnAndPublisher_AndPaginates()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"edition-search-tests-{Guid.NewGuid()}")
            .Options);

        var title1 = new TitleModel { Id = Guid.NewGuid(), Name = "Thám tử lừng danh Conan", VolumeLabel = "Tập 100", Author = "Gosho Aoyama", IsActive = true };
        var title2 = new TitleModel { Id = Guid.NewGuid(), Name = "Doraemon", VolumeLabel = "Tập 01", Author = "Fujiko F. Fujio", IsActive = true };
        var title3 = new TitleModel { Id = Guid.NewGuid(), Name = "One Piece", VolumeLabel = "Tập 99", Author = "Eiichiro Oda", IsActive = true };
        db.Titles.AddRange(title1, title2, title3);

        db.Editions.AddRange(
            new EditionModel { Id = Guid.NewGuid(), TitleId = title1.Id, Isbn = "978-604-2-22721-1", Publisher = "NXB Kim Đồng", PublishYear = 2024, CoverPrice = 25000, IsActive = true },
            new EditionModel { Id = Guid.NewGuid(), TitleId = title2.Id, Isbn = "978-604-2-11111-1", Publisher = "NXB Kim Đồng", PublishYear = 2023, CoverPrice = 22000, IsActive = true },
            new EditionModel { Id = Guid.NewGuid(), TitleId = title3.Id, Isbn = "978-604-2-99999-9", Publisher = "NXB Trẻ", PublishYear = 2022, CoverPrice = 30000, IsActive = true });
        await db.SaveChangesAsync();

        var service = CreateService(db);

        // Search by title name
        var byTitle = await service.GetEditionsAsync(new EditionQuery(Search: "Conan", IsActive: true));
        Assert.Equal(1, byTitle.TotalCount);
        Assert.Equal("Thám tử lừng danh Conan", Assert.Single(byTitle.Items).TitleName);

        // Search by normalized ISBN (without dashes)
        var byIsbn = await service.GetEditionsAsync(new EditionQuery(Search: "9786042999999", IsActive: true));
        Assert.Equal(1, byIsbn.TotalCount);
        Assert.Equal("One Piece", Assert.Single(byIsbn.Items).TitleName);

        // Search by publisher + server pagination
        var page1 = await service.GetEditionsAsync(new EditionQuery(Search: "Kim Đồng", IsActive: true, Page: 1, PageSize: 1));
        var page2 = await service.GetEditionsAsync(new EditionQuery(Search: "Kim Đồng", IsActive: true, Page: 2, PageSize: 1));
        Assert.Equal(2, page1.TotalCount);
        Assert.Equal(2, page1.TotalPages);
        Assert.Single(page1.Items);
        Assert.Single(page2.Items);
        Assert.NotEqual(page1.Items[0].Id, page2.Items[0].Id);
    }
}
