using System.Security.Claims;
using backend.src.Configurations;
using backend.src.Controllers;
using backend.src.Data;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace backend.Tests.Services;

public sealed class DynamicPermissionTests
{
    [Fact]
    public async Task Granted_permission_codes_return_only_the_codes_for_the_requested_role()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var service = new SystemSettingsService(db, TimeProvider.System, new EphemeralDataProtectionProvider(), new(db));

        var codes = await service.GetGrantedPermissionCodesAsync("CASHIER");

        Assert.DoesNotContain("Settings.UpdateRbacMatrix", codes);
        Assert.Contains("BookTitles.GetTitles", codes);

        var matrix = await service.GetRbacMatrixAsync();
        var revoked = matrix.Items
            .Select(item => item.PermissionCode == "BookTitles.GetTitles"
                ? item with { CashierAllowed = false }
                : item)
            .ToArray();
        await service.UpdateRbacMatrixAsync(new(revoked, "revoke cashier title listing"), null);

        var updatedCodes = await service.GetGrantedPermissionCodesAsync("CASHIER");
        Assert.DoesNotContain("BookTitles.GetTitles", updatedCodes);
    }

    [Fact]
    public async Task Actual_controller_policy_honors_grant_and_revoke_for_existing_session()
    {
        var services = new ServiceCollection().AddLogging();
        services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(Guid.NewGuid().ToString()));
        services.AddDataProtection();
        services.AddSingleton(TimeProvider.System);
        services.AddScoped<RolePermissionService>();
        services.AddScoped<SystemSettingsService>();
        services.AddScoped<IAuthorizationHandler, PermissionAuthorizationHandler>();
        services.AddAuthorization(o => o.AddPolicy(PermissionAttribute.PolicyName,
            p => p.RequireAuthenticatedUser().AddRequirements(new PermissionRequirement())));
        await using var provider = services.BuildServiceProvider();
        using var scope = provider.CreateScope();
        var settings = scope.ServiceProvider.GetRequiredService<SystemSettingsService>();
        var authorization = scope.ServiceProvider.GetRequiredService<IAuthorizationService>();
        var policyProvider = scope.ServiceProvider.GetRequiredService<IAuthorizationPolicyProvider>();
        var action = typeof(BookTitlesController).GetMethod(nameof(BookTitlesController.CreateTitle))!;
        var policy = await AuthorizationPolicy.CombineAsync(policyProvider, action.GetCustomAttributes(true).OfType<IAuthorizeData>());
        var http = new DefaultHttpContext();
        http.SetEndpoint(new Endpoint(_ => Task.CompletedTask, new EndpointMetadataCollection(new ControllerActionDescriptor
            { ControllerName = "BookTitles", ActionName = "CreateTitle" }), "create title"));
        var user = new ClaimsPrincipal(new ClaimsIdentity([new Claim("role", "CASHIER")], "test", "name", "role"));
        async Task<bool> Allowed() => (await authorization.AuthorizeAsync(user, http, policy!)).Succeeded;
        Assert.False(await Allowed());
        var matrix = await settings.GetRbacMatrixAsync();
        var granted = matrix.Items.Select(x => x.PermissionCode == "BookTitles.CreateTitle" ? x with { CashierAllowed = true } : x).ToArray();
        await settings.UpdateRbacMatrixAsync(new(granted, "allow title creation"), null);
        Assert.True(await Allowed());
        await settings.UpdateRbacMatrixAsync(new(matrix.Items, "revoke title creation"), null);
        Assert.False(await Allowed());
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var events = await db.AuditLogs.Where(x => x.Action == "SETTINGS_RBAC_UPDATED").ToListAsync();
        Assert.Equal(2, events.Count);
        Assert.Contains("\"cashierAllowed\":true", events.Single(x => x.Reason == "allow title creation").AfterData);
        Assert.Contains("\"cashierAllowed\":false", events.Single(x => x.Reason == "revoke title creation").AfterData);
        Assert.False(await new RolePermissionService(scope.ServiceProvider.GetRequiredService<AppDbContext>()).IsAllowedAsync("BookTitles.CreateTitle", "MANAGER"));
    }

    [Fact]
    public async Task Protected_permissions_unknown_missing_and_duplicate_grants_are_rejected_without_changes()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var service = new SystemSettingsService(db, TimeProvider.System, new EphemeralDataProtectionProvider(), new(db));
        var items = (await service.GetRbacMatrixAsync()).Items;
        Assert.NotEmpty(items);
        Assert.Contains(items, x => x.PermissionCode == "Settings.UpdateRbacMatrix" && x.AdminOnly);
        var locked = items.First(x => x.AdminOnly);
        var invalid = new[] {
            items.Where(x => x != locked).ToArray(),
            items.Select(x => x == locked ? x with { CashierAllowed = true } : x).ToArray(),
            items.Select(x => x == locked ? x with { AdminAllowed = false } : x).ToArray(),
            items.Select(x => x == locked ? x with { PermissionCode = "unknown" } : x).ToArray(),
            items.Select(x => x == locked ? items.First(x => x != locked) : x).ToArray()
        };
        foreach (var grants in invalid)
            await Assert.ThrowsAsync<BadRequestException>(() => service.UpdateRbacMatrixAsync(new(grants, "invalid"), null));
        Assert.False(db.ChangeTracker.HasChanges());
        Assert.Empty(await db.AuditLogs.ToListAsync());
    }

    [Fact]
    public async Task Corrupted_persisted_permissions_never_fall_back_to_allowed_defaults()
    {
        foreach (var raw in new[] { "[]", "null", "{broken" })
        {
            await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
            db.SystemSettings.Add(new backend.src.Models.SystemSettingModel { Key = RolePermissionService.SettingKey, Description = raw });
            await db.SaveChangesAsync();
            await Assert.ThrowsAnyAsync<Exception>(() => new RolePermissionService(db).IsAllowedAsync("BookTitles.GetTitles", "CASHIER"));
        }
    }

    [Fact]
    public async Task Missing_stored_grants_fall_back_to_defaults_while_honoring_saved_revocations()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var oneRow = RolePermissionService.Defaults.First(x => x.AdminOnly);
        var revokedTitleRead = RolePermissionService.Defaults.Single(x => x.PermissionCode == "BookTitles.GetTitles") with { CashierAllowed = false };
        db.SystemSettings.Add(new backend.src.Models.SystemSettingModel {
            Key = RolePermissionService.SettingKey,
            Description = System.Text.Json.JsonSerializer.Serialize(new[] { oneRow, revokedTitleRead }, new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))
        });
        await db.SaveChangesAsync();
        var service = new RolePermissionService(db);
        // Saved revocation is preserved
        Assert.False(await service.IsAllowedAsync("BookTitles.GetTitles", "CASHIER"));
        Assert.True(await service.IsAllowedAsync("BookTitles.GetTitles", "ADMIN"));
        // Missing permissions fall back to Defaults instead of locking out roles (especially Admin)
        Assert.True(await service.IsAllowedAsync("Sales.CreateSale", "ADMIN"));
        Assert.True(await service.IsAllowedAsync("Sales.CreateSale", "CASHIER"));
        Assert.False(await service.IsAllowedAsync("Sales.CreateSale", "INVENTORY_MANAGER"));
        Assert.True(await service.IsAllowedAsync("BookTitles.CreateTitle", "ADMIN"));
        Assert.True(await service.IsAllowedAsync("BookTitles.CreateTitle", "INVENTORY_MANAGER"));
        Assert.False(await service.IsAllowedAsync("BookTitles.CreateTitle", "CASHIER"));
        Assert.True(await service.IsAllowedAsync("Settings.UpdateRbacMatrix", "ADMIN"));
        Assert.False(await service.IsAllowedAsync("Settings.UpdateRbacMatrix", "CASHIER"));
    }

    [Fact]
    public async Task Admin_cannot_revoke_own_permissions_and_is_always_allowed()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var service = new SystemSettingsService(db, TimeProvider.System, new EphemeralDataProtectionProvider(), new(db));
        var items = (await service.GetRbacMatrixAsync()).Items;
        var nonAdminOnly = items.First(x => !x.AdminOnly);
        var revokedAdmin = items.Select(x => x.PermissionCode == nonAdminOnly.PermissionCode
            ? x with { AdminAllowed = false }
            : x).ToArray();

        await Assert.ThrowsAsync<BadRequestException>(() => service.UpdateRbacMatrixAsync(new(revokedAdmin, "disable admin"), null));
        Assert.False(db.ChangeTracker.HasChanges());
        Assert.Empty(await db.AuditLogs.ToListAsync());

        // Even if legacy stored data had AdminAllowed = false, Admin remains allowed and read normalizes AdminAllowed = true
        db.SystemSettings.Add(new backend.src.Models.SystemSettingModel
        {
            Key = RolePermissionService.SettingKey,
            Description = System.Text.Json.JsonSerializer.Serialize(revokedAdmin, new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))
        });
        await db.SaveChangesAsync();

        var roleService = new RolePermissionService(db);
        Assert.True(await roleService.IsAllowedAsync(nonAdminOnly.PermissionCode, "ADMIN"));
        Assert.All(await roleService.GetItemsAsync(), item => Assert.True(item.AdminAllowed));
        Assert.Contains(nonAdminOnly.PermissionCode, await service.GetGrantedPermissionCodesAsync("ADMIN"));
    }

    [Fact]
    public void Every_editable_permission_in_rbac_catalog_is_enforced_by_permission_attribute()
    {
        var controllerTypes = typeof(RolePermissionService).Assembly
            .GetTypes()
            .Where(t => typeof(Microsoft.AspNetCore.Mvc.ControllerBase).IsAssignableFrom(t))
            .ToDictionary(t => t.Name.Replace("Controller", ""));

        foreach (var item in RolePermissionService.Defaults.Where(x => !x.AdminOnly))
        {
            var parts = item.PermissionCode.Split('.');
            Assert.Equal(2, parts.Length);
            Assert.True(controllerTypes.TryGetValue(parts[0], out var controller), $"Missing controller for {item.PermissionCode}");
            var method = controller!.GetMethod(parts[1]);
            Assert.NotNull(method);
            var hasPermission = controller.GetCustomAttributes(typeof(PermissionAttribute), inherit: true).Length > 0
                || method!.GetCustomAttributes(typeof(PermissionAttribute), inherit: true).Length > 0;
            Assert.True(hasPermission, $"Editable RBAC row '{item.PermissionCode}' must be guarded by [Permission] so matrix changes take effect (O4).");
        }
    }
}
