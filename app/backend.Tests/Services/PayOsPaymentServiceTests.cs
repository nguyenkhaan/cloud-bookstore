using System.Reflection;
using System.Text.Json;
using backend.src.Controllers;
using backend.src.Data;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Infrastructure.PayOs;
using backend.src.Models;
using backend.src.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Npgsql;
using Xunit;

namespace backend.Tests.Services;

public sealed class PayOsPaymentServiceTests
{
    private const string Prefix = "dp:v1:";
    private const string Setting = "integrations.config_json";
    private const string Purpose = "CloudBookstore.SystemSettings.Integrations.v1";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly string[] Secrets = ["client-fixture-49", "api-fixture-52", "checksum-fixture-68"];
    private static readonly PayOsOptions ConfiguredOptions = new()
    {
        ClientId = Secrets[0],
        ApiKey = Secrets[1],
        ChecksumKey = Secrets[2],
        WebhookUrl = "https://shop.example/webhook",
        ReturnUrl = "https://shop.example/pos",
        CancelUrl = "https://shop.example/pos"
    };

    [Fact]
    public void Link_creation_replaces_the_old_payment_route_without_adding_mutation_routes()
    {
        var routes = typeof(PaymentsController).GetMethods().SelectMany(method => method.GetCustomAttributes<HttpMethodAttribute>()).ToArray();
        var postRoutes = routes.Where(route => route.HttpMethods.Contains("POST")).Select(route => route.Template).ToArray();
        Assert.DoesNotContain(routes.SelectMany(route => route.HttpMethods), method => method is "PUT" or "PATCH" or "DELETE");
        Assert.DoesNotContain("{id:guid}/vietqr", postRoutes);
        Assert.Contains("{id:guid}/payos-link", postRoutes);
        var permission = Assert.Single(RolePermissionService.Defaults, item => item.PermissionCode == "Payments.CreatePayOsLink");
        Assert.True(permission.AdminAllowed);
        Assert.True(permission.CashierAllowed);
        Assert.False(permission.WarehouseAllowed);
    }

    [PaymentsPostgresFact]
    public async Task PayOS_settings_only_expose_and_persist_expireMinutes_while_credentials_live_in_options()
    {
        var payOsResponseProps = typeof(PayOsIntegrationDto).GetProperties().Select(p => p.Name).Order().ToArray();
        Assert.Equal(new[] { "ExpireMinutes", "IsConfigured", "Status" }, payOsResponseProps);
        var payOsUpdateProps = typeof(UpdatePayOsIntegrationDto).GetProperties().Select(p => p.Name).Order().ToArray();
        Assert.Equal(new[] { "ExpireMinutes" }, payOsUpdateProps);

        var request = Request(30, "Increase PayOS link TTL");
        await WithSettingsAsync(ConfiguredOptions, async (db, service, protection) =>
        {
            var initial = await service.GetIntegrationsAsync();
            Assert.Equal((short)15, initial.PayOs.ExpireMinutes);
            Assert.True(initial.PayOs.IsConfigured);
            Assert.Equal("Đã cấu hình", initial.PayOs.Status);

            var saved = await service.UpdateIntegrationsAsync(request, null);
            Assert.Equal((short)30, saved.PayOs.ExpireMinutes);
            Assert.True(saved.PayOs.IsConfigured);

            var savedJson = AsJson(saved).GetProperty("payOs");
            Assert.False(savedJson.TryGetProperty("clientId", out _));
            Assert.False(savedJson.TryGetProperty("apiKey", out _));
            Assert.False(savedJson.TryGetProperty("checksumKey", out _));
            Assert.False(savedJson.TryGetProperty("webhookUrl", out _));
            Assert.False(savedJson.TryGetProperty("returnUrl", out _));
            Assert.False(savedJson.TryGetProperty("cancelUrl", out _));

            var stored = await UnprotectAsync(db, protection);
            Assert.Equal(30, stored.GetProperty("expireMinutes").GetInt32());

            var runtime = await service.GetPayOsRuntimeConfigAsync();
            Assert.Equal(Secrets[0], runtime.ClientId);
            Assert.Equal(Secrets[1], runtime.ApiKey);
            Assert.Equal(Secrets[2], runtime.ChecksumKey);
            Assert.Equal((short)30, runtime.ExpireMinutes);
            Assert.Equal("https://shop.example/pos", runtime.ReturnUrl);
            Assert.Equal("https://shop.example/pos", runtime.CancelUrl);

            var log = await db.AuditLogs.SingleAsync();
            var changes = JsonDocument.Parse(Assert.IsType<string>(log.AfterData));
            using (changes)
                Assert.Empty(changes.RootElement.GetProperty("changedSecrets").EnumerateArray());
            var history = Assert.Single(await service.GetHistoryAsync("integrations"));
            Assert.Equal(log.OccurredAt, history.EffectiveAt);
            foreach (var secret in Secrets)
            {
                Assert.DoesNotContain(secret, log.BeforeData + log.AfterData);
                Assert.DoesNotContain(secret, AsJson(history).GetRawText());
            }
        });
    }

