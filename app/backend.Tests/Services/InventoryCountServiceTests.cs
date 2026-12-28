using System.Net;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.InventoryAdjustmentDto;
using backend.src.Dto.InventoryCountDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace backend.Tests.Services;

public sealed class InventoryCountServiceTests
{
    private static AppDbContext CreateDb() => new(
        new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"inv-count-tests-{Guid.NewGuid()}")
            .ConfigureWarnings(w => w.Ignore(InMemoryEventId.TransactionIgnoredWarning))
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

    [Fact]
    public async Task DuplicateScan_InvalidObservedStatus_AndDuplicateBarcodes_AreRejected()
    {
        await using var db = CreateDb();
        var roleId = Guid.NewGuid();
        var employeeId = Guid.NewGuid();
        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();

        db.Roles.Add(new RoleModel { Id = roleId, RoleName = RoleName.INVENTORY_MANAGER, IsActive = true });
        db.Employees.Add(new EmployeeModel
        {
            Id = employeeId, Email = "wh3@cloud.io", FullName = "Warehouse 3", Password = "hash",
            Phone = "0900000013", RoleId = roleId, Status = EmployeeStatus.ACTIVE
        });
        db.Titles.Add(new TitleModel { Id = titleId, Name = "One Piece", IsActive = true });
        db.Editions.Add(new EditionModel { Id = editionId, TitleId = titleId, CoverPrice = 25000, IsActive = true });
        db.BookCopies.Add(new BookCopyModel
        {
            Id = Guid.NewGuid(), CopyBarcode = "BC-KK-301", EditionId = editionId, ReceiptLineId = Guid.NewGuid(),
            Status = BookCopyStatus.AVAILABLE, ConditionGrade = ConditionGrade.A, ShelfCode = "D1"
        });
        await db.SaveChangesAsync();

        var service = new InventoryCountService(db, new AuditLogService(db));
        var ctx = new AuditLogContext(employeeId, IPAddress.Loopback);

        await Assert.ThrowsAsync<BadRequestException>(() => service.CreateAsync(
            new CreateInventoryCountRequest(CopyBarcodes: ["bc-kk-301", " BC-KK-301 "]), ctx));

        var count = await service.CreateAsync(new CreateInventoryCountRequest(CopyBarcodes: ["bc-kk-301"]), ctx);
        Assert.Equal(1, count.ExpectedCount);

        await Assert.ThrowsAsync<BadRequestException>(() => service.ScanCopyAsync(
            count.Id, new ScanInventoryCountLineRequest("BC-KK-301", ObservedStatus: BookCopyStatus.SOLD), ctx));

        await service.ScanCopyAsync(count.Id, new ScanInventoryCountLineRequest("BC-KK-301"), ctx);
        await Assert.ThrowsAsync<ConflictException>(() => service.ScanCopyAsync(
            count.Id, new ScanInventoryCountLineRequest("BC-KK-301"), ctx));
    }

    [Fact]
    public async Task CloseWithoutCreatingAdjustments_ReleasesLockedVarianceCopies()
    {
        await using var db = CreateDb();
        var roleId = Guid.NewGuid();
        var employeeId = Guid.NewGuid();
        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();

        db.Roles.Add(new RoleModel { Id = roleId, RoleName = RoleName.INVENTORY_MANAGER, IsActive = true });
        db.Employees.Add(new EmployeeModel
        {
            Id = employeeId, Email = "wh4@cloud.io", FullName = "Warehouse 4", Password = "hash",
            Phone = "0900000014", RoleId = roleId, Status = EmployeeStatus.ACTIVE
        });
        db.Titles.Add(new TitleModel { Id = titleId, Name = "Bleach", IsActive = true });
        db.Editions.Add(new EditionModel { Id = editionId, TitleId = titleId, CoverPrice = 25000, IsActive = true });
        var copy = new BookCopyModel
        {
            Id = Guid.NewGuid(), CopyBarcode = "BC-KK-401", EditionId = editionId, ReceiptLineId = Guid.NewGuid(),
            Status = BookCopyStatus.AVAILABLE, ConditionGrade = ConditionGrade.A, ShelfCode = "E1"
        };
        db.BookCopies.Add(copy);
        await db.SaveChangesAsync();

        var service = new InventoryCountService(db, new AuditLogService(db));
        var ctx = new AuditLogContext(employeeId, IPAddress.Loopback);

        var count = await service.CreateAsync(new CreateInventoryCountRequest(ShelfCode: "E1"), ctx);
        var closed = await service.CloseAsync(count.Id, new CloseInventoryCountRequest(CreateAdjustmentRequestsForVariances: false), ctx);

        Assert.Equal(InventoryCountStatus.CLOSED, closed.Status);
        Assert.Equal(1, closed.VarianceCount);
        Assert.Equal(0, closed.CreatedAdjustmentRequestCount);
        Assert.Equal(BookCopyStatus.AVAILABLE, (await db.BookCopies.FindAsync(copy.Id))!.Status);
    }

