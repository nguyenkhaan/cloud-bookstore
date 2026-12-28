using System.Security.Claims;
using backend.src.Configurations;
using backend.src.Controllers;
using backend.src.Data;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace backend.Tests.Controllers;

public sealed class PaymentsControllerAuthTests
{
    [Theory]
    [InlineData(nameof(PaymentsController.CreatePayment), false)]
    [InlineData(nameof(PaymentsController.GetPayment), false)]
    [InlineData(nameof(PaymentsController.CreatePayOsLink), false)]
    [InlineData(nameof(PaymentsController.GetReconciliations), true)]
    [InlineData(nameof(PaymentsController.ResolveReconciliation), true)]
    public void Payment_permissions_are_catalogued_with_correct_default_roles(string action, bool adminOnly)
    {
        var permission = Assert.Single(RolePermissionService.Defaults, item => item.PermissionCode == $"Payments.{action}");
        Assert.True(permission.AdminAllowed);
        Assert.Equal(!adminOnly, permission.CashierAllowed);
        Assert.False(permission.WarehouseAllowed);
        Assert.Equal(adminOnly, permission.AdminOnly);
    }

    [Theory]
    [InlineData("ADMIN", nameof(PaymentsController.CreatePayment), true)]
    [InlineData("CASHIER", nameof(PaymentsController.CreatePayment), true)]
    [InlineData("INVENTORY_MANAGER", nameof(PaymentsController.CreatePayment), false)]
    [InlineData("ADMIN", nameof(PaymentsController.GetPayment), true)]
    [InlineData("CASHIER", nameof(PaymentsController.GetPayment), true)]
    [InlineData("INVENTORY_MANAGER", nameof(PaymentsController.GetPayment), false)]
    [InlineData("ADMIN", nameof(PaymentsController.CreatePayOsLink), true)]
    [InlineData("CASHIER", nameof(PaymentsController.CreatePayOsLink), true)]
    [InlineData("INVENTORY_MANAGER", nameof(PaymentsController.CreatePayOsLink), false)]
    [InlineData("ADMIN", nameof(PaymentsController.GetReconciliations), true)]
    [InlineData("CASHIER", nameof(PaymentsController.GetReconciliations), false)]
    [InlineData("INVENTORY_MANAGER", nameof(PaymentsController.GetReconciliations), false)]
    [InlineData("ADMIN", nameof(PaymentsController.ResolveReconciliation), true)]
    [InlineData("CASHIER", nameof(PaymentsController.ResolveReconciliation), false)]
    [InlineData("INVENTORY_MANAGER", nameof(PaymentsController.ResolveReconciliation), false)]
    public async Task Actual_authorization_policy_enforces_pos_and_admin_permissions(string role, string action, bool allowed)
    {
        var services = new ServiceCollection().AddLogging();
        services.AddDbContext<AppDbContext>(options => options.UseInMemoryDatabase(Guid.NewGuid().ToString()));
        services.AddScoped<RolePermissionService>();
        services.AddScoped<IAuthorizationHandler, PermissionAuthorizationHandler>();
        services.AddAuthorization(options => options.AddPolicy(PermissionAttribute.PolicyName,
            policy => policy.RequireAuthenticatedUser().AddRequirements(new PermissionRequirement())));
        await using var provider = services.BuildServiceProvider();
        using var scope = provider.CreateScope();
        var authorization = scope.ServiceProvider.GetRequiredService<IAuthorizationService>();
        var policyProvider = scope.ServiceProvider.GetRequiredService<IAuthorizationPolicyProvider>();
        var method = typeof(PaymentsController).GetMethod(action)!;
        var policy = await AuthorizationPolicy.CombineAsync(policyProvider, method.GetCustomAttributes(true).OfType<IAuthorizeData>());
        var http = new DefaultHttpContext();
        http.SetEndpoint(new Endpoint(_ => Task.CompletedTask, new EndpointMetadataCollection(new ControllerActionDescriptor { ControllerName = "Payments", ActionName = action }), action));
        var user = new ClaimsPrincipal(new ClaimsIdentity([new Claim("role", role)], "test", "name", "role"));
        Assert.Equal(allowed, (await authorization.AuthorizeAsync(user, http, policy!)).Succeeded);
    }

    [Fact]
    public async Task Anonymous_webhook_bypasses_csrf_even_with_authenticated_cookie_identity()
    {
        var anonymous = Assert.Single(typeof(PaymentWebhooksController).GetCustomAttributes(true).OfType<AllowAnonymousAttribute>());
        var http = new DefaultHttpContext();
        http.Request.Method = "POST";
        http.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim("role", "CASHIER")], "test"));
        http.SetEndpoint(new Endpoint(_ => Task.CompletedTask, new EndpointMetadataCollection(new AuthorizeAttribute(), anonymous), "webhook"));
        var called = false;
        var middleware = new CsrfProtectionMiddleware(_ => { called = true; return Task.CompletedTask; }, new AuthCookieSettings());
        await middleware.InvokeAsync(http, null!);
        Assert.True(called);
        Assert.Equal(200, http.Response.StatusCode);
    }

    [Fact]
    public void Payment_controller_exposes_no_edit_or_delete_actions()
    {
        var methods = typeof(PaymentsController).GetMethods().SelectMany(method => method.GetCustomAttributes(true).OfType<HttpMethodAttribute>()).SelectMany(attribute => attribute.HttpMethods).ToArray();
        Assert.NotEmpty(methods);
        Assert.DoesNotContain("PUT", methods);
        Assert.DoesNotContain("PATCH", methods);
        Assert.DoesNotContain("DELETE", methods);
    }
}
