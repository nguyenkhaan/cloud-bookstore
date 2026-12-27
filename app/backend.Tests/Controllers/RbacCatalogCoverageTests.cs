using System.Reflection;
using backend.src.Configurations;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Xunit;

namespace backend.Tests.Controllers;

/// <summary>
/// R4: the frontend gates every screen and action from <c>GET /api/settings/my-permissions</c>,
/// so every role-restricted business endpoint must be listed in the RBAC catalog and enforced by
/// the dynamic <see cref="PermissionAttribute"/> rather than a static role list.
/// </summary>
public sealed class RbacCatalogCoverageTests
{
    private static readonly HashSet<string> NonBusinessControllers = ["Auth", "Health", "PaymentWebhooks"];

    private static IEnumerable<(Type Controller, MethodInfo Action)> BusinessActions() =>
        typeof(RolePermissionService).Assembly.GetTypes()
            .Where(t => typeof(ControllerBase).IsAssignableFrom(t) && !t.IsAbstract)
            .Where(t => !NonBusinessControllers.Contains(t.Name.Replace("Controller", "")))
            .SelectMany(t => t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
                .Where(m => m.GetCustomAttributes<HttpMethodAttribute>().Any())
                .Select(m => (t, m)));

    private static string[] RoleListsWithoutPermission(Type controller, MethodInfo action)
    {
        var attributes = controller.GetCustomAttributes<AuthorizeAttribute>()
            .Concat(action.GetCustomAttributes<AuthorizeAttribute>())
            .ToArray();
        if (attributes.Any(a => a is PermissionAttribute)) return [];
        return attributes.Where(a => a.Roles != null).Select(a => a.Roles!).ToArray();
    }

    [Fact]
    public void Every_role_restricted_business_action_is_in_the_rbac_catalog()
    {
        var codes = RolePermissionService.Defaults.Select(x => x.PermissionCode).ToHashSet();
        var missing = BusinessActions()
            .Where(x => x.Controller.GetCustomAttributes<AuthorizeAttribute>().Concat(x.Action.GetCustomAttributes<AuthorizeAttribute>())
                .Any(a => a is PermissionAttribute || a.Roles != null))
            .Select(x => $"{x.Controller.Name.Replace("Controller", "")}.{x.Action.Name}")
            .Where(code => !codes.Contains(code))
            .ToArray();

        Assert.Empty(missing);
    }

    [Fact]
    public void Static_role_lists_are_only_used_for_admin_only_actions()
    {
        var offenders = BusinessActions()
            .Where(x => RoleListsWithoutPermission(x.Controller, x.Action).Any(roles => roles != "ADMIN"))
            .Select(x => $"{x.Controller.Name}.{x.Action.Name}")
            .ToArray();

        Assert.Empty(offenders);
    }

    [Theory]
    [InlineData("Suppliers.GetSuppliers", false, true, true)]
    [InlineData("Suppliers.CreateSupplier", false, true, true)]
    [InlineData("StockReceipts.GetStockReceipts", false, true, true)]
    [InlineData("StockReceipts.CompleteStockReceipt", false, true, true)]
    [InlineData("StockOut.GetStockOuts", false, true, true)]
    [InlineData("StockOut.ConfirmStockOut", false, true, true)]
    [InlineData("CustomerBuybacks.CreateBuyback", true, true, true)]
    [InlineData("CustomerBuybacks.CompleteBuyback", true, true, true)]
    [InlineData("Reports.GetOverview", true, true, true)]
    [InlineData("Reports.GetRevenueExpense", false, false, true)]
    [InlineData("AuditLog.Search", false, true, true)]
    [InlineData("Editions.GetStockAlerts", false, true, true)]
    [InlineData("Editions.UpdateEditionThresholds", false, true, true)]
    [InlineData("Editions.SearchAvailableCopies", true, true, true)]
    [InlineData("Editions.GetEditionAvailability", true, true, true)]
    [InlineData("BookSeries.UpdateBookSeriesImage", false, true, true)]
    [InlineData("BookSeries.DeleteBookSeriesImage", false, true, true)]
    [InlineData("BookTitles.UpdateTitleImage", false, true, true)]
    [InlineData("BookTitles.DeleteTitleImage", false, true, true)]
    public void Newly_catalogued_actions_default_to_the_product_screen_baseline(
        string code, bool cashier, bool warehouse, bool admin)
    {
        var item = Assert.Single(RolePermissionService.Defaults, x => x.PermissionCode == code);
        Assert.Equal(cashier, item.CashierAllowed);
        Assert.Equal(warehouse, item.WarehouseAllowed);
        Assert.Equal(admin, item.AdminAllowed);
        Assert.Equal(!cashier && !warehouse, item.AdminOnly);
    }
}
