using System.Net;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.InventoryCountDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public sealed class InventoryCountServiceTests
{
    private static AppDbContext CreateDb() => new(
        new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"inv-count-tests-{Guid.NewGuid()}")
            .Options);

    [Fact]
    public async Task ScopedInventoryCount_LocksCopies_ScansBarcodes_AndCreatesAdjustmentsOnClose()
    {
        await using var db = CreateDb();
        var roleId = Guid.NewGuid();
        var employeeId = Guid.NewGuid();
        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();
        var receiptLineId = Guid.NewGuid();

        db.Roles.Add(new RoleModel { Id = roleId, RoleName = RoleName.INVENTORY_MANAGER, IsActive = true });
        db.Employees.Add(new EmployeeModel
        {
            Id = employeeId, Email = "wh@cloud.io", FullName = "Warehouse", Password = "hash",
            Phone = "0900000011", RoleId = roleId, Status = EmployeeStatus.ACTIVE
        });
        db.Titles.Add(new TitleModel { Id = titleId, Name = "Doraemon", IsActive = true });
        db.Editions.Add(new EditionModel { Id = editionId, TitleId = titleId, CoverPrice = 30000, IsActive = true });

        var copy1 = new BookCopyModel
        {
            Id = Guid.NewGuid(), CopyBarcode = "BC-KK-001", EditionId = editionId, ReceiptLineId = receiptLineId,
            Status = BookCopyStatus.AVAILABLE, ConditionGrade = ConditionGrade.A, ShelfCode = "A1", SellingPrice = 30000, RentalRate = 2000
        };
        var copy2 = new BookCopyModel
        {
            Id = Guid.NewGuid(), CopyBarcode = "BC-KK-002", EditionId = editionId, ReceiptLineId = receiptLineId,
            Status = BookCopyStatus.AVAILABLE, ConditionGrade = ConditionGrade.A, ShelfCode = "A1", SellingPrice = 30000, RentalRate = 2000
        };
        var copyOtherShelf = new BookCopyModel
        {
            Id = Guid.NewGuid(), CopyBarcode = "BC-KK-003", EditionId = editionId, ReceiptLineId = receiptLineId,
            Status = BookCopyStatus.AVAILABLE, ConditionGrade = ConditionGrade.A, ShelfCode = "B2", SellingPrice = 30000, RentalRate = 2000
        };
        db.BookCopies.AddRange(copy1, copy2, copyOtherShelf);
        await db.SaveChangesAsync();

        var service = new InventoryCountService(db, new AuditLogService(db));
        var ctx = new AuditLogContext(employeeId, IPAddress.Loopback);

        // Create scoped count for shelf A1 -> locks copy1 and copy2, leaves copyOtherShelf AVAILABLE
        var count = await service.CreateAsync(new CreateInventoryCountRequest(ShelfCode: "A1"), ctx);
        Assert.Equal(InventoryCountStatus.IN_PROGRESS, count.Status);
        Assert.Equal(2, count.ExpectedCount);
        Assert.Equal(BookCopyStatus.INVENTORY_LOCKED, (await db.BookCopies.FindAsync(copy1.Id))!.Status);
        Assert.Equal(BookCopyStatus.INVENTORY_LOCKED, (await db.BookCopies.FindAsync(copy2.Id))!.Status);
        Assert.Equal(BookCopyStatus.AVAILABLE, (await db.BookCopies.FindAsync(copyOtherShelf.Id))!.Status);

        // Second overlapping count on A1 is rejected with 409 Conflict
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.CreateAsync(new CreateInventoryCountRequest(ShelfCode: "A1"), ctx));

        // Scanning copy from another shelf is rejected
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.ScanCopyAsync(count.Id, new ScanInventoryCountLineRequest("BC-KK-003"), ctx));

        // Scan copy1 as matching (AVAILABLE); leave copy2 unscanned (MISSING)
        var afterScan = await service.ScanCopyAsync(count.Id, new ScanInventoryCountLineRequest("BC-KK-001"), ctx);
        Assert.Equal(1, afterScan.ScannedCount);

        // Close count -> copy1 unlocked back to AVAILABLE; copy2 stays locked and gets a PENDING_APPROVAL adjustment request
        var closed = await service.CloseAsync(count.Id, new CloseInventoryCountRequest(CreateAdjustmentRequestsForVariances: true), ctx);
        Assert.Equal(InventoryCountStatus.CLOSED, closed.Status);
        Assert.Equal(1, closed.VarianceCount);
        Assert.Equal(1, closed.CreatedAdjustmentRequestCount);
        Assert.Equal(BookCopyStatus.AVAILABLE, (await db.BookCopies.FindAsync(copy1.Id))!.Status);
        Assert.Equal(BookCopyStatus.INVENTORY_LOCKED, (await db.BookCopies.FindAsync(copy2.Id))!.Status);

        var adj = Assert.Single(await db.InventoryAdjustmentRequests.ToListAsync());
        Assert.Equal(InventoryAdjustmentStatus.PENDING_APPROVAL, adj.Status);
        Assert.Equal(BookCopyStatus.LOST, adj.RequestedStatus);
    }

    [Fact]
    public async Task CancelInventoryCount_ReleasesAllLockedCopiesBackToPreviousStatus()
    {
        await using var db = CreateDb();
        var roleId = Guid.NewGuid();
        var employeeId = Guid.NewGuid();
        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();

        db.Roles.Add(new RoleModel { Id = roleId, RoleName = RoleName.INVENTORY_MANAGER, IsActive = true });
        db.Employees.Add(new EmployeeModel
        {
            Id = employeeId, Email = "wh2@cloud.io", FullName = "Warehouse 2", Password = "hash",
            Phone = "0900000012", RoleId = roleId, Status = EmployeeStatus.ACTIVE
        });
        db.Titles.Add(new TitleModel { Id = titleId, Name = "Conan", IsActive = true });
        db.Editions.Add(new EditionModel { Id = editionId, TitleId = titleId, CoverPrice = 25000, IsActive = true });
        var copy = new BookCopyModel
        {
            Id = Guid.NewGuid(), CopyBarcode = "BC-KK-901", EditionId = editionId, ReceiptLineId = Guid.NewGuid(),
            Status = BookCopyStatus.DAMAGED, ConditionGrade = ConditionGrade.C, ShelfCode = "C3"
        };
        db.BookCopies.Add(copy);
        await db.SaveChangesAsync();

        var service = new InventoryCountService(db, new AuditLogService(db));
        var ctx = new AuditLogContext(employeeId, IPAddress.Loopback);

        var count = await service.CreateAsync(new CreateInventoryCountRequest(ShelfCode: "C3"), ctx);
        Assert.Equal(BookCopyStatus.INVENTORY_LOCKED, (await db.BookCopies.FindAsync(copy.Id))!.Status);

        var cancelled = await service.CancelAsync(count.Id, ctx);
        Assert.Equal(InventoryCountStatus.CANCELLED, cancelled.Status);
        Assert.Equal(BookCopyStatus.DAMAGED, (await db.BookCopies.FindAsync(copy.Id))!.Status);
    }
}
