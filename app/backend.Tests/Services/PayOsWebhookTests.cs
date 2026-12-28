using System.Reflection;
using backend.src.Controllers;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Xunit;

namespace backend.Tests.Services;

public sealed class PayOsWebhookTests
{
    [Fact]
    public void Only_the_PayOS_webhook_route_remains_and_bypasses_cookie_authentication()
    {
        var controller = typeof(PaymentWebhooksController);
        var posts = controller.GetMethods().SelectMany(method => method.GetCustomAttributes<HttpMethodAttribute>()
            .Where(attribute => attribute.HttpMethods.Contains("POST"))
            .Select(attribute => (Method: method, attribute.Template))).ToArray();
        Assert.Equal(new[] { "payos" }, posts.Select(post => post.Template));
        Assert.True(controller.IsDefined(typeof(AllowAnonymousAttribute), true) ||
            posts[0].Method.IsDefined(typeof(AllowAnonymousAttribute), true));
    }

    [Theory]
    [InlineData("GetReconciliations")]
    [InlineData("ResolveReconciliation")]
    public void Reconciliation_is_admin_only_in_the_route_and_permission_catalog(string action)
    {
        var controller = typeof(PaymentsController);
        var method = controller.GetMethod(action);
        Assert.NotNull(method);
        Assert.Contains(method.GetCustomAttributes<AuthorizeAttribute>(true).Concat(controller.GetCustomAttributes<AuthorizeAttribute>(true)),
            authorization => authorization.Roles == "ADMIN");
        var permission = Assert.Single(RolePermissionService.Defaults, item => item.PermissionCode == $"Payments.{action}");
        Assert.True(permission.AdminOnly);
        Assert.True(permission.AdminAllowed);
        Assert.False(permission.CashierAllowed);
        Assert.False(permission.WarehouseAllowed);
    }

    [PaymentsPostgresFact]
    public async Task Migrated_PostgreSQL_schema_replaces_VietQR_columns_and_preserves_the_two_uniqueness_rules()
    {
        await PaymentsPostgres.WithDatabaseAsync(async db =>
        {
            await db.Database.OpenConnectionAsync();
            var connection = Assert.IsType<NpgsqlConnection>(db.Database.GetDbConnection());
            Assert.Equal(17, connection.PostgreSqlVersion.Major);
            await using var indexes = new NpgsqlCommand("""
                SELECT indexname, indexdef FROM pg_indexes
                WHERE schemaname = 'public' AND indexname IN ('uq_cash_single_open', 'uq_payment_webhook_provider_event')
                ORDER BY indexname
                """, connection);
            await using (var reader = await indexes.ExecuteReaderAsync())
            {
                Assert.True(await reader.ReadAsync());
                Assert.Equal("uq_cash_single_open", reader.GetString(0));
                Assert.Contains("UNIQUE INDEX", reader.GetString(1));
                Assert.Contains("(true)", reader.GetString(1));
                Assert.Contains("<> 'CLOSED'", reader.GetString(1));
                Assert.True(await reader.ReadAsync());
                Assert.Equal("uq_payment_webhook_provider_event", reader.GetString(0));
                Assert.Contains("UNIQUE INDEX", reader.GetString(1));
                Assert.Contains("(\"Provider\", \"ExternalEventId\")", reader.GetString(1));
                Assert.False(await reader.ReadAsync());
            }

            await using var columns = new NpgsqlCommand("""
                SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payments'
                """, connection);
            await using var rows = await columns.ExecuteReaderAsync();
            var names = new List<string>();
            while (await rows.ReadAsync()) names.Add(rows.GetString(0));
            Assert.Contains("PayOsOrderCode", names);
            Assert.Contains("PayOsPaymentLinkId", names);
            Assert.Contains("CheckoutUrl", names);
            Assert.Contains("PayOsExpiresAt", names);
            Assert.DoesNotContain("QrReference", names);
            Assert.DoesNotContain("QrExpiresAt", names);
        });
    }
}
