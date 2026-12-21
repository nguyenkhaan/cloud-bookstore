using System.Net;
using System.Net.Http.Json;
using System.Reflection;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using backend.src.Configurations;
using backend.src.Controllers;
using backend.src.Data;
using backend.src.Dto.Settings;
using backend.src.Dto.AuditLogDto;
using backend.src.Exceptions;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Xunit;

namespace backend.Tests.Controllers;

public sealed class CashSessionsControllerAuthTests
{
    private static readonly string[] Actions = ["GetCurrent", "Open", "List", "GetById", "GetEntries", "Close", "CreateAdjustment", "ListAdjustments", "DecideAdjustment", "DecideVariance"];
    private static bool IsDecision(string action) => action is "DecideAdjustment" or "DecideVariance";

    [Fact]
    public void Catalog_registers_exactly_ten_actions_with_correct_role_flags_and_admin_only_decisions()
    {
        Assert.Equal("ADMIN,CASHIER", typeof(CashSessionsController).GetCustomAttribute<PermissionAttribute>()?.DefaultRoles);
        var catalog = RolePermissionService.Defaults.Where(item => item.PermissionCode.StartsWith("CashSessions.", StringComparison.Ordinal)).ToArray();
        Assert.Equal(10, catalog.Length);
        foreach (var action in Actions)
        {
            var permission = Assert.Single(catalog, item => item.PermissionCode == $"CashSessions.{action}");
            Assert.True(permission.AdminAllowed);
            Assert.Equal(!IsDecision(action), permission.CashierAllowed);
            Assert.False(permission.WarehouseAllowed);
            Assert.Equal(IsDecision(action), permission.AdminOnly);
            if (IsDecision(action))
                Assert.Equal("ADMIN", typeof(CashSessionsController).GetMethod(action)?.GetCustomAttribute<AuthorizeAttribute>()?.Roles);
        }
    }

    [Theory]
    [InlineData("DecideAdjustment", true)]
    [InlineData("DecideAdjustment", false)]
    [InlineData("DecideVariance", true)]
    [InlineData("DecideVariance", false)]
    public void Validate_forbids_granting_admin_only_actions_to_cashier_or_inventory(string action, bool cashier)
    {
        var permission = RolePermissionService.Defaults.Single(item => item.PermissionCode == $"CashSessions.{action}");
        var changed = permission with { CashierAllowed = cashier, WarehouseAllowed = !cashier };
        Assert.Throws<BadRequestException>(() => RolePermissionService.Validate([changed], requireComplete: false));
    }

    [Theory]
    [InlineData("ADMIN")]
    [InlineData("CASHIER")]
    [InlineData("INVENTORY_MANAGER")]
    public async Task Authorization_service_and_permission_handler_enforce_every_action(string role)
    {
        var services = new ServiceCollection().AddLogging();
        services.AddDbContext<AppDbContext>(options => options.UseInMemoryDatabase(Guid.NewGuid().ToString()));
        services.AddDataProtection();
        services.AddSingleton(TimeProvider.System);
        services.AddScoped<RolePermissionService>();
        services.AddScoped<SystemSettingsService>();
        services.AddScoped<IAuthorizationHandler, PermissionAuthorizationHandler>();
        services.AddAuthorization(options => options.AddPolicy(PermissionAttribute.PolicyName,
            policy => policy.RequireAuthenticatedUser().AddRequirements(new PermissionRequirement())));
        await using var provider = services.BuildServiceProvider();
        using var scope = provider.CreateScope();
        var authorization = scope.ServiceProvider.GetRequiredService<IAuthorizationService>();
        var policies = scope.ServiceProvider.GetRequiredService<IAuthorizationPolicyProvider>();
        var user = new ClaimsPrincipal(new ClaimsIdentity([new Claim("role", role)], "test", "name", "role"));
        foreach (var actionName in Actions)
        {
            var action = typeof(CashSessionsController).GetMethod(actionName)!;
            var policy = await AuthorizationPolicy.CombineAsync(policies,
                typeof(CashSessionsController).GetCustomAttributes(true).OfType<IAuthorizeData>()
                    .Concat(action.GetCustomAttributes(true).OfType<IAuthorizeData>()));
            var http = new DefaultHttpContext();
            http.SetEndpoint(new Endpoint(_ => Task.CompletedTask,
                new EndpointMetadataCollection(new ControllerActionDescriptor { ControllerName = "CashSessions", ActionName = actionName }), actionName));
            var expected = role == "ADMIN" || role == "CASHIER" && !IsDecision(actionName);
            Assert.Equal(expected, (await authorization.AuthorizeAsync(user, http, policy!)).Succeeded);
        }
    }

