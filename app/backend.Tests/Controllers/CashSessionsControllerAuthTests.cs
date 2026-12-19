using System.Reflection;
using System.Security.Claims;
using backend.src.Configurations;
using backend.src.Controllers;
using backend.src.Data;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace backend.Tests.Controllers;

public sealed class CashSessionsControllerAuthTests
{
    private static readonly string[] Actions = ["GetCurrent", "Open", "List", "GetById", "GetEntries", "Close", "CreateAdjustment", "ListAdjustments", "DecideAdjustment", "DecideVariance"];
    private static bool IsDecision(string action) => action is "DecideAdjustment" or "DecideVariance";

    [Fact]
    public void Catalog_registers_exactly_ten_actions_with_correct_role_flags_and_admin_only_decisions()
    {
        Assert.Equal("ADMIN,CASHIER", typeof(CashSessionsController).GetCustomAttribute<PermissionAttribute>()?.DefaultRoles);
        var catalog = RolePermissionService.Defaults.Where(item => item.PermissionCode.StartsWith("CashSessions.", StringComparison.Ordinal)).ToArray();
        Assert.Equal(10, catalog.Length);
        foreach (var action in Actions)
        {
            var permission = Assert.Single(catalog, item => item.PermissionCode == $"CashSessions.{action}");
            Assert.True(permission.AdminAllowed);
            Assert.Equal(!IsDecision(action), permission.CashierAllowed);
            Assert.False(permission.WarehouseAllowed);
            Assert.Equal(IsDecision(action), permission.AdminOnly);
            if (IsDecision(action))
                Assert.Equal("ADMIN", typeof(CashSessionsController).GetMethod(action)?.GetCustomAttribute<AuthorizeAttribute>()?.Roles);
        }
    }

    [Theory]
    [InlineData("DecideAdjustment", true)]
    [InlineData("DecideAdjustment", false)]
    [InlineData("DecideVariance", true)]
    [InlineData("DecideVariance", false)]
    public void Validate_forbids_granting_admin_only_actions_to_cashier_or_inventory(string action, bool cashier)
    {
        var permission = RolePermissionService.Defaults.Single(item => item.PermissionCode == $"CashSessions.{action}");
        var changed = permission with { CashierAllowed = cashier, WarehouseAllowed = !cashier };
        Assert.Throws<BadRequestException>(() => RolePermissionService.Validate([changed], requireComplete: false));
    }

    [Theory]
    [InlineData("ADMIN")]
    [InlineData("CASHIER")]
    [InlineData("INVENTORY_MANAGER")]
    public async Task Authorization_service_and_permission_handler_enforce_every_action(string role)
    {
        var services = new ServiceCollection().AddLogging();
        services.AddDbContext<AppDbContext>(options => options.UseInMemoryDatabase(Guid.NewGuid().ToString()));
        services.AddDataProtection();
        services.AddSingleton(TimeProvider.System);
        services.AddScoped<RolePermissionService>();
        services.AddScoped<SystemSettingsService>();
        services.AddScoped<IAuthorizationHandler, PermissionAuthorizationHandler>();
        services.AddAuthorization(options => options.AddPolicy(PermissionAttribute.PolicyName,
            policy => policy.RequireAuthenticatedUser().AddRequirements(new PermissionRequirement())));
        await using var provider = services.BuildServiceProvider();
        using var scope = provider.CreateScope();
        var authorization = scope.ServiceProvider.GetRequiredService<IAuthorizationService>();
        var policies = scope.ServiceProvider.GetRequiredService<IAuthorizationPolicyProvider>();
        var user = new ClaimsPrincipal(new ClaimsIdentity([new Claim("role", role)], "test", "name", "role"));
        foreach (var actionName in Actions)
        {
            var action = typeof(CashSessionsController).GetMethod(actionName)!;
            var policy = await AuthorizationPolicy.CombineAsync(policies,
                typeof(CashSessionsController).GetCustomAttributes(true).OfType<IAuthorizeData>()
                    .Concat(action.GetCustomAttributes(true).OfType<IAuthorizeData>()));
            var http = new DefaultHttpContext();
            http.SetEndpoint(new Endpoint(_ => Task.CompletedTask,
                new EndpointMetadataCollection(new ControllerActionDescriptor { ControllerName = "CashSessions", ActionName = actionName }), actionName));
            var expected = role == "ADMIN" || role == "CASHIER" && !IsDecision(actionName);
            Assert.Equal(expected, (await authorization.AuthorizeAsync(user, http, policy!)).Succeeded);
        }
    }
}
