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

public sealed class EditionsControllerIsbnLookupAuthTests
{
    [Fact]
    public void LookupEditionByIsbn_is_registered_for_all_three_roles_in_rbac_catalog()
    {
        var item = Assert.Single(
            RolePermissionService.Defaults,
            x => x.PermissionCode == "Editions.LookupEditionByIsbn");

        Assert.True(item.AdminAllowed);
        Assert.True(item.WarehouseAllowed);
        Assert.True(item.CashierAllowed);
        Assert.False(item.AdminOnly);
        Assert.Contains("tra cứu ISBN", item.PermissionName, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Permission_handler_allows_all_staff_roles_for_isbn_lookup()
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

        var action = typeof(EditionsController).GetMethod(nameof(EditionsController.LookupEditionByIsbn))!;
        var policy = await AuthorizationPolicy.CombineAsync(
            policyProvider,
            typeof(EditionsController).GetCustomAttributes(true).OfType<IAuthorizeData>()
                .Concat(action.GetCustomAttributes(true).OfType<IAuthorizeData>()));

        var http = new DefaultHttpContext();
        http.SetEndpoint(new Endpoint(
            _ => Task.CompletedTask,
            new EndpointMetadataCollection(new ControllerActionDescriptor
            {
                ControllerName = "Editions",
                ActionName = nameof(EditionsController.LookupEditionByIsbn)
            }),
            "isbn lookup"));

        async Task<bool> IsAuthorizedAsync(string role)
        {
            var user = new ClaimsPrincipal(new ClaimsIdentity([new Claim("role", role)], "test", "name", "role"));
            return (await authorization.AuthorizeAsync(user, http, policy!)).Succeeded;
        }

        Assert.True(await IsAuthorizedAsync("ADMIN"));
        Assert.True(await IsAuthorizedAsync("INVENTORY_MANAGER"));
        Assert.True(await IsAuthorizedAsync("CASHIER"));
        Assert.False(await IsAuthorizedAsync("UNKNOWN"));
    }
}