    [Theory]
    [InlineData("warehouse-grant", HttpStatusCode.OK)]
    [InlineData("cashier-revoked", HttpStatusCode.Forbidden)]
    public async Task Stored_matrix_rejects_inventory_grants_and_honors_cashier_revocation(string scenario, HttpStatusCode cashierStatus)
    {
        await using var app = await StartApiAsync();
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var items = RolePermissionService.Defaults.ToArray();
        var current = Array.FindIndex(items, item => item.PermissionCode == "CashSessions.GetCurrent");
        if (scenario == "warehouse-grant")
        {
            items[current] = items[current] with { WarehouseAllowed = true };
            Assert.Throws<BadRequestException>(() => RolePermissionService.Validate(items));
        }
        else
        {
            items[current] = items[current] with { CashierAllowed = false };
        }
        db.SystemSettings.Add(new() { Key = RolePermissionService.SettingKey, Description = JsonSerializer.Serialize(items) });
        await db.SaveChangesAsync();

        var permissions = scope.ServiceProvider.GetRequiredService<RolePermissionService>();
        Assert.False(Assert.Single(await permissions.GetItemsAsync(), item => item.PermissionCode == "CashSessions.GetCurrent").WarehouseAllowed);
        foreach (var action in Actions)
            Assert.False(await permissions.IsAllowedAsync($"CashSessions.{action}", "INVENTORY_MANAGER"));
        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
        foreach (var (role, expected) in new[] { ("INVENTORY_MANAGER", HttpStatusCode.Forbidden), ("CASHIER", cashierStatus), ("ADMIN", HttpStatusCode.OK) })
            await AssertCurrentStatusAsync(client, role, expected);
    }

    [Fact]
    public async Task Pre_feature_matrix_uses_default_grants_for_new_actions_and_honors_explicit_updates()
    {
        await using var app = await StartApiAsync();
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var legacyRows = RolePermissionService.Defaults.Where(item =>
            !item.PermissionCode.StartsWith("CashSessions.", StringComparison.Ordinal) &&
            item.PermissionCode is not ("BookTitles.GetTitles" or "Settings.GetRbacMatrix" or "Settings.UpdateRbacMatrix")).ToArray();
        db.SystemSettings.Add(new() { Key = RolePermissionService.SettingKey, Description = JsonSerializer.Serialize(legacyRows) });
        await db.SaveChangesAsync();

        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
        await AssertCurrentStatusAsync(client, "ADMIN", HttpStatusCode.OK);
        await AssertCurrentStatusAsync(client, "CASHIER", HttpStatusCode.OK);
        await AssertCurrentStatusAsync(client, "INVENTORY_MANAGER", HttpStatusCode.Forbidden);

        var permissions = scope.ServiceProvider.GetRequiredService<RolePermissionService>();
        foreach (var action in Actions.Where(action => !IsDecision(action)))
        {
            Assert.True(await permissions.IsAllowedAsync($"CashSessions.{action}", "ADMIN"));
            Assert.True(await permissions.IsAllowedAsync($"CashSessions.{action}", "CASHIER"));
            Assert.False(await permissions.IsAllowedAsync($"CashSessions.{action}", "INVENTORY_MANAGER"));
        }
        Assert.True(await permissions.IsAllowedAsync("BookTitles.GetTitles", "CASHIER"));
        Assert.True(await permissions.IsAllowedAsync("Settings.GetRbacMatrix", "ADMIN"));
        Assert.True(await permissions.IsAllowedAsync("Settings.UpdateRbacMatrix", "ADMIN"));
        Assert.True(await permissions.IsAllowedAsync("CashSessions.DecideVariance", "ADMIN"));

        client.DefaultRequestHeaders.Add("X-Test-Role", "ADMIN");
        var matrix = Assert.IsType<RbacMatrixConfigDto>(await client.GetFromJsonAsync<RbacMatrixConfigDto>("/api/settings/rbac-matrix"));
        var revoked = matrix.Items.Select(item => item.PermissionCode == "CashSessions.GetCurrent"
            ? item with { CashierAllowed = false }
            : item).ToArray();
        using var saved = await client.PutAsJsonAsync("/api/settings/rbac-matrix", new UpdateRbacMatrixRequest(revoked, "Revoke cashier current cash session"));
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        client.DefaultRequestHeaders.Remove("X-Test-Role");

        await AssertCurrentStatusAsync(client, "ADMIN", HttpStatusCode.OK);
        await AssertCurrentStatusAsync(client, "CASHIER", HttpStatusCode.Forbidden);
        await AssertCurrentStatusAsync(client, "INVENTORY_MANAGER", HttpStatusCode.Forbidden);
        Assert.True(await permissions.IsAllowedAsync("CashSessions.Open", "ADMIN"));
        Assert.True(await permissions.IsAllowedAsync("CashSessions.Open", "CASHIER"));
        Assert.True(await permissions.IsAllowedAsync("BookTitles.GetTitles", "CASHIER"));
    }