    [PaymentsPostgresTheory]
    [InlineData("clientId", "")]
    [InlineData("clientId", "********")]
    [InlineData("clientId", "DEMO-CLIENT")]
    [InlineData("apiKey", "")]
    [InlineData("apiKey", "   ")]
    [InlineData("checksumKey", "")]
    [InlineData("checksumKey", "DEMO-CHECKSUM")]
    public async Task PayOS_status_is_unconfigured_when_any_backend_credential_is_missing_or_placeholder(string field, string value)
    {
        var options = field switch
        {
            "clientId" => new PayOsOptions { ClientId = value, ApiKey = Secrets[1], ChecksumKey = Secrets[2] },
            "apiKey" => new PayOsOptions { ClientId = Secrets[0], ApiKey = value, ChecksumKey = Secrets[2] },
            _ => new PayOsOptions { ClientId = Secrets[0], ApiKey = Secrets[1], ChecksumKey = value }
        };
        await WithSettingsAsync(options, async (_, service, _) =>
        {
            var integrations = await service.GetIntegrationsAsync();
            Assert.False(integrations.PayOs.IsConfigured);
            Assert.Equal("Chưa cấu hình", integrations.PayOs.Status);
            Assert.Null(PaymentService.GetPayOsCredentials(await service.GetPayOsRuntimeConfigAsync()));
        });
    }

    [PaymentsPostgresTheory]
    [InlineData(4, "Valid reason")]
    [InlineData(61, "Valid reason")]
    [InlineData(15, " ")]
    public async Task Settings_reject_invalid_expireMinutes_or_blank_reason_without_writing(short expireMinutes, string reason)
    {
        var request = Request(expireMinutes, reason);
        await WithSettingsAsync(ConfiguredOptions, async (db, service, _) =>
        {
            await Assert.ThrowsAsync<BadRequestException>(() => service.UpdateIntegrationsAsync(request, null));
            Assert.False(await db.SystemSettings.AnyAsync(setting => setting.Key == Setting));
            Assert.Empty(await db.AuditLogs.ToListAsync());
        });
    }

    [PaymentsPostgresFact]
    public async Task Legacy_integration_json_ignores_removed_PayOS_fields_and_preserves_other_sections()
    {
        await WithSettingsAsync(null, async (db, service, _) =>
        {
            var defaults = AsJson(await service.GetIntegrationsAsync());
            var old = new Dictionary<string, object?>
            {
                ["vietQr"] = new { bankName = "Old bank" },
                ["payOs"] = new
                {
                    clientId = "legacy-client",
                    apiKey = "legacy-api",
                    checksumKey = "legacy-checksum",
                    expireMinutes = 25,
                    webhookUrl = "https://legacy.example/webhook",
                    status = "ready"
                },
                ["zaloOa"] = WithField(defaults.GetProperty("zaloOa"), "appId", "legacy-app"),
                ["bookMetadata"] = WithField(defaults.GetProperty("bookMetadata"), "openLibraryEndpoint", "https://legacy.example/catalog"),
                ["smtp"] = WithField(defaults.GetProperty("smtp"), "host", "legacy.example")
            };
            var raw = JsonSerializer.Serialize(old, JsonOptions);
            db.SystemSettings.Add(new SystemSettingModel { Key = Setting, Description = raw });
            await db.SaveChangesAsync();

            var result = AsJson(await service.GetIntegrationsAsync());
            var payOsJson = result.GetProperty("payOs");
            Assert.Equal(25, payOsJson.GetProperty("expireMinutes").GetInt32());
            Assert.False(payOsJson.GetProperty("isConfigured").GetBoolean());
            Assert.False(payOsJson.TryGetProperty("clientId", out var _));
            Assert.Equal("legacy-app", result.GetProperty("zaloOa").GetProperty("appId").GetString());
            Assert.Equal("https://legacy.example/catalog", result.GetProperty("bookMetadata").GetProperty("openLibraryEndpoint").GetString());
            Assert.Equal("legacy.example", result.GetProperty("smtp").GetProperty("host").GetString());
            Assert.Equal(raw, (await db.SystemSettings.SingleAsync(setting => setting.Key == Setting)).Description);
        });
    }

