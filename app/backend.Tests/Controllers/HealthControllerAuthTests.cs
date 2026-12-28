using System.Reflection;
using backend.src.Controllers;
using Microsoft.AspNetCore.Authorization;
using Xunit;

namespace backend.Tests.Controllers;

public sealed class HealthControllerAuthTests
{
    [Fact]
    public void TestAuthorization_requires_authentication_and_never_blocks_admin()
    {
        var method = typeof(HealthController).GetMethod(nameof(HealthController.TestAuthorization))!;
        var authorize = method.GetCustomAttribute<AuthorizeAttribute>();

        Assert.NotNull(authorize);
        Assert.True(
            string.IsNullOrWhiteSpace(authorize.Roles) ||
            authorize.Roles.Split(',', StringSplitOptions.TrimEntries).Contains("ADMIN"),
            $"HealthController.TestAuthorization must allow ADMIN, found Roles='{authorize.Roles}'.");
    }
}