    [Fact]
    public async Task RejectOrCancelAdjustmentFromCount_UnlocksCopy_AndGuardsBlockManualEdits()
    {
        await using var db = CreateDb();
        var whRoleId = Guid.NewGuid();
        var adminRoleId = Guid.NewGuid();
        var whId = Guid.NewGuid();
        var adminId = Guid.NewGuid();
        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();

        db.Roles.AddRange(
            new RoleModel { Id = whRoleId, RoleName = RoleName.INVENTORY_MANAGER, IsActive = true },
            new RoleModel { Id = adminRoleId, RoleName = RoleName.ADMIN, IsActive = true });
        db.Employees.AddRange(
            new EmployeeModel { Id = whId, Email = "wh5@cloud.io", FullName = "Warehouse 5", Password = "hash", Phone = "0900000015", RoleId = whRoleId, Status = EmployeeStatus.ACTIVE },
            new EmployeeModel { Id = adminId, Email = "admin5@cloud.io", FullName = "Admin 5", Password = "hash", Phone = "0900000016", RoleId = adminRoleId, Status = EmployeeStatus.ACTIVE });
        db.Titles.Add(new TitleModel { Id = titleId, Name = "Naruto", IsActive = true });
        db.Editions.Add(new EditionModel { Id = editionId, TitleId = titleId, CoverPrice = 25000, IsActive = true });
        var copy1 = new BookCopyModel
        {
            Id = Guid.NewGuid(), CopyBarcode = "BC-KK-501", EditionId = editionId, ReceiptLineId = Guid.NewGuid(),
            Status = BookCopyStatus.AVAILABLE, ConditionGrade = ConditionGrade.A, ShelfCode = "F1", SellingPrice = 25000, RentalRate = 2000
        };
        var copy2 = new BookCopyModel
        {
            Id = Guid.NewGuid(), CopyBarcode = "BC-KK-502", EditionId = editionId, ReceiptLineId = Guid.NewGuid(),
            Status = BookCopyStatus.DAMAGED, ConditionGrade = ConditionGrade.C, ShelfCode = "F1", SellingPrice = 20000, RentalRate = 1500
        };
        db.BookCopies.AddRange(copy1, copy2);
        await db.SaveChangesAsync();

        var audit = new AuditLogService(db);
        var countService = new InventoryCountService(db, audit);
        var adjustmentService = new InventoryAdjustmentService(db, audit, NullLogger<InventoryAdjustmentService>.Instance, TimeProvider.System);
        var whCtx = new AuditLogContext(whId, IPAddress.Loopback);
        var adminCtx = new AuditLogContext(adminId, IPAddress.Loopback);

        var count = await countService.CreateAsync(new CreateInventoryCountRequest(ShelfCode: "F1"), whCtx);

        // Guards reject editing or manual adjustment on locked copy
        Assert.Throws<ConflictException>(() => BookCopyValidator.EnsureEditable(copy1));
        Assert.Throws<BadRequestException>(() => InventoryAdjustmentValidator.EnsureTargetStatusAllowedForRequest(
            BookCopyStatus.AVAILABLE, BookCopyStatus.INVENTORY_LOCKED));
        await Assert.ThrowsAsync<ConflictException>(() => adjustmentService.CreateAsync(
            new CreateInventoryAdjustmentRequestDto(CopyId: copy1.Id, RequestedStatus: BookCopyStatus.LOST, Reason: "Manual"), whCtx));

        // Close without scanning -> both copies stay locked with PENDING_APPROVAL adjustment requests
        await countService.CloseAsync(count.Id, new CloseInventoryCountRequest(CreateAdjustmentRequestsForVariances: true), whCtx);
        var requests = await db.InventoryAdjustmentRequests.ToListAsync();
        Assert.Equal(2, requests.Count);

        var req1 = requests.Single(r => db.InventoryChecks.Single(c => c.Id == r.InventoryCheckId).CopyId == copy1.Id);
        var req2 = requests.Single(r => db.InventoryChecks.Single(c => c.Id == r.InventoryCheckId).CopyId == copy2.Id);

        // Admin rejects req1 -> copy1 unlocked back to AVAILABLE
        await adjustmentService.UpdateStatusAsync(
            req1.Id,
            new UpdateInventoryAdjustmentStatusDto(InventoryAdjustmentStatus.REJECTED, "Đã tìm thấy trên kệ khác"),
            isAdmin: true,
            adminCtx);
        Assert.Equal(BookCopyStatus.AVAILABLE, (await db.BookCopies.FindAsync(copy1.Id))!.Status);

        // Warehouse cancels req2 -> copy2 unlocked back to DAMAGED
        await adjustmentService.CancelAsync(req2.Id, new CancelInventoryAdjustmentRequestDto("Hủy do nhầm"), isAdmin: false, whCtx);
        Assert.Equal(BookCopyStatus.DAMAGED, (await db.BookCopies.FindAsync(copy2.Id))!.Status);
    }