    private static UpdateIntegrationsRequest Request(short expireMinutes, string reason = "Configure PayOS")
    {
        var request = JsonSerializer.Deserialize<UpdateIntegrationsRequest>(
            AsJson(new { payOs = new { expireMinutes }, changeReason = reason }), JsonOptions);
        Assert.Contains(typeof(UpdateIntegrationsRequest).GetProperties(),
            property => property.Name == "PayOs" && property.PropertyType.Name == "UpdatePayOsIntegrationDto");
        return Assert.IsType<UpdateIntegrationsRequest>(request);
    }

    private static JsonElement AsJson<T>(T value) => JsonSerializer.SerializeToElement(value, JsonOptions);

    private static Dictionary<string, object?> WithField(JsonElement original, string field, string value)
    {
        var copy = original.EnumerateObject().ToDictionary(property => property.Name, property => (object?)property.Value);
        copy[field] = value;
        return copy;
    }

    private static async Task<JsonElement> UnprotectAsync(AppDbContext db, IDataProtectionProvider protection)
    {
        var raw = Assert.IsType<string>((await db.SystemSettings.SingleAsync(setting => setting.Key == Setting)).Description);
        Assert.StartsWith(Prefix, raw);
        foreach (var secret in Secrets) Assert.DoesNotContain(secret, raw);
        using var decoded = JsonDocument.Parse(protection.CreateProtector(Purpose).Unprotect(raw[Prefix.Length..]));
        return decoded.RootElement.GetProperty("payOs").Clone();
    }

    private static Task WithSettingsAsync(PayOsOptions? payOsOptions, Func<AppDbContext, SystemSettingsService, IDataProtectionProvider, Task> test) =>
        PaymentsPostgres.WithDatabaseAsync(async db =>
        {
            var protection = new EphemeralDataProtectionProvider();
            var service = new SystemSettingsService(db, TimeProvider.System, protection, new RolePermissionService(db),
                payOsOptions is null ? null : Options.Create(payOsOptions));
            await test(db, service, protection);
        });
}

internal static class PaymentsPostgres
{
    internal const string ConnectionVariable = "CLOUDBOOK_PAYMENTS_TEST_POSTGRES";

    internal static async Task WithDatabaseAsync(Func<AppDbContext, Task> test)
    {
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable(ConnectionVariable))
        {
            Database = $"payos_tests_{Guid.NewGuid():N}", Pooling = false
        };
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(connection.ConnectionString).Options);
        try
        {
            await db.Database.MigrateAsync();
            await test(db);
        }
        finally
        {
            await db.Database.EnsureDeletedAsync();
        }
    }
}

internal sealed class PaymentsPostgresFactAttribute : FactAttribute
{
    public PaymentsPostgresFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(PaymentsPostgres.ConnectionVariable)))
            Skip = $"Set {PaymentsPostgres.ConnectionVariable} to run against disposable PostgreSQL databases.";
    }
}

internal sealed class PaymentsPostgresTheoryAttribute : TheoryAttribute
{
    public PaymentsPostgresTheoryAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(PaymentsPostgres.ConnectionVariable)))
            Skip = $"Set {PaymentsPostgres.ConnectionVariable} to run against disposable PostgreSQL databases.";
    }
}
