using backend.src.Services;
using Xunit;

namespace backend.Tests.Services;

public sealed class PosLookupAuthorizationTests
{
    [Fact]
    public void SeriesPickerEndpointIsInDynamicPermissionCatalog()
    {
        var permission = Assert.Single(RolePermissionService.Defaults,
            item => item.PermissionCode == "PosLookup.GetSeriesPicker");

        Assert.True(permission.CashierAllowed);
        Assert.True(permission.WarehouseAllowed);
        Assert.True(permission.AdminAllowed);
    }
}
