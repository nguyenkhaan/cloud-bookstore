using backend.src.Data;
using backend.src.Exceptions;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public sealed class BookCopyReservationServiceTests
{
    [Fact]
    public async Task ClaimAsync_RejectsDuplicateCopyIdsBeforeDatabaseAccess()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .Options);
        var service = new BookCopyReservationService(db);
        var copyId = Guid.NewGuid();

        await Assert.ThrowsAsync<ConflictException>(() => service.ClaimAsync(
            PosReservationOwnerType.SALE,
            Guid.NewGuid(),
            [copyId, copyId],
            Guid.NewGuid(),
            DateTimeOffset.UtcNow.AddMinutes(5)));
    }
}
