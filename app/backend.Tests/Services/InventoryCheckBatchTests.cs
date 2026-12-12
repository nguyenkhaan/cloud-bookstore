using System.Text.Json;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.InventoryCheckDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public class InventoryCheckBatchTests
{
    private static AppDbContext Database() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    [Fact]
    public async Task Get_shows_scope_progress_and_linked_adjustment()
    {
        await using var db = Database();
        var batch = new InventoryCheckBatchModel { CreatedBy = Guid.NewGuid() };
        var first = new BookCopyModel { CopyBarcode = "BC000001", Status = BookCopyStatus.INVENTORY_LOCKED };
        var second = new BookCopyModel { CopyBarcode = "BC000002", Status = BookCopyStatus.INVENTORY_LOCKED };
        var scanned = new InventoryCheckModel { BatchId = batch.Id, CopyId = first.Id,
            CheckCode = "CK-TEST", ExpectedStatus = BookCopyStatus.AVAILABLE,
            ObservedStatus = BookCopyStatus.DAMAGED, IsFound = true, VarianceType = InventoryVarianceType.DAMAGED };
        var missing = new InventoryCheckModel { BatchId = batch.Id, CopyId = second.Id,
            CheckCode = "CK-TEST", ExpectedStatus = BookCopyStatus.AVAILABLE };
        var request = new InventoryAdjustmentRequestModel { InventoryCheckId = scanned.Id,
            RequestedBy = batch.CreatedBy, RequestedStatus = BookCopyStatus.DAMAGED, Reason = "Damaged" };
        db.AddRange(batch, first, second, scanned, missing, request);
        await db.SaveChangesAsync();

        var result = await new InventoryCheckBatchService(db, new AuditLogService(db)).GetAsync(batch.Id);

        Assert.Equal(2, result.Total);
        Assert.Equal(1, result.Scanned);
        Assert.Equal(request.Id, result.Copies.Single(c => c.CopyBarcode == "BC000001").AdjustmentRequestId);
        Assert.False(result.Copies.Single(c => c.CopyBarcode == "BC000002").IsFound);
    }

    [Fact]
    public async Task Create_rejects_duplicate_and_empty_barcodes_before_locking()
    {
        await using var db = Database();
        var service = new InventoryCheckBatchService(db, new AuditLogService(db));
        var actor = new AuditLogContext(Guid.NewGuid(), null);
        await Assert.ThrowsAsync<BadRequestException>(() => service.CreateAsync(
            new CreateInventoryCheckRequest(["bc000001", " BC000001 "]), actor));
        await Assert.ThrowsAsync<BadRequestException>(() => service.CreateAsync(
            new CreateInventoryCheckRequest([""]), actor));
        Assert.Empty(db.InventoryCheckBatches);
    }

    [Fact]
    public async Task Locked_copies_cannot_be_edited_and_new_rbac_permissions_survive_old_saved_matrix()
    {
        Assert.Throws<ConflictException>(() => BookCopyValidator.EnsureEditable(
            new BookCopyModel { Status = BookCopyStatus.INVENTORY_LOCKED }));
        Assert.Throws<BadRequestException>(() => InventoryAdjustmentValidator.EnsureTargetStatusAllowedForRequest(
            BookCopyStatus.AVAILABLE, BookCopyStatus.INVENTORY_LOCKED));
        await using var db = Database();
        var oldGrant = RolePermissionService.Defaults.First(x => x.AdminOnly);
        db.SystemSettings.Add(new SystemSettingModel { Key = RolePermissionService.SettingKey,
            Description = JsonSerializer.Serialize(new[] { oldGrant }) });
        await db.SaveChangesAsync();
        var permissions = new RolePermissionService(db);
        Assert.True(await permissions.IsAllowedAsync("InventoryChecks.Create", "INVENTORY_MANAGER"));
        Assert.False(await permissions.IsAllowedAsync("InventoryChecks.Create", "CASHIER"));
    }
}
