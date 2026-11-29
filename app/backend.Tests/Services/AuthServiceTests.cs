using System.ComponentModel.DataAnnotations;
using System.Data.Common;
using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using backend.src.Bases.Enums;
using backend.src.Configurations;
using backend.src.Controllers;
using backend.src.Data;
using backend.src.Dto.AuthDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Infrastructure;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using Xunit;

namespace backend.Tests.Services;

public sealed class AuthServiceTests : IAsyncLifetime
{
    private const string Email = "employee@example.test";
    private const string CurrentPassword = "Current12345!";
    private const string NewPassword = "Replacement123!";
    private const string UserAgent = "Mozilla/5.0";
    private const string AllowedOrigin = "http://localhost:5173";
    private const string AccessSecret = "test-access-signing-secret-at-least-32-bytes";
    private const string RefreshSecret = "test-refresh-signing-secret-at-least-32-bytes";
    private const string PostgresConnectionVariable = "CLOUDBOOK_AUTH_TEST_POSTGRES";
    private static readonly string CurrentPasswordHash = BCrypt.Net.BCrypt.HashPassword(CurrentPassword, workFactor: 4);

    private readonly ResetCleanupFailure resetCleanupFailure = new();
    private readonly DbContextOptions<AppDbContext> options;
    private readonly bool usesPostgres;
    private readonly FakeEmail email = new();
    private readonly FakeRedis redis = new();
    private readonly HttpClient redisClient;
    private readonly RedisService redisService;
    private readonly TokenService tokenService;
    private readonly TokenJtiStore tokenStore;
    private readonly CsrfTokenService csrfService;
    private readonly IConfiguration configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["Jwt:AccessSecret:Key"] = AccessSecret,
        ["Jwt:RefreshSecret:Key"] = RefreshSecret,
        ["Jwt:VerifyRegisterSecret:Key"] = "test-register-signing-secret-at-least-32-bytes",
        ["Jwt:ResetPasswordSecret:Key"] = "test-password-reset-secret-at-least-32-bytes",
        ["ApiSettings:Issuer"] = "auth-service-tests",
        ["ApiSettings:Audience"] = "auth-service-tests",
        ["AppSettings:AllowedEmailDomains"] = "@example.test",
        ["UpstashRedis:RestUrl"] = "https://redis.example.test",
        ["UpstashRedis:RestToken"] = "test-redis-token",
    }).Build();

    public AuthServiceTests()
    {
        var databaseName = $"auth_tests_{Guid.NewGuid():N}";
        var testConnectionString = Environment.GetEnvironmentVariable(PostgresConnectionVariable);
        var builder = new DbContextOptionsBuilder<AppDbContext>();
        usesPostgres = !string.IsNullOrWhiteSpace(testConnectionString);
        if (usesPostgres)
        {
            var connection = new NpgsqlConnectionStringBuilder(testConnectionString) { Database = databaseName, Pooling = false };
            builder.UseNpgsql(connection.ConnectionString).AddInterceptors(new RejectCleanupCommand(resetCleanupFailure));
        }
        else
        {
            builder.UseInMemoryDatabase(databaseName)
                .ConfigureWarnings(warnings => warnings.Ignore(InMemoryEventId.TransactionIgnoredWarning))
                .AddInterceptors(new RejectCleanupSave(resetCleanupFailure));
        }
        options = builder.Options;

        redisClient = new HttpClient(redis);
        redisService = new RedisService(redisClient, configuration);
        tokenService = new TokenService(configuration);
        tokenStore = new TokenJtiStore(redisService);
        csrfService = new CsrfTokenService(new RedisCsrfTokenStore(redisService), CsrfTokenSigningKey.FromSecret(AccessSecret));
    }

    public async Task InitializeAsync()
    {
        if (usesPostgres)
        {
            await using var db = new AppDbContext(options);
            await db.Database.EnsureCreatedAsync();
        }
    }

    public async Task DisposeAsync()
    {
        redisClient.Dispose();
        if (usesPostgres)
        {
            await using var db = new AppDbContext(options);
            await db.Database.EnsureDeletedAsync();
        }
    }

    [Theory]
    [InlineData("redis-http")]
    [InlineData("redis-timeout")]
    [InlineData("redis-cancellation")]
    [InlineData("redis-json")]
    [InlineData("redis-operation")]
    [InlineData("db-npgsql")]
    [InlineData("db-timeout")]
    [InlineData("db-cancellation")]
    [InlineData("db-task-cancellation")]
    [InlineData("db-wrapped-npgsql")]
    [InlineData("db-wrapped-timeout")]
    [InlineData("db-wrapped-socket")]
    public async Task AccessTokenValidation_distinguishes_dependency_outages(string failure)
    {
        var access = await IssueLiveAccessAsync();
        Exception outage = failure switch
        {
            "redis-http" => new HttpRequestException("Dependency detail"),
            "redis-timeout" or "db-timeout" => new TimeoutException("Dependency detail"),
            "redis-cancellation" or "db-task-cancellation" => new TaskCanceledException("Dependency detail"),
            "redis-json" => new JsonException("Dependency detail"),
            "redis-operation" => new InvalidOperationException("Dependency detail"),
            "db-npgsql" => new NpgsqlException("Dependency detail"),
            "db-cancellation" => new OperationCanceledException("Dependency detail"),
            "db-wrapped-npgsql" => new InvalidOperationException("Dependency detail", new NpgsqlException("Connection failed")),
            "db-wrapped-timeout" => new InvalidOperationException("Dependency detail", new TimeoutException()),
            "db-wrapped-socket" => new InvalidOperationException("Dependency detail", new SocketException()),
            _ => throw new ArgumentException("Unknown failure scenario.", nameof(failure)),
        };
        var databaseOptions = options;
        if (failure.StartsWith("redis-", StringComparison.Ordinal))
            redis.ExistsFailure = outage;
        else
            databaseOptions = CreateUnavailableDatabaseOptions(outage);

        var exception = await Assert.ThrowsAsync<ServiceUnavailableException>(() =>
            ValidateAccessAsync(access, databaseOptions: databaseOptions));
        Assert.Same(outage, failure == "db-timeout" ? exception.InnerException?.InnerException : exception.InnerException);
        Assert.DoesNotContain("Dependency detail", exception.Message);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task AccessTokenValidation_propagates_client_abort(bool duringRedisLookup)
    {
        var access = await IssueLiveAccessAsync();
        using var abort = new CancellationTokenSource();
        var databaseOptions = options;
        if (duringRedisLookup)
        {
            redis.ExistsFailure = new OperationCanceledException(abort.Token);
            redis.BeforeExists = abort.Cancel;
        }
        else
        {
            databaseOptions = CreateUnavailableDatabaseOptions(new OperationCanceledException(abort.Token), abort.Cancel);
        }

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            ValidateAccessAsync(access, databaseOptions: databaseOptions, cancellationToken: abort.Token));
        Assert.True(abort.IsCancellationRequested);
    }

    [Theory]
    [InlineData("healthy", HttpStatusCode.OK)]
    [InlineData("redis", HttpStatusCode.ServiceUnavailable)]
    [InlineData("postgres", HttpStatusCode.ServiceUnavailable)]
    [InlineData("revoked", HttpStatusCode.Unauthorized)]
    [InlineData("missing-jti", HttpStatusCode.Unauthorized)]
    [InlineData("invalid-jti", HttpStatusCode.Unauthorized)]
    [InlineData("revoked-session", HttpStatusCode.Unauthorized)]
    [InlineData("expired-session", HttpStatusCode.Unauthorized)]
    [InlineData("inactive-employee", HttpStatusCode.Unauthorized)]
    [InlineData("locked-employee", HttpStatusCode.Unauthorized)]
    [InlineData("temporarily-locked-employee", HttpStatusCode.Unauthorized)]
    [InlineData("changed-role", HttpStatusCode.Unauthorized)]
    public async Task AccessTokenValidation_http_pipeline_preserves_cookies(string state, HttpStatusCode expectedStatus)
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var login = await LoginAsync(CreateService(db));
        var access = login.AccessToken;
        var accessJti = ReadJwt(access).Id;
        switch (state)
        {
            case "redis":
                redis.ExistsFailure = new HttpRequestException("Simulated Redis failure");
                break;
            case "revoked":
                await tokenStore.RevokeAccessAsync(accessJti);
                break;
            case "missing-jti":
            case "invalid-jti":
                var original = ReadJwt(access);
                var claims = original.Claims.Where(claim => claim.Type != JwtRegisteredClaimNames.Jti).ToList();
                if (state == "invalid-jti")
                    claims.Add(new Claim(JwtRegisteredClaimNames.Jti, "not-a-valid-jti"));
                access = new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(claims: claims,
                    signingCredentials: new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(AccessSecret)),
                        SecurityAlgorithms.HmacSha256)));
                break;
            case "revoked-session":
                (await db.EmployeeSessions.SingleAsync()).RevokedAt = DateTime.UtcNow;
                break;
            case "expired-session":
                (await db.EmployeeSessions.SingleAsync()).ExpiresAt = DateTime.UtcNow.AddMinutes(-1);
                break;
            case "inactive-employee":
                (await db.Employees.SingleAsync()).Status = EmployeeStatus.REVOKED;
                break;
            case "locked-employee":
                (await db.Employees.SingleAsync()).Status = EmployeeStatus.LOCKED;
                break;
            case "temporarily-locked-employee":
                (await db.Employees.SingleAsync()).LockoutEndUtc = DateTime.UtcNow.AddMinutes(5);
                break;
            case "changed-role":
                (await db.Roles.SingleAsync()).RoleName = RoleName.INVENTORY_MANAGER;
                break;
        }
        await db.SaveChangesAsync();

        var databaseOptions = state == "postgres"
            ? CreateUnavailableDatabaseOptions(new NpgsqlException("Simulated PostgreSQL failure"))
            : options;
        await AssertAccessPipelineAsync(access, databaseOptions, expectedStatus);
    }

    [PostgresFact]
    public async Task AccessTokenValidation_http_pipeline_returns_503_when_only_employee_read_fails()
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var login = await LoginAsync(CreateService(db));
        var failure = new RejectEmployeeLookup();
        var databaseOptions = new DbContextOptionsBuilder<AppDbContext>(options).AddInterceptors(failure).Options;

        await AssertAccessPipelineAsync(login.AccessToken, databaseOptions, HttpStatusCode.ServiceUnavailable);

        Assert.Equal(1, failure.CompletedSessionReads);
        Assert.Equal(1, failure.FailedEmployeeReads);
    }

    private async Task AssertAccessPipelineAsync(string access, DbContextOptions<AppDbContext> databaseOptions,
        HttpStatusCode expectedStatus)
    {
        var builder = WebApplication.CreateBuilder();
        var tokenValidationCalls = 0;
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Services.AddProblemDetails();
        builder.Services.AddExceptionHandler<ApiHandlerException>();
        builder.Services.AddSingleton(tokenStore);
        builder.Services.AddScoped(_ => new AppDbContext(databaseOptions));
        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddScoped<AccessTokenValidation>();
        builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(jwt =>
        {
            jwt.MapInboundClaims = false;
            jwt.TokenValidationParameters = new TokenValidationParameters
            {
                ValidateIssuerSigningKey = true,
                IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(AccessSecret)),
                ValidIssuer = configuration["ApiSettings:Issuer"],
                ValidAudience = configuration["ApiSettings:Audience"],
            };
            jwt.Events = new JwtBearerEvents
            {
                OnMessageReceived = context => AuthTokenSelector.HandleMessageReceived(context, new AuthCookieSettings().AccessCookieName),
                OnChallenge = AuthTokenSelector.HandleChallenge,
                OnTokenValidated = context =>
                {
                    Interlocked.Increment(ref tokenValidationCalls);
                    return context.HttpContext.RequestServices.GetRequiredService<AccessTokenValidation>().ValidateAsync(context);
                },
            };
        });
        builder.Services.AddAuthorization();
        await using var app = builder.Build();
        app.UseExceptionHandler(new ExceptionHandlerOptions { AllowStatusCode404Response = true });
        app.UseAuthentication();
        app.UseAuthorization();
        app.MapGet("/api/auth/profile", () => Results.Ok()).RequireAuthorization();
        await app.StartAsync();

        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/auth/profile");
        request.Headers.Add("Cookie", $"{new AuthCookieSettings().AccessCookieName}={access}");
        using var response = await client.SendAsync(request);
        Assert.Equal(1, tokenValidationCalls);
        Assert.Equal(expectedStatus, response.StatusCode);
        Assert.False(response.Headers.Contains("Set-Cookie"));
        if (expectedStatus == HttpStatusCode.ServiceUnavailable)
        {
            Assert.Empty(response.Headers.WwwAuthenticate);
            var payload = await response.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal("Token state is temporarily unavailable.", payload.GetProperty("message").GetString());
        }
    }

    [Fact]
    public async Task Email_throttle_shares_normalized_address_and_uses_a_fixed_window()
    {
        await SeedEmployeeAsync(EmployeeStatus.PENDING_OTP);
        await using var db = new AppDbContext(options);
        var controller = CreateController(db, IPAddress.Loopback);
        var windowStart = redis.UtcNow;

        Assert.IsType<CreatedResult>(await controller.Register(RegisterEmail($" {Email.ToUpperInvariant()} ")));
        redis.UtcNow = windowStart.AddMinutes(5);
        Assert.IsType<NoContentResult>(await controller.ResendVerification(new ResendVerificationRequest { Email = Email }));
        Assert.Equal(2, email.VerificationAttempts);

        var employee = await db.Employees.SingleAsync();
        employee.Status = EmployeeStatus.ACTIVE;
        await db.SaveChangesAsync();
        Assert.IsType<NoContentResult>(await controller.RequestPasswordReset(ResetRequest()));
        var previousHash = await GetResetHashAsync();
        Assert.NotNull(previousHash);

        redis.UtcNow = windowStart.AddMinutes(15).AddMilliseconds(-1);
        Assert.IsType<NoContentResult>(await controller.RequestPasswordReset(ResetRequest(Email.ToUpperInvariant())));
        Assert.Equal(1, email.ResetAttempts);
        Assert.Equal(previousHash, await GetResetHashAsync());
        Assert.Equal(4, redis.CounterValues[RedisKeyManager.ForEmailThrottleByAddress(Email)].Count);

        redis.UtcNow = windowStart.AddMinutes(15);
        Assert.IsType<NoContentResult>(await controller.RequestPasswordReset(ResetRequest()));
        Assert.Equal(2, email.ResetAttempts);
        Assert.NotEqual(previousHash, await GetResetHashAsync());
    }

    [Theory]
    [InlineData("register")]
    [InlineData("verification-resends")]
    public async Task Email_throttle_suppresses_each_pending_verification_entrypoint(string entrypoint)
    {
        await SeedEmployeeAsync(EmployeeStatus.PENDING_OTP);
        await using var db = new AppDbContext(options);
        var controller = CreateController(db, IPAddress.Loopback);
        Assert.IsType<CreatedResult>(await controller.Register(RegisterEmail($" {Email.ToUpperInvariant()} ")));
        for (var count = 0; count < 2; count++)
            Assert.IsType<NoContentResult>(await controller.ResendVerification(new ResendVerificationRequest { Email = Email }));
        Assert.Equal(3, email.VerificationAttempts);
        var priorTokens = redis.Values.ToArray();

        if (entrypoint == "register")
        {
            var result = Assert.IsType<CreatedResult>(await controller.Register(RegisterEmail(Email)));
            Assert.Equal(new RegisterResponse(Email, "New Employee"), result.Value);
        }
        else
        {
            Assert.IsType<NoContentResult>(await controller.ResendVerification(new ResendVerificationRequest { Email = Email }));
        }

        Assert.Equal(3, email.VerificationAttempts);
        Assert.Equal(priorTokens, redis.Values.ToArray());
        Assert.Equal(EmployeeStatus.PENDING_OTP, (await db.Employees.SingleAsync()).Status);
    }

    [Fact]
    public async Task Email_throttle_checks_actual_ip_and_suppresses_all_three_endpoints_without_mutation()
    {
        configuration["AuthSecurity:EmailThrottleMaxPerIp"] = "2";
        await SeedEmployeeAsync(EmployeeStatus.PENDING_OTP, "pending@example.test");
        await SeedEmployeeAsync(addRole: false);
        await using var db = new AppDbContext(options);
        var controller = CreateController(db, IPAddress.Loopback);

        Assert.IsType<NoContentResult>(await controller.RequestPasswordReset(ResetRequest("missing@example.test")));
        Assert.IsType<NoContentResult>(await controller.ResendVerification(new ResendVerificationRequest { Email = "other@example.test" }));
        controller.Request.Headers["X-Forwarded-For"] = "203.0.113.50";

        var register = Assert.IsType<CreatedResult>(await controller.Register(RegisterEmail(" NEW@EXAMPLE.TEST ")));
        Assert.Equal(new RegisterResponse("new@example.test", "New Employee"), register.Value);
        Assert.IsType<NoContentResult>(await controller.ResendVerification(new ResendVerificationRequest { Email = "pending@example.test" }));
        Assert.IsType<NoContentResult>(await controller.RequestPasswordReset(ResetRequest()));
        Assert.Equal(0, email.VerificationAttempts);
        Assert.Equal(0, email.ResetAttempts);
        Assert.Null(await GetResetHashAsync());
        Assert.Equal(2, await db.Employees.CountAsync());
        Assert.Empty(redis.Values);
        Assert.Equal(5, redis.CounterValues[RedisKeyManager.ForEmailThrottleByIp(IPAddress.Loopback.ToString())].Count);
        Assert.All(redis.CounterValues.Keys, key =>
        {
            Assert.DoesNotContain("@", key);
            Assert.DoesNotContain(IPAddress.Loopback.ToString(), key);
        });

        var otherClient = CreateController(db, IPAddress.IPv6Loopback);
        Assert.IsType<NoContentResult>(await otherClient.RequestPasswordReset(ResetRequest()));
        Assert.Equal(1, email.ResetAttempts);
    }

    [Theory]
    [InlineData("bad address@example.test", NewPassword, "Invalid email address")]
    [InlineData("user@blocked.test", NewPassword, "Email domain is not allowed")]
    [InlineData("new@example.test", "Replacement1234", "Password must be 12 to 128 characters and include an uppercase letter, a digit, and a special character.")]
    public async Task Email_throttle_preserves_register_400_for_each_single_validation_fault(string address,
        string password, string expectedMessage)
    {
        await using var db = new AppDbContext(options);
        var controller = CreateController(db, IPAddress.Loopback);
        redis.IncrementFailure = new TimeoutException();

        var error = await Assert.ThrowsAsync<BadRequestException>(() => controller.Register(RegisterEmail(address, password)));

        Assert.Equal(expectedMessage, error.Message);
        Assert.Equal(0, redis.IncrementAttempts);
    }

    [Fact]
    public async Task Email_throttle_preserves_register_409_for_valid_active_duplicate()
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var controller = CreateController(db, IPAddress.Loopback);
        redis.IncrementFailure = new TimeoutException();

        await Assert.ThrowsAsync<ConflictException>(() => controller.Register(RegisterEmail($" {Email.ToUpperInvariant()} ")));
        Assert.Equal(0, redis.IncrementAttempts);
    }

    [Fact]
    public async Task Email_throttle_redis_failure_is_retryable_without_sending_or_mutating()
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var controller = CreateController(db, IPAddress.Loopback);
        redis.IncrementFailure = new HttpRequestException("Simulated Redis failure");

        await Assert.ThrowsAsync<ServiceUnavailableException>(() => controller.Register(RegisterEmail("new@example.test")));
        await Assert.ThrowsAsync<ServiceUnavailableException>(() => controller.RequestPasswordReset(ResetRequest()));
        Assert.Equal(1, await db.Employees.CountAsync());
        Assert.Equal(0, email.VerificationAttempts);
        Assert.Equal(0, email.ResetAttempts);
        Assert.Null(await GetResetHashAsync());
    }

    [Fact]
    public async Task Pending_verification_resend_preserves_token_during_Redis_outage_and_can_retry()
    {
        var employeeId = await SeedEmployeeAsync(EmployeeStatus.PENDING_OTP);
        await using var db = new AppDbContext(options);
        var controller = CreateController(db, IPAddress.Loopback);
        var request = new ResendVerificationRequest { Email = Email };
        Assert.IsType<NoContentResult>(await controller.ResendVerification(request));
        Assert.Equal(1, email.VerificationAttempts);
        var tokenKey = RedisKeyManager.ForCurrentRegistrationVerification(employeeId);
        var previousToken = redis.Values[tokenKey];
        var outage = new HttpRequestException("Simulated Redis failure");
        redis.IncrementFailure = outage;

        var error = await Assert.ThrowsAsync<ServiceUnavailableException>(() => controller.ResendVerification(request));

        Assert.Same(outage, error.InnerException);
        Assert.Equal(1, email.VerificationAttempts);
        Assert.Equal(previousToken, redis.Values[tokenKey]);

        redis.IncrementFailure = null;
        Assert.IsType<NoContentResult>(await controller.ResendVerification(request));
        Assert.Equal(2, email.VerificationAttempts);
        Assert.NotEqual(previousToken, redis.Values[tokenKey]);
    }

    [Fact]
    public async Task Profile_update_persists_fields_and_audit()
    {
        var employeeId = await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var profile = await CreateService(db).UpdateProfileAsync(employeeId,
            new UpdateProfileRequest { FullName = "  Updated Employee  ", Phone = "0901234568" });
        Assert.Equal("Updated Employee", profile.FullName);
        Assert.Equal("0901234568", profile.Phone);

        await using var persisted = new AppDbContext(options);
        var employee = await persisted.Employees.SingleAsync();
        Assert.Equal(profile.FullName, employee.FullName);
        Assert.Equal(profile.Phone, employee.Phone);
        Assert.Equal("UPDATE_PROFILE", (await persisted.AuditLogs.SingleAsync()).Action);
    }

    [Fact]
    public async Task Untracked_tokens_with_live_redis_keys_fail_access_validation_and_refresh()
    {
        var employeeId = await SeedEmployeeAsync();
        var access = tokenService.GenerateToken(employeeId, TokenType.ACCESS, [new Claim("role", nameof(RoleName.CASHIER))]);
        var refresh = tokenService.GenerateToken(employeeId, TokenType.REFRESH);
        var accessJti = await tokenStore.StoreLoginAsync(access, refresh);
        var csrf = await csrfService.IssueAsync(accessJti, TimeSpan.FromHours(1));
        await using var db = new AppDbContext(options);
        var service = CreateService(db);

        Assert.True(await tokenStore.IsActiveAsync(accessJti, TokenType.ACCESS));
        Assert.Equal(accessJti, await tokenStore.GetAccessJtiForRefreshAsync(ReadJwt(refresh).Id));
        Assert.True(await csrfService.IsValidAsync(accessJti, csrf));
        Assert.Equal("Session has been revoked or is invalid.", (await ValidateAccessAsync(access))?.Failure?.Message);
        var failure = await Assert.ThrowsAsync<UnauthorizedException>(() => service.Refresh(refresh, csrf, UserAgent));
        Assert.Equal("Invalid or expired refresh token", failure.Message);
        Assert.Empty(await db.EmployeeSessions.ToListAsync());
    }

    [Fact]
    public async Task Login_and_refresh_return_only_csrf_and_user_in_json_and_set_httponly_cookies()
    {
        await SeedEmployeeAsync();
        await using var app = await StartAuthPipelineAsync();
        using var client = new HttpClient(new HttpClientHandler { UseCookies = false }) { BaseAddress = new Uri(app.Urls.Single()) };
        using var login = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest(Email, CurrentPassword));
        var (refreshCookie, csrf) = await AssertSessionResponseAsync(login);

        using var forbidden = await PostRefreshAsync(client, refreshCookie, "invalid-csrf");
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        Assert.False(forbidden.Headers.Contains("Set-Cookie"));

        using var refresh = await PostRefreshAsync(client, refreshCookie, csrf);
        var (rotatedCookie, rotatedCsrf) = await AssertSessionResponseAsync(refresh);
        Assert.NotEqual(refreshCookie, rotatedCookie);
        Assert.NotEqual(csrf, rotatedCsrf);

        foreach (var cookie in new[] { null, "cloudbook_refresh=invalid", refreshCookie })
        {
            using var unauthorized = await PostRefreshAsync(client, cookie, csrf);
            Assert.Equal(HttpStatusCode.Unauthorized, unauthorized.StatusCode);
            var expired = ReadAuthCookies(unauthorized);
            Assert.All(expired, entry => Assert.Contains("expires=Thu, 01 Jan 1970", entry, StringComparison.OrdinalIgnoreCase));
        }
    }

    [Theory]
    [InlineData("GET", "refresh", false)]
    [InlineData("GET", "csrf", false)]
    [InlineData("SET", "refresh", false)]
    [InlineData("SET", "csrf", false)]
    [InlineData("GET", "refresh", true)]
    [InlineData("GET", "csrf", true)]
    [InlineData("SET", "refresh", true)]
    [InlineData("SET", "csrf", true)]
    public async Task Refresh_translates_redis_outages_without_expiring_session_cookies(string command, string scope, bool throughHttp)
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var service = CreateService(db);
        var session = await LoginAsync(service);
        const string placeholder = "test-jti";
        var sampleKey = scope == "csrf" ? RedisKeyManager.ForCsrf(placeholder) : RedisKeyManager.ForToken(TokenType.REFRESH, placeholder);
        var outage = new HttpRequestException("Redis unavailable");
        redis.CommandFailure = (command, sampleKey[..^placeholder.Length], outage);

        if (throughHttp)
        {
            await using var app = await StartAuthPipelineAsync();
            using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
            var cookie = $"{new AuthCookieSettings().RefreshCookieName}={session.RefreshToken}";
            using var response = await PostRefreshAsync(client, cookie, session.CsrfToken);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
            Assert.False(response.Headers.Contains("Set-Cookie"));
            var payload = await response.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal("Token state is temporarily unavailable.", payload.GetProperty("message").GetString());
        }
        else
        {
            var error = await Assert.ThrowsAsync<ServiceUnavailableException>(() => service.Refresh(session.RefreshToken, session.CsrfToken, UserAgent));
            Assert.Same(outage, error.InnerException);
        }

        Assert.Equal(SessionKeys(session).Order(), redis.Values.Keys.Order());
        if (usesPostgres)
        {
            redis.CommandFailure = null;
            await using var retryDb = new AppDbContext(options);
            var recovered = await CreateService(retryDb).Refresh(session.RefreshToken, session.CsrfToken, UserAgent);
            Assert.NotEqual(session.RefreshToken, recovered.RefreshToken);
        }
    }

    [Theory]
    [InlineData(600, 0, HttpStatusCode.BadRequest, "Password")]
    [InlineData(0, 321, HttpStatusCode.BadRequest, "Email")]
    [InlineData(100_000, 0, HttpStatusCode.RequestEntityTooLarge, null)]
    [InlineData(5_000_000, 0, HttpStatusCode.RequestEntityTooLarge, null)]
    public async Task Login_rejects_excessive_input_before_counting_a_failed_attempt(int passwordLength,
        int emailLength, HttpStatusCode expectedStatus, string? invalidField)
    {
        await SeedEmployeeAsync();
        await using var app = await StartAuthPipelineAsync();
        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
        var request = new LoginRequest(emailLength > 0 ? new string('a', emailLength) : Email,
            passwordLength > 0 ? new string('a', passwordLength) : CurrentPassword);

        using var message = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = new StringContent(JsonSerializer.Serialize(request), Encoding.UTF8, "application/json"),
        };
        message.Headers.ExpectContinue = expectedStatus == HttpStatusCode.RequestEntityTooLarge;
        using var response = await client.SendAsync(message);

        Assert.Equal(expectedStatus, response.StatusCode);
        Assert.False(response.Headers.Contains("Set-Cookie"));
        if (invalidField is not null)
        {
            var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
            Assert.NotNull(problem);
            Assert.Contains(invalidField, problem.Errors.Keys);
        }

        await using var persisted = new AppDbContext(options);
        Assert.Equal(0, (await persisted.Employees.SingleAsync()).FailedLoginAttempts);
    }

    [Theory]
    [InlineData("access")]
    [InlineData("csrf")]
    [InlineData("refresh")]
    [InlineData("cleanup")]
    public async Task Logout_reports_incomplete_revocation_and_expires_cookies_if_redis_fails(string failure)
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var session = await LoginAsync(CreateService(db));
        await using var app = await StartAuthPipelineAsync();
        using var client = new HttpClient(new HttpClientHandler { UseCookies = false }) { BaseAddress = new Uri(app.Urls.Single()) };
        var cookies = $"cloudbook_access={session.AccessToken}; cloudbook_refresh={session.RefreshToken}";
        var outage = new HttpRequestException("Redis unavailable");
        switch (failure)
        {
            case "access":
                redis.ExistsFailure = outage;
                break;
            case "csrf":
                redis.CommandFailure = ("GET", RedisKeyManager.ForCsrf(ReadJwt(session.AccessToken).Id), outage);
                break;
            case "refresh":
                redis.CommandFailure = ("GET", RedisKeyManager.ForToken(TokenType.REFRESH, ReadJwt(session.RefreshToken).Id), outage);
                break;
            case "cleanup":
                redis.FailNextDeleteOf.Add(RedisKeyManager.ForToken(TokenType.ACCESS, ReadJwt(session.AccessToken).Id));
                break;
        }

        if (failure == "access")
        {
            redis.CommandFailure = ("GET", string.Empty, outage);
            foreach (var (token, origin, expectedCode) in new[]
            {
                (null, AllowedOrigin, CsrfProtectionMiddleware.CsrfRejectedCode),
                ("invalid", AllowedOrigin, CsrfProtectionMiddleware.CsrfRejectedCode),
                (session.CsrfToken, "https://disallowed.example.test", null),
            })
            {
                using var request = CreateSessionRequest(HttpMethod.Post, "logout", cookies, token, origin);
                using var forbidden = await client.SendAsync(request);
                Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
                Assert.False(forbidden.Headers.Contains("Set-Cookie"));
                if (expectedCode is not null)
                {
                    var body = await forbidden.Content.ReadFromJsonAsync<JsonElement>();
                    Assert.Equal(expectedCode, body.GetProperty("code").GetString());
                }
            }

            using var invalidJwt = CreateSessionRequest(HttpMethod.Post, "logout",
                "cloudbook_access=invalid", session.CsrfToken);
            using var unauthorized = await client.SendAsync(invalidJwt);
            Assert.Equal(HttpStatusCode.Unauthorized, unauthorized.StatusCode);
            Assert.False(unauthorized.Headers.Contains("Set-Cookie"));

            using var protectedRequest = CreateSessionRequest(HttpMethod.Get, "session", cookies);
            using var unavailable = await client.SendAsync(protectedRequest);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, unavailable.StatusCode);
            Assert.False(unavailable.Headers.Contains("Set-Cookie"));

            await using var beforeLogout = new AppDbContext(options);
            Assert.Null((await beforeLogout.EmployeeSessions.SingleAsync()).RevokedAt);
        }

        using var logout = CreateSessionRequest(HttpMethod.Post, "logout", cookies, session.CsrfToken);
        using var response = await client.SendAsync(logout);
        await AssertIncompleteLogoutAsync(response);
        await using var persisted = new AppDbContext(options);
        Assert.NotNull((await persisted.EmployeeSessions.SingleAsync()).RevokedAt);

        redis.ExistsFailure = null;
        redis.CommandFailure = null;
        using var recoveredRequest = CreateSessionRequest(HttpMethod.Get, "session", cookies);
        using var recovered = await client.SendAsync(recoveredRequest);
        Assert.Equal(HttpStatusCode.Unauthorized, recovered.StatusCode);
    }

    [Fact]
    public async Task Logout_during_a_database_outage_expires_cookies_and_reports_incomplete_revocation()
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var session = await LoginAsync(CreateService(db));
        var unavailable = CreateUnavailableDatabaseOptions(new TimeoutException("Database unavailable"));
        await using var app = await StartAuthPipelineAsync(unavailable);
        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
        var cookies = $"cloudbook_access={session.AccessToken}; cloudbook_refresh={session.RefreshToken}";

        using var logout = CreateSessionRequest(HttpMethod.Post, "logout", cookies, session.CsrfToken);
        using var response = await client.SendAsync(logout);

        await AssertIncompleteLogoutAsync(response);
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("expired")]
    [InlineData("revoked-access")]
    [InlineData("redis-unavailable")]
    [InlineData("redis-csrf-unavailable")]
    [InlineData("database-unavailable")]
    [InlineData("both-unavailable")]
    [InlineData("already-revoked")]
    [InlineData("already-revoked-cleanup-fails")]
    public async Task Logout_without_valid_access_uses_refresh_and_csrf_proof(string scenario)
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var session = await LoginAsync(CreateService(db));
        var keys = SessionKeys(session);
        var device = await db.EmployeeSessions.SingleAsync();
        if (scenario.StartsWith("already-revoked", StringComparison.Ordinal))
        {
            device.RevokedAt = DateTime.UtcNow.AddMinutes(-1);
            await db.SaveChangesAsync();
            await csrfService.RevokeAsync(device.AccessJti);
            if (scenario == "already-revoked-cleanup-fails")
                redis.FailNextDeleteOf.Add(keys[0]);
        }

        var cookies = $"cloudbook_refresh={session.RefreshToken}";
        if (scenario == "expired")
        {
            var access = ReadJwt(session.AccessToken);
            var expired = new JwtSecurityToken(access.Issuer, access.Audiences.Single(),
                access.Claims.Where(claim => claim.Type is not ("nbf" or "exp")),
                DateTime.UtcNow.AddMinutes(-2), DateTime.UtcNow.AddMinutes(-1),
                new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(AccessSecret)), SecurityAlgorithms.HmacSha256));
            cookies += $"; cloudbook_access={new JwtSecurityTokenHandler().WriteToken(expired)}";
        }
        if (scenario == "revoked-access")
        {
            redis.Values.Remove(keys[0]);
            cookies += $"; cloudbook_access={session.AccessToken}";
        }

        if (scenario is "redis-unavailable" or "both-unavailable")
            redis.CommandFailure = ("GET", string.Empty, new HttpRequestException("Redis unavailable"));
        if (scenario == "redis-csrf-unavailable")
            redis.CommandFailure = ("GET", keys[2], new HttpRequestException("Redis unavailable"));
        var databaseUnavailable = scenario is "database-unavailable" or "both-unavailable";
        var databaseOptions = databaseUnavailable
            ? CreateUnavailableDatabaseOptions(new TimeoutException("Database unavailable"))
            : options;
        await using var app = await StartAuthPipelineAsync(databaseOptions);
        using var client = new HttpClient(new HttpClientHandler { UseCookies = false }) { BaseAddress = new Uri(app.Urls.Single()) };
        using var logout = CreateSessionRequest(HttpMethod.Post, "logout", cookies, session.CsrfToken);
        using var response = await client.SendAsync(logout);

        if (scenario == "both-unavailable")
        {
            Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
            Assert.False(response.Headers.Contains("Set-Cookie"));
            Assert.Null((await GetDeviceAsync(db, session)).RevokedAt);
            Assert.All(keys, key => Assert.Contains(key, redis.Values.Keys));
            return;
        }

        if (scenario is "redis-unavailable" or "redis-csrf-unavailable" or "database-unavailable" or "already-revoked-cleanup-fails")
            await AssertIncompleteLogoutAsync(response);
        else
            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);

        var expiredCookies = ReadAuthCookies(response);
        Assert.All(expiredCookies, cookie => Assert.Contains("expires=Thu, 01 Jan 1970", cookie, StringComparison.OrdinalIgnoreCase));
        Assert.Contains("path=/api", expiredCookies.Single(cookie => cookie.StartsWith("cloudbook_access=", StringComparison.Ordinal))
            .Split(';', StringSplitOptions.TrimEntries), StringComparer.OrdinalIgnoreCase);
        Assert.Contains("path=/api/auth", expiredCookies.Single(cookie => cookie.StartsWith("cloudbook_refresh=", StringComparison.Ordinal))
            .Split(';', StringSplitOptions.TrimEntries), StringComparer.OrdinalIgnoreCase);
        var revokedAt = (await GetDeviceAsync(db, session)).RevokedAt;
        Assert.Equal(!databaseUnavailable, revokedAt.HasValue);
        if (device.RevokedAt is not null)
            Assert.Equal(device.RevokedAt.Value.Ticks / 10, revokedAt!.Value.Ticks / 10);

        Assert.All(scenario == "already-revoked-cleanup-fails" ? keys.Skip(1) : keys,
            key => Assert.DoesNotContain(key, redis.Values.Keys));
        redis.CommandFailure = null;
        using var replay = await PostRefreshAsync(client, $"cloudbook_refresh={session.RefreshToken}", session.CsrfToken);
        Assert.Equal(HttpStatusCode.Unauthorized, replay.StatusCode);
    }

    [Fact]
    public async Task Logout_without_access_rejects_stale_redis_proof_after_session_rotation()
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var service = CreateService(db);
        var original = await LoginAsync(service);
        var staleValues = SessionKeys(original).ToDictionary(key => key, key => redis.Values[key]);
        var rotated = await service.Refresh(original.RefreshToken, original.CsrfToken, UserAgent);
        foreach (var (key, value) in staleValues)
            redis.Values[key] = value;

        await using var app = await StartAuthPipelineAsync();
        using var client = new HttpClient(new HttpClientHandler { UseCookies = false }) { BaseAddress = new Uri(app.Urls.Single()) };
        using var logout = CreateSessionRequest(HttpMethod.Post, "logout", $"cloudbook_refresh={original.RefreshToken}", original.CsrfToken);
        using var response = await client.SendAsync(logout);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.False(response.Headers.Contains("Set-Cookie"));
        Assert.Null((await GetDeviceAsync(db, rotated)).RevokedAt);
        Assert.All(SessionKeys(rotated), key => Assert.Contains(key, redis.Values.Keys));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Logout_without_valid_access_rejects_bad_origin_or_csrf_without_changing_session(bool redisUnavailable)
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var session = await LoginAsync(CreateService(db));
        if (redisUnavailable)
            redis.CommandFailure = ("GET", string.Empty, new HttpRequestException("Redis unavailable"));
        await using var app = await StartAuthPipelineAsync();
        using var client = new HttpClient(new HttpClientHandler { UseCookies = false }) { BaseAddress = new Uri(app.Urls.Single()) };
        var cookies = $"cloudbook_refresh={session.RefreshToken}";

        foreach (var (csrf, origin, csrfRejected) in new (string?, string?, bool)[]
        {
            (null, AllowedOrigin, true),
            ("invalid", AllowedOrigin, true),
            (session.CsrfToken, null, false),
            (session.CsrfToken, "https://disallowed.example.test", false),
        })
        {
            using var request = CreateSessionRequest(HttpMethod.Post, "logout", cookies, csrf, origin);
            using var response = await client.SendAsync(request);
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.False(response.Headers.Contains("Set-Cookie"));
            if (csrfRejected)
            {
                var body = await response.Content.ReadFromJsonAsync<JsonElement>();
                Assert.Equal(CsrfProtectionMiddleware.CsrfRejectedCode, body.GetProperty("code").GetString());
            }
        }

        Assert.Null((await GetDeviceAsync(db, session)).RevokedAt);
        Assert.All(SessionKeys(session), key => Assert.Contains(key, redis.Values.Keys));
    }

    [Fact]
    public async Task Logout_without_access_rejects_a_signed_expired_refresh_for_an_active_session()
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var session = await LoginAsync(CreateService(db));
        var refresh = ReadJwt(session.RefreshToken);
        var now = DateTime.UtcNow;
        var expired = new JwtSecurityToken(refresh.Issuer, refresh.Audiences.Single(),
            refresh.Claims.Where(claim => claim.Type is not ("nbf" or "exp")),
            now.AddMinutes(-30), now.AddMinutes(-15),
            new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(RefreshSecret)), SecurityAlgorithms.HmacSha256));
        await using var app = await StartAuthPipelineAsync();
        using var client = new HttpClient(new HttpClientHandler { UseCookies = false }) { BaseAddress = new Uri(app.Urls.Single()) };
        var expiredCookie = $"cloudbook_refresh={new JwtSecurityTokenHandler().WriteToken(expired)}";

        using var logout = CreateSessionRequest(HttpMethod.Post, "logout", expiredCookie, session.CsrfToken);
        using var rejected = await client.SendAsync(logout);

        Assert.Equal(HttpStatusCode.Unauthorized, rejected.StatusCode);
        Assert.False(rejected.Headers.Contains("Set-Cookie"));
        Assert.Null((await GetDeviceAsync(db, session)).RevokedAt);
        Assert.All(SessionKeys(session), key => Assert.Contains(key, redis.Values.Keys));

        using var valid = CreateSessionRequest(HttpMethod.Post, "logout", $"cloudbook_refresh={session.RefreshToken}", session.CsrfToken);
        using var accepted = await client.SendAsync(valid);
        Assert.Equal(HttpStatusCode.NoContent, accepted.StatusCode);
    }

    [Fact]
    public async Task Logout_without_access_requires_a_known_refresh_cookie_and_rejects_bearer()
    {
        var employeeId = await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var session = await LoginAsync(CreateService(db));
        await using var app = await StartAuthPipelineAsync();
        using var client = new HttpClient(new HttpClientHandler { UseCookies = false }) { BaseAddress = new Uri(app.Urls.Single()) };
        var unknown = tokenService.GenerateToken(employeeId, TokenType.REFRESH);
        foreach (var cookies in new[] { null, "cloudbook_access=invalid", "cloudbook_refresh=malformed", $"cloudbook_refresh={unknown}" })
        {
            using var request = CreateSessionRequest(HttpMethod.Post, "logout", cookies, session.CsrfToken);
            using var response = await client.SendAsync(request);
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
            Assert.False(response.Headers.Contains("Set-Cookie"));
        }
        Assert.Null((await GetDeviceAsync(db, session)).RevokedAt);

        using var bearerRequest = CreateSessionRequest(HttpMethod.Post, "logout", cookies: null, origin: null);
        bearerRequest.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", session.AccessToken);
        using var bearerResponse = await client.SendAsync(bearerRequest);
        Assert.Equal(HttpStatusCode.Unauthorized, bearerResponse.StatusCode);
        Assert.Empty(bearerResponse.Headers.WwwAuthenticate);
        Assert.False(bearerResponse.Headers.Contains("Set-Cookie"));
        Assert.Null((await GetDeviceAsync(db, session)).RevokedAt);
    }

    [Fact]
    public async Task Mixed_credentials_keep_the_cookie_identity_and_require_csrf()
    {
        var cookieEmployee = await SeedEmployeeAsync();
        const string otherEmail = "other@example.test";
        var headerEmployee = await SeedEmployeeAsync(address: otherEmail, addRole: false);
        await using var db = new AppDbContext(options);
        var service = CreateService(db);
        var cookieSession = await LoginAsync(service);
        var headerSession = await service.Login(new LoginRequest(otherEmail, CurrentPassword), UserAgent);
        await using var app = await StartAuthPipelineAsync();
        using var client = new HttpClient(new HttpClientHandler { UseCookies = false }) { BaseAddress = new Uri(app.Urls.Single()) };
        var cookies = $"cloudbook_access={cookieSession.AccessToken}";
        using var read = CreateSessionRequest(HttpMethod.Get, "profile", cookies);
        read.Headers.Authorization = new("Bearer", headerSession.AccessToken);
        using var readResponse = await client.SendAsync(read);
        readResponse.EnsureSuccessStatusCode();
        var profile = await readResponse.Content.ReadFromJsonAsync<EmployeeProfileResponse>();
        Assert.Equal(cookieEmployee, Assert.IsType<EmployeeProfileResponse>(profile).Id);
        Assert.NotEqual(headerEmployee, profile.Id);

        using var update = CreateSessionRequest(HttpMethod.Put, "profile", cookies);
        update.Headers.Authorization = new("Bearer", headerSession.AccessToken);
        update.Content = JsonContent.Create(new { fullName = "Different Name", phone = "0901234567" });
        using var updateResponse = await client.SendAsync(update);
        Assert.Equal(HttpStatusCode.Forbidden, updateResponse.StatusCode);
        var error = await updateResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(CsrfProtectionMiddleware.CsrfRejectedCode, error.GetProperty("code").GetString());
    }

    [Theory]
    [InlineData(null, "profile")]
    [InlineData(null, "session")]
    [InlineData("cloudbook_access=", "profile")]
    [InlineData("cloudbook_access=invalid", "profile")]
    public async Task Protected_endpoints_never_use_header_credentials(string? cookies, string path)
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var session = await LoginAsync(CreateService(db));
        await using var app = await StartAuthPipelineAsync();
        using var client = new HttpClient(new HttpClientHandler { UseCookies = false }) { BaseAddress = new Uri(app.Urls.Single()) };
        using var request = CreateSessionRequest(HttpMethod.Get, path, cookies);
        request.Headers.Authorization = new("Bearer", session.AccessToken);
        using var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Empty(response.Headers.WwwAuthenticate);
    }

    private static async Task AssertIncompleteLogoutAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.All(ReadAuthCookies(response), entry => Assert.Contains("expires=Thu, 01 Jan 1970", entry, StringComparison.OrdinalIgnoreCase));
        var body = await response.Content.ReadFromJsonAsync<LogoutIncompleteResponse>();
        Assert.NotNull(body);
        Assert.Equal("LOGOUT_REVOCATION_INCOMPLETE", body.Code);
        Assert.True(body.CookiesCleared);
        Assert.False(body.RevocationCompleted);
    }

    private static HttpRequestMessage CreateSessionRequest(HttpMethod method, string path, string? cookies,
        string? csrf = null, string? origin = AllowedOrigin)
    {
        var request = new HttpRequestMessage(method, $"/api/auth/{path}");
        if (origin is not null) request.Headers.Add("Origin", origin);
        if (cookies is not null) request.Headers.Add("Cookie", cookies);
        if (csrf is not null) request.Headers.Add(new AuthCookieSettings().CsrfHeaderName, csrf);
        return request;
    }

    // Component coverage uses EF InMemory by default and fake Redis. The verify-cloudbook API and
    // browser suites, plus the CLOUDBOOK_AUTH_TEST_POSTGRES checks, form the real-store gate.
    private async Task<WebApplication> StartAuthPipelineAsync(DbContextOptions<AppDbContext>? databaseOptions = null)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Services.AddProblemDetails();
        builder.Services.AddExceptionHandler<ApiHandlerException>();
        builder.Services.AddScoped(_ => new AppDbContext(databaseOptions ?? options));
        builder.Services.AddScoped(services => CreateService(services.GetRequiredService<AppDbContext>()));
        var settings = new AuthCookieSettings();
        builder.Services.AddSingleton(settings);
        builder.Services.AddSingleton<AuthCookieService>();
        builder.Services.AddSingleton(tokenStore);
        builder.Services.AddSingleton(csrfService);
        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddScoped<AccessTokenValidation>();
        builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(jwt =>
        {
            jwt.MapInboundClaims = false;
            jwt.TokenValidationParameters = new TokenValidationParameters
            {
                ValidateIssuerSigningKey = true,
                IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(AccessSecret)),
                ValidIssuer = configuration["ApiSettings:Issuer"],
                ValidAudience = configuration["ApiSettings:Audience"],
                ClockSkew = TimeSpan.Zero,
            };
            jwt.Events = new JwtBearerEvents
            {
                OnMessageReceived = context => AuthTokenSelector.HandleMessageReceived(context, settings.AccessCookieName),
                OnChallenge = AuthTokenSelector.HandleChallenge,
                OnTokenValidated = context => context.HttpContext.RequestServices
                    .GetRequiredService<AccessTokenValidation>().ValidateAsync(context),
            };
        });
        builder.Services.AddAuthorization();
        builder.Services.AddControllers().AddApplicationPart(typeof(AuthController).Assembly);
        var app = builder.Build();
        app.UseExceptionHandler();
        app.UseMiddleware<UnsafeOriginValidationMiddleware>();
        app.UseAuthentication();
        app.UseMiddleware<CsrfProtectionMiddleware>();
        app.UseAuthorization();
        app.MapControllers();
        await app.StartAsync();
        return app;
    }

    private static async Task<HttpResponseMessage> PostRefreshAsync(HttpClient client, string? cookie, string csrf)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/refresh");
        if (cookie is not null) request.Headers.Add("Cookie", cookie);
        request.Headers.Add(new AuthCookieSettings().CsrfHeaderName, csrf);
        return await client.SendAsync(request);
    }

    private static string[] ReadAuthCookies(HttpResponseMessage response)
    {
        var settings = new AuthCookieSettings();
        var cookies = response.Headers.GetValues("Set-Cookie").ToArray();
        Assert.Equal(2, cookies.Length);
        Assert.Contains(cookies, cookie => cookie.StartsWith($"{settings.AccessCookieName}=", StringComparison.Ordinal));
        Assert.Contains(cookies, cookie => cookie.StartsWith($"{settings.RefreshCookieName}=", StringComparison.Ordinal));
        return cookies;
    }

    private static async Task<(string RefreshCookie, string Csrf)> AssertSessionResponseAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(new[] { "csrfToken", "user" }, body.EnumerateObject().Select(property => property.Name).Order());
        Assert.Equal(Email, body.GetProperty("user").GetProperty("email").GetString());
        var csrf = Assert.IsType<string>(body.GetProperty("csrfToken").GetString());
        Assert.NotEmpty(csrf);
        var cookies = ReadAuthCookies(response);
        Assert.All(cookies, cookie => Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase));
        var refreshCookie = cookies.Single(cookie => cookie.StartsWith($"{new AuthCookieSettings().RefreshCookieName}=", StringComparison.Ordinal));
        return (refreshCookie.Split(';', 2)[0], csrf);
    }

    [Fact]
    public async Task Authenticated_profile_requests_record_activity_at_most_once_per_minute()
    {
        var employeeId = await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var service = CreateService(db);
        var login = await LoginAsync(service);
        var accessJti = ReadJwt(login.AccessToken).Id;
        var clock = new TestTimeProvider(DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).UtcDateTime);
        var initialActivity = clock.UtcNow.AddMinutes(-2);
        var device = await db.EmployeeSessions.SingleAsync(item => item.AccessJti == accessJti);
        device.LastActiveAt = initialActivity;
        await db.SaveChangesAsync();

        Assert.Null((await ValidateAccessAsync(login.AccessToken, clock))?.Failure);
        Assert.Equal(clock.UtcNow, (await GetDeviceAsync(db, login)).LastActiveAt);

        var firstActivity = clock.UtcNow;
        clock.UtcNow = firstActivity.AddSeconds(59);
        Assert.Null((await ValidateAccessAsync(login.AccessToken, clock))?.Failure);
        await service.GetBrowserSessionAsync(accessJti, employeeId);
        Assert.Equal(firstActivity, (await GetDeviceAsync(db, login)).LastActiveAt);

        clock.UtcNow = firstActivity.AddMinutes(1);
        Assert.Null((await ValidateAccessAsync(login.AccessToken, clock))?.Failure);
        Assert.Equal(clock.UtcNow, (await GetDeviceAsync(db, login)).LastActiveAt);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Revoked_or_expired_device_sessions_are_rejected_without_recording_activity(bool revoked)
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var login = await LoginAsync(CreateService(db));
        var accessJti = ReadJwt(login.AccessToken).Id;
        var now = DateTime.UtcNow;
        var device = await db.EmployeeSessions.SingleAsync(item => item.AccessJti == accessJti);
        device.LastActiveAt = now.AddMinutes(-2);
        if (revoked)
            device.RevokedAt = now.AddMinutes(-1);
        else
            device.ExpiresAt = now.AddMinutes(-1);
        await db.SaveChangesAsync();
        var originalActivity = (await GetDeviceAsync(db, login)).LastActiveAt;

        Assert.True(await tokenStore.IsActiveAsync(accessJti, TokenType.ACCESS));
        Assert.Equal("Session has been revoked or is invalid.",
            (await ValidateAccessAsync(login.AccessToken, new TestTimeProvider(now)))?.Failure?.Message);
        Assert.Equal(originalActivity, (await GetDeviceAsync(db, login)).LastActiveAt);
    }

    [Fact]
    public async Task Change_password_preserves_current_session_and_revokes_other_tracked_sessions()
    {
        var employeeId = await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var service = CreateService(db);
        var current = await LoginAsync(service);
        var other = await LoginAsync(service);

        await service.ChangePasswordAsync(employeeId, ReadJwt(current.AccessToken).Id, ChangeRequest(NewPassword));

        await using var persisted = new AppDbContext(options);
        Assert.Null((await GetDeviceAsync(persisted, current)).RevokedAt);
        Assert.NotNull((await GetDeviceAsync(persisted, other)).RevokedAt);
        Assert.Null((await ValidateAccessAsync(current.AccessToken))?.Failure);
        Assert.NotNull((await ValidateAccessAsync(other.AccessToken))?.Failure);
        Assert.All(SessionKeys(current), key => Assert.True(redis.Values.ContainsKey(key)));
        Assert.All(SessionKeys(other), key => Assert.False(redis.Values.ContainsKey(key)));
        Assert.True(PasswordPolicy.Verify(NewPassword, (await persisted.Employees.SingleAsync()).Password));
        Assert.Equal("CHANGE_PASSWORD", (await persisted.AuditLogs.SingleAsync()).Action);
    }

    [Fact]
    public async Task Reset_delivery_failure_clears_its_hash_and_returns_same_204_as_unknown_email()
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var controller = CreateController(db);
        string? hashAtDelivery = null;
        email.DeliverReset = async _ =>
        {
            hashAtDelivery = await GetResetHashAsync();
            throw new InvalidOperationException("SMTP rejected the message.");
        };

        Assert.IsType<NoContentResult>(await controller.RequestPasswordReset(ResetRequest()));
        Assert.IsType<NoContentResult>(await controller.RequestPasswordReset(ResetRequest("unknown@example.test")));
        Assert.Equal(1, email.ResetAttempts);
        Assert.NotNull(hashAtDelivery);
        Assert.Null(await GetResetHashAsync());
    }

    [Fact]
    public async Task Older_failed_reset_delivery_does_not_clear_newer_successful_reset_link()
    {
        await SeedEmployeeAsync();
        await using var olderDb = new AppDbContext(options);
        var olderController = CreateController(olderDb);
        string? olderHash = null;
        string? newerToken = null;
        string? newerHash = null;
        IActionResult? newerResponse = null;
        email.DeliverReset = async _ =>
        {
            olderHash = await GetResetHashAsync();
            email.DeliverReset = token =>
            {
                newerToken = token;
                return Task.CompletedTask;
            };
            await using var newerDb = new AppDbContext(options);
            newerResponse = await CreateController(newerDb).RequestPasswordReset(ResetRequest());
            newerHash = await GetResetHashAsync();
            throw new InvalidOperationException("Older SMTP delivery failed.");
        };

        Assert.IsType<NoContentResult>(await olderController.RequestPasswordReset(ResetRequest()));
        Assert.IsType<NoContentResult>(newerResponse);
        Assert.Equal(2, email.ResetAttempts);
        Assert.NotNull(olderHash);
        Assert.NotNull(newerHash);
        Assert.NotEqual(olderHash, newerHash);
        Assert.Equal(newerHash, await GetResetHashAsync());
        Assert.NotNull(newerToken);
        await using var resetDb = new AppDbContext(options);
        await CreateService(resetDb).ResetPassword(new ResetPasswordRequest { Token = newerToken, NewPassword = NewPassword });
        Assert.Null(await GetResetHashAsync());
    }

    [Fact]
    public async Task Reset_cleanup_database_failure_still_returns_204()
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var controller = CreateController(db);
        email.DeliverReset = _ =>
        {
            resetCleanupFailure.Induce = true;
            throw new InvalidOperationException("SMTP rejected the message.");
        };

        Assert.IsType<NoContentResult>(await controller.RequestPasswordReset(ResetRequest()));
        Assert.IsType<NoContentResult>(await controller.RequestPasswordReset(ResetRequest("unknown@example.test")));
        Assert.Equal(1, resetCleanupFailure.Attempts);
        Assert.NotNull(await GetResetHashAsync());
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(2)]
    public async Task Revocation_commits_and_retries_each_failed_redis_delete_independently(int failedKeyIndex)
    {
        var employeeId = await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var service = CreateService(db);
        var current = await LoginAsync(service);
        var other = await LoginAsync(service);
        var deviceId = (await GetDeviceAsync(db, other)).Id;
        var currentAccessJti = ReadJwt(current.AccessToken).Id;
        var keys = SessionKeys(other);
        redis.FailNextDeleteOf.Add(keys[failedKeyIndex]);

        await service.RevokeSessionAsync(employeeId, currentAccessJti, deviceId);

        await using var persisted = new AppDbContext(options);
        var revokedAt = (await GetDeviceAsync(persisted, other)).RevokedAt;
        Assert.NotNull(revokedAt);
        Assert.Null((await GetDeviceAsync(persisted, current)).RevokedAt);
        Assert.Equal([keys[failedKeyIndex]], keys.Where(redis.Values.ContainsKey));
        Assert.NotNull((await ValidateAccessAsync(other.AccessToken))?.Failure);

        await CreateService(persisted).RevokeSessionAsync(employeeId, currentAccessJti, deviceId);

        Assert.All(keys, key => Assert.False(redis.Values.ContainsKey(key)));
        Assert.Equal(revokedAt, (await GetDeviceAsync(persisted, other)).RevokedAt);
        Assert.Equal("REVOKE_SESSION", (await persisted.AuditLogs.SingleAsync()).Action);
    }

    [Fact]
    public async Task Bulk_revocation_cleans_later_sessions_after_a_redis_failure()
    {
        var employeeId = await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var service = CreateService(db);
        var current = await LoginAsync(service);
        var other = await LoginAsync(service);
        var another = await LoginAsync(service);
        var otherKeys = SessionKeys(other);
        var anotherKeys = SessionKeys(another);
        redis.FailNextDeleteOf.UnionWith([otherKeys[0], anotherKeys[0]]);

        await service.RevokeOtherSessionsAsync(employeeId, ReadJwt(current.AccessToken).Id);

        var remainingKey = Assert.Single(otherKeys.Concat(anotherKeys), redis.Values.ContainsKey);
        Assert.Contains(remainingKey, new[] { otherKeys[0], anotherKeys[0] });
        Assert.Equal(2, await db.EmployeeSessions.CountAsync(device => device.RevokedAt != null));
    }

    [Fact]
    public async Task Rotation_deletes_old_refresh_and_csrf_keys_when_old_access_key_has_expired()
    {
        await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var service = CreateService(db);
        var original = await LoginAsync(service);
        var originalDevice = (await GetDeviceAsync(db, original)).Id;
        var keys = SessionKeys(original);
        Assert.True(redis.Values.Remove(keys[0]));
        Assert.True(redis.Values.ContainsKey(keys[1]));

        var rotated = await service.Refresh(original.RefreshToken, original.CsrfToken, UserAgent);

        Assert.All(keys, key => Assert.False(redis.Values.ContainsKey(key)));
        Assert.All(SessionKeys(rotated), key => Assert.True(redis.Values.ContainsKey(key)));
        await using var persisted = new AppDbContext(options);
        var device = Assert.Single(await persisted.EmployeeSessions.ToListAsync());
        Assert.Equal(originalDevice, device.Id);
        Assert.Equal(ReadJwt(rotated.RefreshToken).Id, device.RefreshJti);
        Assert.NotEqual(ReadJwt(original.RefreshToken).Id, device.RefreshJti);
        Assert.Null((await ValidateAccessAsync(rotated.AccessToken))?.Failure);
    }

    [Fact]
    public void Password_policy_bounds_rune_count_and_utf16_length()
    {
        var emoji = string.Concat(Enumerable.Repeat("\U0001F600", 125));
        var valid = $"{emoji}A1!";
        Assert.Equal(253, valid.Length);
        PasswordPolicy.Validate(valid);
        Assert.Throws<BadRequestException>(() => PasswordPolicy.Validate(valid + "x"));
        Assert.Throws<BadRequestException>(() => PasswordPolicy.Validate("A1!" + new string('x', 100_000)));
    }

    [Fact]
    public void Password_policy_rejects_oversized_input_without_input_sized_allocations()
    {
        var oversized = "A1!" + new string('x', 100_000);
        Assert.Throws<BadRequestException>(() => PasswordPolicy.Validate(oversized));

        var allocatedBefore = GC.GetAllocatedBytesForCurrentThread();
        var error = Assert.Throws<BadRequestException>(() => PasswordPolicy.Validate(oversized));
        var allocatedBytes = GC.GetAllocatedBytesForCurrentThread() - allocatedBefore;

        Assert.Equal("Password must be 12 to 128 characters and include an uppercase letter, a digit, and a special character.", error.Message);
        Assert.True(allocatedBytes < 65_536, $"Rejecting an oversized password allocated {allocatedBytes:N0} bytes.");
    }

    [Fact]
    public void Password_policy_skips_bcrypt_for_empty_or_oversized_input()
    {
        const string invalidHash = "not-a-bcrypt-hash";
        Assert.False(PasswordPolicy.Verify(string.Empty, invalidHash));
        Assert.False(PasswordPolicy.Verify(new string('a', PasswordPolicy.MaxUtf16Length + 1), invalidHash));
        Assert.False(PasswordPolicy.Verify(CurrentPassword, string.Empty));
    }

    [Theory]
    [InlineData(512, true)]
    [InlineData(513, false)]
    public void Password_request_dtos_enforce_the_model_length_limit(int length, bool accepted)
    {
        var password = "A1!" + new string('x', length - 3);
        var requests = new (object Request, string Member)[]
        {
            (RegisterEmail(Email, password), nameof(RegisterRequest.Password)),
            (ChangeRequest(password), nameof(ChangePasswordRequest.NewPassword)),
            (new ResetPasswordRequest { Token = "reset-token", NewPassword = password }, nameof(ResetPasswordRequest.NewPassword)),
        };
        foreach (var (request, member) in requests)
        {
            var errors = new List<ValidationResult>();
            Assert.Equal(accepted, Validator.TryValidateObject(request, new ValidationContext(request), errors, validateAllProperties: true));
            if (!accepted) Assert.Equal(member, Assert.Single(Assert.Single(errors).MemberNames));
        }
    }

    public static TheoryData<string, bool> UnicodePasswords => new()
    {
        { "Aabcdefghij1\u0085", false },
        { "Aabcdefghij1\uFEFF", true },
        { "\U0001D400abcdefghi1!", true },
        { "\U0001D400abcdefghij1", false },
        { "\U0001D400abcdefgh1!", false },
        { $"\U0001D400{new string('a', 125)}1!", true },
        { "abcdefghij\U000104281!", false },
    };

    [Theory]
    [MemberData(nameof(UnicodePasswords))]
    public async Task Unicode_policy_is_consistent_across_register_reset_and_change(string password, bool accepted)
    {
        var employeeId = await SeedEmployeeAsync();
        await using var db = new AppDbContext(options);
        var service = CreateService(db);
        var current = await LoginAsync(service);
        var accessJti = ReadJwt(current.AccessToken).Id;
        var register = new RegisterRequest { Email = "new@example.test", FullName = "New Employee", Phone = "0901234567", Password = password };
        var change = ChangeRequest(password);
        await service.RequestPasswordReset(ResetRequest());
        var reset = new ResetPasswordRequest { Token = Assert.IsType<string>(email.LastResetToken), NewPassword = password };
        Assert.All(new object[] { register, change, reset }, request =>
            Assert.True(Validator.TryValidateObject(request, new ValidationContext(request), null, validateAllProperties: true)));

        if (accepted)
        {
            PasswordPolicy.Validate(password);
            await service.Register(register);
            await service.ChangePasswordAsync(employeeId, accessJti, change);
            await service.RequestPasswordReset(ResetRequest());
            await service.ResetPassword(new ResetPasswordRequest { Token = Assert.IsType<string>(email.LastResetToken), NewPassword = password });
            Assert.True(PasswordPolicy.Verify(password, (await db.Employees.SingleAsync(item => item.Email == register.Email)).Password));
            Assert.True(PasswordPolicy.Verify(password, (await db.Employees.SingleAsync(item => item.Id == employeeId)).Password));
        }
        else
        {
            var policyError = Assert.Throws<BadRequestException>(() => PasswordPolicy.Validate(password));
            var registerError = await Assert.ThrowsAsync<BadRequestException>(() => service.Register(register));
            var resetError = await Assert.ThrowsAsync<BadRequestException>(() => service.ResetPassword(reset));
            var changeError = await Assert.ThrowsAsync<BadRequestException>(() => service.ChangePasswordAsync(employeeId, accessJti, change));
            Assert.All(new[] { registerError, resetError, changeError }, error => Assert.Equal(policyError.Message, error.Message));
            Assert.Equal(CurrentPasswordHash, (await db.Employees.SingleAsync()).Password);
        }
    }

    private static ChangePasswordRequest ChangeRequest(string password) =>
        new() { CurrentPassword = CurrentPassword, NewPassword = password };

    private static ForgotPasswordRequest ResetRequest(string address = Email) => new() { Email = address };

    private static RegisterRequest RegisterEmail(string address, string password = NewPassword) =>
        new() { Email = address, FullName = "  New Employee  ", Phone = "0901234567", Password = password };

    private static Task<BrowserAuthenticationSession> LoginAsync(AuthService service) =>
        service.Login(new LoginRequest(Email, CurrentPassword), UserAgent);

    private static JwtSecurityToken ReadJwt(string token) => new JwtSecurityTokenHandler().ReadJwtToken(token);

    private static string[] SessionKeys(BrowserAuthenticationSession session)
    {
        var accessJti = ReadJwt(session.AccessToken).Id;
        return [RedisKeyManager.ForToken(TokenType.ACCESS, accessJti),
            RedisKeyManager.ForToken(TokenType.REFRESH, ReadJwt(session.RefreshToken).Id), RedisKeyManager.ForCsrf(accessJti)];
    }

    private static Task<EmployeeSessionModel> GetDeviceAsync(AppDbContext db, BrowserAuthenticationSession session)
    {
        var accessJti = ReadJwt(session.AccessToken).Id;
        return db.EmployeeSessions.AsNoTracking().SingleAsync(item => item.AccessJti == accessJti);
    }

    private async Task<Guid> SeedEmployeeAsync(EmployeeStatus status = EmployeeStatus.ACTIVE, string address = Email, bool addRole = true)
    {
        await using var db = new AppDbContext(options);
        var employee = new EmployeeModel
        {
            Email = address, FullName = "Test Employee", Phone = "0901234567", Password = CurrentPasswordHash,
            Role = addRole ? new RoleModel { RoleName = RoleName.CASHIER } : await db.Roles.SingleAsync(), Status = status,
        };
        db.Employees.Add(employee);
        await db.SaveChangesAsync();
        return employee.Id;
    }

    private async Task<string?> GetResetHashAsync()
    {
        await using var db = new AppDbContext(options);
        return await db.Employees.Where(item => item.Email == Email).Select(item => item.PasswordResetTokenHash).SingleAsync();
    }

    private AuthService CreateService(AppDbContext db)
    {
        var audit = new AuditLogService(db);
        var cloudinary = new CloudinaryService(Options.Create(new CloudinarySettings
        {
            CloudName = "test", ApiKey = "test", ApiSecret = "test",
        }));
        return new AuthService(db, tokenService, new SettingService(configuration), email, tokenStore, csrfService, audit,
            new UploadIntentService(db, cloudinary, audit), cloudinary, configuration, redisService);
    }

    private AuthController CreateController(AppDbContext db, IPAddress? clientIp = null)
    {
        var settings = new AuthCookieSettings();
        var httpContext = new DefaultHttpContext();
        httpContext.Connection.RemoteIpAddress = clientIp;
        return new AuthController(CreateService(db), new AuthCookieService(settings), settings)
        {
            ControllerContext = new ControllerContext { HttpContext = httpContext },
        };
    }

    private async Task<string> IssueLiveAccessAsync()
    {
        var employeeId = Guid.NewGuid();
        var access = tokenService.GenerateToken(employeeId, TokenType.ACCESS, [new Claim("role", nameof(RoleName.CASHIER))]);
        await tokenStore.StoreLoginAsync(access, tokenService.GenerateToken(employeeId, TokenType.REFRESH));
        return access;
    }

    private static DbContextOptions<AppDbContext> CreateUnavailableDatabaseOptions(Exception outage, Action? beforeThrow = null) =>
        new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql("Host=127.0.0.1;Database=intercepted;Username=intercepted;Pooling=false")
            .AddInterceptors(new RejectConnection(outage, beforeThrow)).Options;

    private async Task<AuthenticateResult?> ValidateAccessAsync(string accessToken, TimeProvider? clock = null,
        DbContextOptions<AppDbContext>? databaseOptions = null, CancellationToken cancellationToken = default)
    {
        await using var db = new AppDbContext(databaseOptions ?? options);
        await using var services = new ServiceCollection().AddSingleton(db).AddSingleton(tokenStore).BuildServiceProvider();
        var scheme = new AuthenticationScheme(JwtBearerDefaults.AuthenticationScheme, null, typeof(JwtBearerHandler));
        var httpContext = new DefaultHttpContext { RequestServices = services, RequestAborted = cancellationToken };
        httpContext.Request.Method = HttpMethods.Get;
        httpContext.Request.Path = "/api/auth/profile";
        var context = new TokenValidatedContext(httpContext, scheme, new JwtBearerOptions())
        {
            Principal = new ClaimsPrincipal(new ClaimsIdentity(ReadJwt(accessToken).Claims, scheme.Name)),
        };
        var validation = new AccessTokenValidation(clock ?? TimeProvider.System, NullLogger<AccessTokenValidation>.Instance);
        await validation.ValidateAsync(context);
        return context.Result;
    }

    private sealed class TestTimeProvider(DateTime utcNow) : TimeProvider
    {
        public DateTime UtcNow { get; set; } = utcNow;

        public override DateTimeOffset GetUtcNow() => UtcNow;
    }

    private sealed class FakeEmail() : EmailService(Options.Create(new EmailSettings()), NullLogger<EmailService>.Instance)
    {
        public Func<string, Task> DeliverReset { get; set; } = _ => Task.CompletedTask;
        public int ResetAttempts { get; private set; }
        public int VerificationAttempts { get; private set; }
        public string? LastResetToken { get; private set; }

        public override Task SendPasswordResetEmailAsync(string recipientEmail, string recipientName, string token,
            CancellationToken cancellationToken = default)
        {
            ResetAttempts++;
            LastResetToken = token;
            return DeliverReset(token);
        }

        public override Task SendAccountVerificationEmailAsync(string recipientEmail, string recipientName, string token,
            CancellationToken cancellationToken = default)
        {
            VerificationAttempts++;
            return Task.CompletedTask;
        }
    }

    private sealed class FakeRedis : HttpMessageHandler
    {
        public Dictionary<string, string> Values { get; } = [];
        public HashSet<string> FailNextDeleteOf { get; } = [];
        public Dictionary<string, (long Count, DateTimeOffset ExpiresAt)> CounterValues { get; } = [];
        public DateTimeOffset UtcNow { get; set; } = DateTimeOffset.UnixEpoch;
        public Exception? ExistsFailure { get; set; }
        public (string Command, string KeyPrefix, Exception Error)? CommandFailure { get; set; }
        public Action? BeforeExists { get; set; }
        public Exception? IncrementFailure { get; set; }
        public int IncrementAttempts { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var command = await request.Content!.ReadFromJsonAsync<string[]>(cancellationToken) ?? throw new InvalidOperationException();
            var key = command[1];
            if (CommandFailure is { } failure && command[0] == failure.Command && key.StartsWith(failure.KeyPrefix, StringComparison.Ordinal))
                throw failure.Error;
            if (command[0] == "EXISTS" && ExistsFailure is { } existsFailure)
            {
                BeforeExists?.Invoke();
                throw existsFailure;
            }
            if (command[0] == "DEL" && command.Skip(1).Any(FailNextDeleteOf.Contains))
            {
                FailNextDeleteOf.Clear();
                return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
            }

            object? result = command[0] switch
            {
                "GET" => Values.GetValueOrDefault(key),
                "SET" => Store(key, command[2]),
                "EXISTS" => Values.ContainsKey(key) ? 1 : 0,
                "DEL" => command.Skip(1).Count(Values.Remove),
                "EVAL" => IncrementCounter(command),
                _ => throw new InvalidOperationException($"Unexpected Redis command: {command[0]}"),
            };
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(new { result }) };
        }

        private long IncrementCounter(string[] command)
        {
            IncrementAttempts++;
            if (IncrementFailure is { } incrementFailure)
                throw incrementFailure;
            Assert.Contains("'INCR'", command[1]);
            Assert.Contains("'PEXPIRE'", command[1]);
            Assert.Equal("1", command[2]);
            var key = command[3];
            var counter = CounterValues.GetValueOrDefault(key);
            if (counter.ExpiresAt <= UtcNow)
                counter = (0, UtcNow.AddMilliseconds(double.Parse(command[4], CultureInfo.InvariantCulture)));
            counter.Count++;
            CounterValues[key] = counter;
            return counter.Count;
        }

        private string Store(string key, string value)
        {
            Values[key] = value;
            return "OK";
        }
    }

    private sealed class PostgresFactAttribute : FactAttribute
    {
        public PostgresFactAttribute()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(PostgresConnectionVariable)))
                Skip = $"Set {PostgresConnectionVariable} to run this PostgreSQL test.";
        }
    }

    private sealed class RejectEmployeeLookup : DbCommandInterceptor
    {
        public int CompletedSessionReads { get; private set; }
        public int FailedEmployeeReads { get; private set; }

        public override ValueTask<DbDataReader> ReaderExecutedAsync(DbCommand command, CommandExecutedEventData eventData,
            DbDataReader result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("FROM employee_sessions AS ", StringComparison.Ordinal))
                CompletedSessionReads++;
            return ValueTask.FromResult(result);
        }

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command,
            CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("FROM employee AS ", StringComparison.Ordinal))
            {
                FailedEmployeeReads++;
                throw new NpgsqlException("Simulated employee lookup outage.", new TimeoutException());
            }
            return ValueTask.FromResult(result);
        }
    }

    private sealed class RejectConnection(Exception outage, Action? beforeThrow) : DbConnectionInterceptor
    {
        public override ValueTask<InterceptionResult> ConnectionOpeningAsync(DbConnection connection,
            ConnectionEventData eventData, InterceptionResult result, CancellationToken cancellationToken = default)
        {
            beforeThrow?.Invoke();
            return ValueTask.FromException<InterceptionResult>(outage);
        }
    }

    private sealed class ResetCleanupFailure
    {
        public bool Induce { get; set; }
        public int Attempts { get; private set; }

        public void ThrowIfInduced()
        {
            if (!Induce)
                return;
            Attempts++;
            throw new DbUpdateException("Unexpected storage failure during cleanup.");
        }
    }

    private sealed class RejectCleanupSave(ResetCleanupFailure failure) : SaveChangesInterceptor
    {
        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            failure.ThrowIfInduced();
            return ValueTask.FromResult(result);
        }
    }

    private sealed class RejectCleanupCommand(ResetCleanupFailure failure) : DbCommandInterceptor
    {
        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(DbCommand command, CommandEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (eventData.CommandSource == CommandSource.ExecuteUpdate)
                failure.ThrowIfInduced();
            return ValueTask.FromResult(result);
        }
    }
}
