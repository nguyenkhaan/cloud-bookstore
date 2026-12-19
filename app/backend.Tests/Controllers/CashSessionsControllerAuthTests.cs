using System.Reflection;
using backend.src.Controllers;
using backend.src.Configurations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Xunit;

namespace backend.Tests.Controllers;

public sealed class CashSessionsControllerAuthTests
{
    [Fact]
    public void Cash_session_write_actions_require_cashier_or_admin_and_approval_requires_admin()
    {
        var controller = typeof(CashSessionsController);
        var permission = controller.GetCustomAttribute<PermissionAttribute>();
        Assert.Equal("ADMIN,CASHIER", permission?.DefaultRoles);
        Assert.Equal("ADMIN", controller.GetMethod(nameof(CashSessionsController.DecideVariance))?.GetCustomAttribute<AuthorizeAttribute>()?.Roles);
        Assert.Equal("ADMIN", controller.GetMethod(nameof(CashSessionsController.DecideAdjustment))?.GetCustomAttribute<AuthorizeAttribute>()?.Roles);
    }
}
