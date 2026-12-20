using System.Reflection;
using System.Text.Json;
using backend.src.Controllers;
using backend.src.Data;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Xunit;

namespace backend.Tests.Services;

public sealed class PayOsPaymentServiceTests
{
    private const string Mask = "********";
    private const string Prefix = "dp:v1:";
    private const string Setting = "integrations.config_json";
    private const string Purpose = "CloudBookstore.SystemSettings.Integrations.v1";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly string[] SecretFields = ["clientId", "apiKey", "checksumKey"];
    private static readonly string[] Secrets = ["client-fixture-49", "api-fixture-52", "checksum-fixture-68"];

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
    public async Task PayOS_settings_are_encrypted_masked_and_audited_without_plaintext()
    {
        var request = Request(Config());
        await WithSettingsAsync(async (db, service, protection) =>
        {
            var saved = await service.UpdateIntegrationsAsync(request, null);
            AssertSecrets(AsJson(saved).GetProperty("payOs"), [Mask, Mask, Mask]);
            AssertSecrets(AsJson(await service.GetIntegrationsAsync()).GetProperty("payOs"), [Mask, Mask, Mask]);
            AssertSecrets(await UnprotectAsync(db, protection), Secrets);
            var log = await db.AuditLogs.SingleAsync();
            var changes = JsonDocument.Parse(Assert.IsType<string>(log.AfterData));
            using (changes)
                Assert.Equal(SecretFields.Select(field => $"payOs.{field}").Order(),
                    changes.RootElement.GetProperty("changedSecrets").EnumerateArray().Select(field => field.GetString()).Order());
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
    [InlineData(0, "")]
    [InlineData(0, Mask)]
    [InlineData(1, "")]
    [InlineData(1, Mask)]
    [InlineData(2, "")]
    [InlineData(2, Mask)]
    public async Task Blank_or_masked_fields_preserve_each_stored_secret(int position, string placeholder)
    {
        var request = Request(Config());
        var subsequent = Config();
        subsequent[SecretFields[position]] = placeholder;
        subsequent["expireMinutes"] = 30;
        await WithSettingsAsync(async (db, service, protection) =>
        {
            await service.UpdateIntegrationsAsync(request, null);
            var saved = AsJson(await service.UpdateIntegrationsAsync(Request(subsequent), null)).GetProperty("payOs");
            Assert.Equal(30, saved.GetProperty("expireMinutes").GetInt32());
            AssertSecrets(saved, [Mask, Mask, Mask]);
            AssertSecrets(await UnprotectAsync(db, protection), Secrets);
        });
    }

    [PaymentsPostgresTheory]
    [InlineData("expireMinutes", "4")]
    [InlineData("expireMinutes", "61")]
    [InlineData("webhookUrl", "ftp://shop.example/webhook")]
    [InlineData("returnUrl", "ftp://shop.example/pos")]
    [InlineData("cancelUrl", "ftp://shop.example/pos")]
    [InlineData("changeReason", " ")]
    public async Task Settings_reject_each_invalid_field_without_writing(string field, string value)
    {
        var config = Config();
        var reason = field == "changeReason" ? value : "Rotate PayOS credentials";
        if (field == "expireMinutes") config[field] = int.Parse(value, System.Globalization.CultureInfo.InvariantCulture);
        else if (field != "changeReason") config[field] = value;
        var request = Request(config, reason);
        await WithSettingsAsync(async (db, service, _) =>
        {
            await Assert.ThrowsAsync<BadRequestException>(() => service.UpdateIntegrationsAsync(request, null));
            Assert.False(await db.SystemSettings.AnyAsync(setting => setting.Key == Setting));
            Assert.Empty(await db.AuditLogs.ToListAsync());
        });
    }

    [PaymentsPostgresFact]
    public async Task Legacy_integration_json_leaves_PayOS_unconfigured_and_preserves_other_sections()
    {
        await WithSettingsAsync(async (db, service, _) =>
        {
            var defaults = AsJson(await service.GetIntegrationsAsync());
            var old = new Dictionary<string, object?>
            {
                ["vietQr"] = new { bankName = "Old bank" },
                ["zaloOa"] = WithField(defaults.GetProperty("zaloOa"), "appId", "legacy-app"),
                ["bookMetadata"] = WithField(defaults.GetProperty("bookMetadata"), "openLibraryEndpoint", "https://legacy.example/catalog"),
                ["smtp"] = WithField(defaults.GetProperty("smtp"), "host", "legacy.example")
            };
            var raw = JsonSerializer.Serialize(old, JsonOptions);
            db.SystemSettings.Add(new SystemSettingModel { Key = Setting, Description = raw });
            await db.SaveChangesAsync();

            var result = AsJson(await service.GetIntegrationsAsync());
            AssertSecrets(result.GetProperty("payOs"), ["", "", ""]);
            Assert.Equal("legacy-app", result.GetProperty("zaloOa").GetProperty("appId").GetString());
            Assert.Equal("https://legacy.example/catalog", result.GetProperty("bookMetadata").GetProperty("openLibraryEndpoint").GetString());
            Assert.Equal("legacy.example", result.GetProperty("smtp").GetProperty("host").GetString());
            Assert.Equal(raw, (await db.SystemSettings.SingleAsync(setting => setting.Key == Setting)).Description);
        });
    }

    private static Dictionary<string, object?> Config() => new()
    {
        ["clientId"] = Secrets[0], ["apiKey"] = Secrets[1], ["checksumKey"] = Secrets[2],
        ["expireMinutes"] = 15, ["webhookUrl"] = "https://shop.example/webhook",
        ["returnUrl"] = "https://shop.example/pos", ["cancelUrl"] = "https://shop.example/customer-display",
        ["status"] = "ready"
    };

    private static UpdateIntegrationsRequest Request(Dictionary<string, object?> config, string reason = "Configure PayOS")
    {
        var request = JsonSerializer.Deserialize<UpdateIntegrationsRequest>(AsJson(new { payOs = config, changeReason = reason }), JsonOptions);
        Assert.Contains(typeof(UpdateIntegrationsRequest).GetProperties(), property => property.Name == "PayOs" && property.PropertyType.Name == "PayOsIntegrationDto");
        return Assert.IsType<UpdateIntegrationsRequest>(request);
    }

    private static JsonElement AsJson<T>(T value) => JsonSerializer.SerializeToElement(value, JsonOptions);

    private static Dictionary<string, object?> WithField(JsonElement original, string field, string value)
    {
        var copy = original.EnumerateObject().ToDictionary(property => property.Name, property => (object?)property.Value);
        copy[field] = value;
        return copy;
    }

    private static void AssertSecrets(JsonElement section, string[] expected) =>
        Assert.Equal(expected, SecretFields.Select(field => section.GetProperty(field).GetString()));

    private static async Task<JsonElement> UnprotectAsync(AppDbContext db, IDataProtectionProvider protection)
    {
        var raw = Assert.IsType<string>((await db.SystemSettings.SingleAsync(setting => setting.Key == Setting)).Description);
        Assert.StartsWith(Prefix, raw);
        foreach (var secret in Secrets) Assert.DoesNotContain(secret, raw);
        using var decoded = JsonDocument.Parse(protection.CreateProtector(Purpose).Unprotect(raw[Prefix.Length..]));
        return decoded.RootElement.GetProperty("payOs").Clone();
    }

    private static Task WithSettingsAsync(Func<AppDbContext, SystemSettingsService, IDataProtectionProvider, Task> test) =>
        PaymentsPostgres.WithDatabaseAsync(async db =>
        {
            var protection = new EphemeralDataProtectionProvider();
            var service = new SystemSettingsService(db, TimeProvider.System, protection, new RolePermissionService(db));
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
