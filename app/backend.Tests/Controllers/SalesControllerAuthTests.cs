using System.Security.Claims;
using backend.src.Configurations;
using backend.src.Controllers;
using backend.src.Data;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace backend.Tests.Controllers;

public sealed class SalesControllerAuthTests
{
    [Fact]
    public void Sales_controller_grants_admin_and_cashier_only_and_registers_all_actions_in_rbac_catalog()
    {
        var permissionAttr = Assert.Single(
            typeof(SalesController).GetCustomAttributes(inherit: true).OfType<PermissionAttribute>());
        Assert.Equal("ADMIN,CASHIER", permissionAttr.DefaultRoles);

        var expectedCodes = new[]
        {
            "Sales.GetSales",
            "Sales.CreateSale",
            "Sales.GetSaleById",
            "Sales.UpdateSaleCustomer",
            "Sales.AddSaleLine",
            "Sales.RemoveSaleLine",
            "Sales.CancelSale",
            "Sales.QuoteSale",
            "Sales.CompleteSale",
            "Sales.RequestReversal"
        };

        var salesItems = RolePermissionService.Defaults
            .Where(x => x.PermissionCode.StartsWith("Sales.", StringComparison.Ordinal))
            .ToArray();

        Assert.Equal(expectedCodes.Length, salesItems.Length);
        foreach (var code in expectedCodes)
        {
            var item = Assert.Single(salesItems, x => x.PermissionCode == code);
            Assert.True(item.AdminAllowed);
            Assert.True(item.CashierAllowed);
            Assert.False(item.WarehouseAllowed);
            Assert.False(item.AdminOnly);
        }
    }

    [Fact]
    public async Task Permission_handler_allows_cashier_and_admin_but_forbids_inventory_manager()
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
        var authorization = scope.ServiceProvider.GetRequiredService<IAuthorizationService>();
        var policyProvider = scope.ServiceProvider.GetRequiredService<IAuthorizationPolicyProvider>();

        var action = typeof(SalesController).GetMethod(nameof(SalesController.CreateSale))!;
        var policy = await AuthorizationPolicy.CombineAsync(
            policyProvider,
            typeof(SalesController).GetCustomAttributes(true).OfType<IAuthorizeData>()
                .Concat(action.GetCustomAttributes(true).OfType<IAuthorizeData>()));

        var http = new DefaultHttpContext();
        http.SetEndpoint(new Endpoint(
            _ => Task.CompletedTask,
            new EndpointMetadataCollection(new ControllerActionDescriptor
            {
                ControllerName = "Sales",
                ActionName = nameof(SalesController.CreateSale)
            }),
            "create sale"));

        async Task<bool> IsAuthorizedAsync(string role)
        {
            var user = new ClaimsPrincipal(new ClaimsIdentity([new Claim("role", role)], "test", "name", "role"));
            return (await authorization.AuthorizeAsync(user, http, policy!)).Succeeded;
        }

        Assert.True(await IsAuthorizedAsync("ADMIN"));
        Assert.True(await IsAuthorizedAsync("CASHIER"));
        Assert.False(await IsAuthorizedAsync("INVENTORY_MANAGER"));
    }
}