    [Fact]
    public async Task CloseWithoutAdjustments_ReleasesVarianceCopies_AndRejectingGeneratedAdjustmentUnlocksCopy()
    {
        await using var db = CreateDb();
        var whRoleId = Guid.NewGuid();
        var adminRoleId = Guid.NewGuid();
        var whEmployeeId = Guid.NewGuid();
        var adminId = Guid.NewGuid();
        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();

        db.Roles.AddRange(
            new RoleModel { Id = whRoleId, RoleName = RoleName.INVENTORY_MANAGER, IsActive = true },
            new RoleModel { Id = adminRoleId, RoleName = RoleName.ADMIN, IsActive = true });
        db.Employees.AddRange(
            new EmployeeModel
            {
                Id = whEmployeeId, Email = "wh3@cloud.io", FullName = "Warehouse 3", Password = "hash",
                Phone = "0900000013", RoleId = whRoleId, Status = EmployeeStatus.ACTIVE
            },
            new EmployeeModel
            {
                Id = adminId, Email = "admin3@cloud.io", FullName = "Admin 3", Password = "hash",
                Phone = "0900000014", RoleId = adminRoleId, Status = EmployeeStatus.ACTIVE
            });
        db.Titles.Add(new TitleModel { Id = titleId, Name = "One Piece", IsActive = true });
        db.Editions.Add(new EditionModel { Id = editionId, TitleId = titleId, CoverPrice = 30000, IsActive = true });
        var copy = new BookCopyModel
        {
            Id = Guid.NewGuid(), CopyBarcode = "BC-KK-701", EditionId = editionId, ReceiptLineId = Guid.NewGuid(),
            Status = BookCopyStatus.AVAILABLE, ConditionGrade = ConditionGrade.A, ShelfCode = "D1", SellingPrice = 30000, RentalRate = 2000
        };
        db.BookCopies.Add(copy);
        await db.SaveChangesAsync();

        var auditService = new AuditLogService(db);
        var countService = new InventoryCountService(db, auditService);
        var whCtx = new AuditLogContext(whEmployeeId, IPAddress.Loopback);
        var adminCtx = new AuditLogContext(adminId, IPAddress.Loopback);

        // 1. Scan rejects invalid non-observable status (SOLD)
        var count1 = await countService.CreateAsync(new CreateInventoryCountRequest(ShelfCode: "D1"), whCtx);
        await Assert.ThrowsAsync<BadRequestException>(() =>
            countService.ScanCopyAsync(count1.Id, new ScanInventoryCountLineRequest("BC-KK-701", ObservedStatus: BookCopyStatus.SOLD), whCtx));

        // 2. Closing with CreateAdjustmentRequestsForVariances = false must unlock variance copy back to AVAILABLE
        await countService.CloseAsync(count1.Id, new CloseInventoryCountRequest(CreateAdjustmentRequestsForVariances: false), whCtx);
        Assert.Equal(BookCopyStatus.AVAILABLE, (await db.BookCopies.AsNoTracking().SingleAsync(c => c.Id == copy.Id)).Status);

        // 3. Closing with CreateAdjustmentRequestsForVariances = true keeps copy locked until rejected, then unlocks it
        var count2 = await countService.CreateAsync(new CreateInventoryCountRequest(ShelfCode: "D1"), whCtx);
        await countService.CloseAsync(count2.Id, new CloseInventoryCountRequest(CreateAdjustmentRequestsForVariances: true), whCtx);
        Assert.Equal(BookCopyStatus.INVENTORY_LOCKED, (await db.BookCopies.AsNoTracking().SingleAsync(c => c.Id == copy.Id)).Status);

        var adj = await db.InventoryAdjustmentRequests.SingleAsync();
        var adjService = new InventoryAdjustmentService(
            db,
            auditService,
            Microsoft.Extensions.Logging.Abstractions.NullLogger<InventoryAdjustmentService>.Instance,
            TimeProvider.System);

        await adjService.UpdateStatusAsync(
            adj.Id,
            new backend.src.Dto.InventoryAdjustmentDto.UpdateInventoryAdjustmentStatusDto(
                InventoryAdjustmentStatus.REJECTED,
                "Đã tìm thấy lại sách trên kệ"),
            isAdmin: true,
            adminCtx);

        Assert.Equal(BookCopyStatus.AVAILABLE, (await db.BookCopies.AsNoTracking().SingleAsync(c => c.Id == copy.Id)).Status);
    }
}
