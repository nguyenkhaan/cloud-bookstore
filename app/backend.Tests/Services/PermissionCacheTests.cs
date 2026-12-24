using backend.src.Data;
using backend.src.Models;
using backend.src.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Xunit;

namespace backend.Tests.Services;

/// <summary>Y7: the resolved RBAC matrix is cached per process and invalidated when Admin saves it (ADR-007).</summary>
public sealed class PermissionCacheTests
{
    private static AppDbContext CreateDb() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase($"permission-cache-{Guid.NewGuid()}").Options);

    [Fact]
    public async Task Cached_matrix_is_reused_until_invalidated()
    {
        await using var db = CreateDb();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var permissions = new RolePermissionService(db, cache);

        Assert.True(await permissions.IsAllowedAsync("BookTitles.GetTitles", "CASHIER"));

        // A write that bypasses the settings service is not seen while the cache is warm…
        db.SystemSettings.Add(new SystemSettingModel
        {
            Key = RolePermissionService.SettingKey,
            Unit = "json",
            Description = "[{\"permissionCode\":\"BookTitles.GetTitles\",\"permissionName\":\"x\",\"moduleCode\":\"BookTitles\",\"moduleTitle\":\"x\",\"cashierAllowed\":false,\"warehouseAllowed\":true,\"adminAllowed\":true,\"adminOnly\":false}]",
        });
        await db.SaveChangesAsync();
        Assert.True(await permissions.IsAllowedAsync("BookTitles.GetTitles", "CASHIER"));

        // …and is read on the next request once the cache is dropped.
        permissions.InvalidateCache();
        Assert.False(await permissions.IsAllowedAsync("BookTitles.GetTitles", "CASHIER"));
    }

    [Fact]
    public async Task Saving_the_matrix_takes_effect_on_the_next_request()
    {
        await using var db = CreateDb();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var permissions = new RolePermissionService(db, cache);
        var settings = new SystemSettingsService(db, TimeProvider.System, new EphemeralDataProtectionProvider(), permissions);

        Assert.True(await permissions.IsAllowedAsync("BookTitles.GetTitles", "CASHIER"));

        var matrix = await settings.GetRbacMatrixAsync();
        var revoked = matrix.Items
            .Select(item => item.PermissionCode == "BookTitles.GetTitles" ? item with { CashierAllowed = false } : item)
            .ToArray();
        await settings.UpdateRbacMatrixAsync(new(revoked, "revoke cashier title listing"), null);

        Assert.False(await permissions.IsAllowedAsync("BookTitles.GetTitles", "CASHIER"));
    }
}