    private static async Task AssertCurrentStatusAsync(HttpClient client, string role, HttpStatusCode expected)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/cash-sessions/current");
        request.Headers.Add("X-Test-Role", role);
        using var response = await client.SendAsync(request);
        Assert.Equal(expected, response.StatusCode);
    }

    [Theory]
    [InlineData(false, "{\"note\":\"Verified\"}")]
    [InlineData(false, "{\"decision\":null,\"note\":\"Verified\"}")]
    [InlineData(true, "{\"note\":\"Verified\"}")]
    [InlineData(true, "{\"decision\":null,\"note\":\"Verified\"}")]
    [InlineData(true, "{\"decision\":\"PENDING_APPROVAL\",\"note\":\"Verified\"}")]
    public async Task Invalid_decision_returns_400_without_changing_workflow_or_audit(bool adjustment, string json)
    {
        await using var app = await StartApiAsync();
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var service = scope.ServiceProvider.GetRequiredService<CashSessionService>();
        var actor = new AuditLogContext(Guid.NewGuid(), null);
        var opened = await service.OpenAsync(new(100_000), actor);
        var url = $"/api/cash-sessions/{opened.Id}";
        Guid? adjustmentId = null;
        if (adjustment)
        {
            var proposal = await service.CreateAdjustmentAsync(opened.Id, new(CashAdjustmentDirection.IN, 10_000, "Receipt"), actor);
            adjustmentId = proposal.Id;
            url += $"/adjustments/{proposal.Id}/decision";
        }
        else
        {
            await service.CloseAsync(opened.Id, new(90_000, "Shortage"), actor);
            url += "/variance-approval";
        }
        var auditCount = await db.AuditLogs.CountAsync();
        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
        client.DefaultRequestHeaders.Add("X-Test-Role", "ADMIN");
        using var body = new StringContent(json, System.Text.Encoding.UTF8, "application/json");
        using var response = await client.PostAsync(url, body);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var session = await db.CashSessions.AsNoTracking().SingleAsync();
        Assert.Equal(adjustment ? CashSessionStatus.OPEN : CashSessionStatus.PENDING_VARIANCE_APPROVAL, session.Status);
        Assert.Null(session.VarianceApprovedAt);
        if (adjustmentId.HasValue)
        {
            var proposal = await db.CashSessionAdjustments.AsNoTracking().SingleAsync(item => item.Id == adjustmentId);
            Assert.Equal(CashAdjustmentStatus.PENDING_APPROVAL, proposal.Status);
            Assert.Null(proposal.ReviewedAt);
        }
        Assert.Equal(auditCount, await db.AuditLogs.CountAsync());
    }

    private static async Task<WebApplication> StartApiAsync()
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        var database = Guid.NewGuid().ToString();
        builder.Services.AddDbContext<AppDbContext>(options => options.UseInMemoryDatabase(database));
        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddScoped<CashSessionService>();
        builder.Services.AddScoped<AuditLogService>();
        builder.Services.AddScoped<RolePermissionService>();
        builder.Services.AddDataProtection();
        builder.Services.AddScoped<SystemSettingsService>();
        builder.Services.AddScoped<IAuthorizationHandler, PermissionAuthorizationHandler>();
        builder.Services.AddAuthentication("CashTest").AddScheme<AuthenticationSchemeOptions, CashTestAuthentication>("CashTest", null);
        builder.Services.AddAuthorization(options => options.AddPolicy(PermissionAttribute.PolicyName,
            policy => policy.RequireAuthenticatedUser().AddRequirements(new PermissionRequirement())));
        builder.Services.AddProblemDetails();
        builder.Services.AddExceptionHandler<ApiHandlerException>();
        builder.Services.AddControllers().AddApplicationPart(typeof(CashSessionsController).Assembly)
            .AddJsonOptions(options => options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter(allowIntegerValues: false)));
        var app = builder.Build();
        app.UseExceptionHandler();
        app.MapControllers();
        await app.StartAsync();
        return app;
    }

    private sealed class CashTestAuthentication(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, System.Text.Encodings.Web.UrlEncoder encoder)
        : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            var claims = new Claim[] { new("role", Request.Headers["X-Test-Role"].ToString()), new(ClaimTypes.NameIdentifier, Guid.NewGuid().ToString()) };
            var user = new ClaimsPrincipal(new ClaimsIdentity(claims, Scheme.Name, ClaimTypes.Name, "role"));
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(user, Scheme.Name)));
        }
    }
}
