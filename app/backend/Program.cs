//dotnet ef migrations add DatabaseSchemaPhase0
//dotnet ef database update
// Run: dotnet watch run 
using backend.src.Data;
using System.Text.Json;
using Microsoft.Extensions.Options;
using backend.src.Exceptions;
using backend.src.Configurations;
using backend.src.Infrastructure;
using backend.src.Infrastructure.BookMetadata;
using backend.src.Infrastructure.PayOs;
using backend.src.Scripts;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using System.Text;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.HttpOverrides;
var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options => options.AddServerHeader = false);
var authCookieSettings = builder.Configuration
    .GetSection(AuthCookieSettings.SectionName)
    .Get<AuthCookieSettings>() ?? new AuthCookieSettings();
var authSecuritySettings = AuthSecuritySettings.FromConfiguration(builder.Configuration);
//System Configuration: Controller, Database, Exception...
builder.Services.AddControllers()
    .AddJsonOptions(options =>
    { //Cau hinh de cho phep nhan enum la chuoi khi gui request. 
        options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter(
            namingPolicy: null,
            allowIntegerValues: false
        ));
    });
// Microsoft.AspNetCore.OpenApi builds schemas from the HTTP JSON options, not the MVC ones above.
// Without this, every enum is documented as an integer although the API only accepts names.
builder.Services.ConfigureHttpJsonOptions(options =>
{
    // Document numeric JSON responses; MVC keeps its existing permissive request-number handling.
    options.SerializerOptions.NumberHandling = JsonNumberHandling.Strict;
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter(
        namingPolicy: null,
        allowIntegerValues: false
    ));
});
//CORS configuration
builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
    {
        policy
            .WithOrigins(authCookieSettings.AllowedOrigins)
            .WithHeaders(
                "Content-Type",
                "Accept",
                authCookieSettings.CsrfHeaderName
            )
            .AllowCredentials()
            .WithMethods(
                "GET",
                "POST",
                "PUT",
                "PATCH",
                "DELETE",
                "OPTIONS"
            );
    });
});
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<ApiHandlerException>();
builder.Services.AddOpenApi(options =>
{
    options.AddDocumentTransformer<CookieSecuritySchemeTransformer>();
    options.AddOperationTransformer<CookieSecurityOperation>();
});

builder.Services
    .AddOptions<AuthSecuritySettings>()
    .BindConfiguration(AuthSecuritySettings.SectionName)
    .ValidateDataAnnotations()
    .ValidateOnStart();
builder.Services
    .AddOptions<AuthCookieSettings>()
    .BindConfiguration(AuthCookieSettings.SectionName)
    .ValidateDataAnnotations()
    .Validate(
        settings => settings.AllowedOrigins.All(origin =>
            Uri.TryCreate(origin, UriKind.Absolute, out var parsedOrigin) &&
            string.Equals(
                parsedOrigin.GetLeftPart(UriPartial.Authority),
                origin.TrimEnd('/'),
                StringComparison.OrdinalIgnoreCase)),
        "AuthCookies:AllowedOrigins must contain absolute origins without a path.")
    .ValidateOnStart();
builder.Services.AddSingleton(authCookieSettings);
builder.Services.AddSingleton(authSecuritySettings);

builder.Services.AddHttpClient<RedisService>();
builder.Services.AddTransient<TokenJtiStore>();
builder.Services.AddScoped<AuthCookieService>();
builder.Services.AddScoped<ICsrfTokenStore, RedisCsrfTokenStore>();
builder.Services.AddScoped<CsrfTokenService>();
builder.Services.AddSingleton(_ => CsrfTokenSigningKey.FromSecret(builder.Configuration["Jwt:AccessSecret:Key"]));
builder.Services
    .AddHealthChecks()
    .AddCheck<RedisReadinessHealthCheck>("redis", tags: ["ready"]);

string connectionString = builder.Configuration["ConnectionStrings:DefaultConnection"] 
    ?? throw new InvalidDataException("Cannot connect to database. Please check your connection string");
Console.WriteLine("Database connection configured.");
//Su dung lambda expression -> Luon return ve 1 KDL, ban chat cua lambda expression chinh la Func<U, V> 
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(
        connectionString
    )
);

//Authorization / Authentication
builder.Services
    .AddAuthentication("Bearer")
    .AddJwtBearer("Bearer", options =>
    {
        options.MapInboundClaims = false;
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,

            ValidIssuer = builder.Configuration["ApiSettings:Issuer"],
            ValidAudience = builder.Configuration["ApiSettings:Audience"],
            ClockSkew = TimeSpan.Zero,

            IssuerSigningKey = new SymmetricSecurityKey(
                Encoding.UTF8.GetBytes(
                    builder.Configuration["Jwt:AccessSecret:Key"]
                    ?? throw new InvalidOperationException("JWT key is missing")
                )
            ),
            RoleClaimType = "role"
        };
        options.Events = new JwtBearerEvents
        {
            OnMessageReceived = context => AuthTokenSelector.HandleMessageReceived(context, authCookieSettings.AccessCookieName),
            OnChallenge = AuthTokenSelector.HandleChallenge,
            OnTokenValidated = context => context.HttpContext.RequestServices
                .GetRequiredService<AccessTokenValidation>().ValidateAsync(context)
        };
    });
builder.Services.AddAuthorization(options => options.AddPolicy(PermissionAttribute.PolicyName,
    policy => policy.RequireAuthenticatedUser().AddRequirements(new PermissionRequirement())));
builder.Services.AddScoped<IAuthorizationHandler, PermissionAuthorizationHandler>();
builder.Services.AddScoped<RolePermissionService>();

builder.Services
    .AddOptions<EmailSettings>()
    .BindConfiguration("Email")
    .ValidateDataAnnotations()
    .Validate(
        settings => Uri.TryCreate(settings.FrontendBaseUrl, UriKind.Absolute, out _),
        "Email:FrontendBaseUrl must be an absolute URL.")
    .ValidateOnStart();

builder.Services
    .AddOptions<CloudinarySettings>()
    .BindConfiguration(CloudinarySettings.SectionName)
    .ValidateDataAnnotations()
    .ValidateOnStart();
builder.Services.AddSingleton<ICloudinaryService, CloudinaryService>();

//Dependency Injection
builder.Services.AddScoped<TokenService>();
builder.Services.AddScoped<SettingService>();
builder.Services.AddScoped<SystemSettingsService>();
builder.Services.AddDataProtection().SetApplicationName("CloudBookstore");
builder.Services.AddScoped<AuthService>();
builder.Services.AddHttpClient(EmailService.ResendHttpClientName, (services, client) =>
    {
        var emailSettings = services.GetRequiredService<IOptions<EmailSettings>>().Value;
        var baseUrl = string.IsNullOrWhiteSpace(emailSettings.ResendBaseUrl)
            ? "https://api.resend.com/"
            : emailSettings.ResendBaseUrl.Trim().TrimEnd('/') + "/";
        client.BaseAddress = new Uri(baseUrl, UriKind.Absolute);
        client.Timeout = TimeSpan.FromSeconds(15);
    })
    .RedactLoggedHeaders(_ => true);
builder.Services.AddScoped<EmailService>();
builder.Services.AddScoped<EmployeeService>();
builder.Services.AddScoped<HrRequestService>();
builder.Services.AddScoped<HrShiftService>();
builder.Services.AddScoped<HrPayrollService>();
builder.Services.AddScoped<HrPayslipService>();
builder.Services.AddScoped<AuditLogService>();
builder.Services.AddScoped<UploadIntentService>();
builder.Services.AddScoped<CategoryService>();
builder.Services.AddScoped<SupplierService>();
builder.Services.AddScoped<StockReceiptService>();
builder.Services.AddScoped<StockOutService>();
builder.Services.AddScoped<InventoryCountService>();
builder.Services.AddScoped<CustomerBuybackService>();
builder.Services.AddScoped<BookSeriesService>();
builder.Services.AddScoped<TitleService>();
builder.Services.AddScoped<EditionService>();
builder.Services.AddMemoryCache();
builder.Services.AddOptions<BookMetadataOptions>()
    .BindConfiguration(BookMetadataOptions.SectionName)
    .Validate(options => Uri.TryCreate(options.GoogleBooksBaseUrl, UriKind.Absolute, out var uri) &&
        uri.Scheme is "https" or "http" && uri.UserInfo.Length == 0 && uri.Query.Length == 0 && uri.Fragment.Length == 0,
        "BookMetadata:GoogleBooksBaseUrl must be an absolute HTTP(S) URL.")
    .Validate(options => Uri.TryCreate(options.OpenLibraryBaseUrl, UriKind.Absolute, out var uri) &&
        uri.Scheme is "https" or "http" && uri.UserInfo.Length == 0 && uri.Query.Length == 0 && uri.Fragment.Length == 0,
        "BookMetadata:OpenLibraryBaseUrl must be an absolute HTTP(S) URL.")
    .Validate(options => options.TimeoutSeconds is >= 1 and <= 30, "BookMetadata:TimeoutSeconds must be between 1 and 30.")
    .Validate(options => options.CacheMinutes is >= 0 and <= 1440, "BookMetadata:CacheMinutes must be between 0 and 1440.")
    .ValidateOnStart();
builder.Services.AddHttpClient<IBookMetadataProviderClient, BookMetadataHttpClient>((services, client) =>
    {
        var options = services.GetRequiredService<IOptions<BookMetadataOptions>>().Value;
        client.Timeout = TimeSpan.FromSeconds(options.TimeoutSeconds);
    })
    .RedactLoggedHeaders(_ => true)
    .RemoveAllLoggers();
builder.Services.AddScoped<BookMetadataLookupService>();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<AccessTokenValidation>();
builder.Services.AddScoped<BookCopyService>();
builder.Services.AddScoped<CustomerService>();
builder.Services.AddScoped<CustomerHistoryService>();
builder.Services.AddScoped<MembershipService>();
builder.Services.AddScoped<RentalService>();
builder.Services.AddScoped<SaleService>();
builder.Services.AddScoped<CashSessionService>();
builder.Services.AddScoped<PaymentService>();
builder.Services.AddOptions<PayOsOptions>().Bind(builder.Configuration.GetSection("PayOS"))
    .Validate(options => Uri.TryCreate(options.BaseUrl, UriKind.Absolute, out var uri) &&
        uri.Scheme is "https" or "http" && uri.UserInfo.Length == 0 && uri.Query.Length == 0 && uri.Fragment.Length == 0,
        "PayOS:BaseUrl must be an absolute HTTP(S) URL.")
    .Validate(options => options.TimeoutSeconds is > 0 and <= 60, "PayOS:TimeoutSeconds must be between 1 and 60.")
    .Validate(options => string.IsNullOrWhiteSpace(options.WebhookUrl) ||
        (Uri.TryCreate(options.WebhookUrl.Trim(), UriKind.Absolute, out var uri) && uri.Scheme is "https" or "http" && uri.UserInfo.Length == 0),
        "PayOS:WebhookUrl must be an absolute HTTP(S) URL without userinfo.")
    .Validate(options => string.IsNullOrWhiteSpace(options.ReturnUrl) ||
        (Uri.TryCreate(options.ReturnUrl.Trim(), UriKind.Absolute, out var uri) && uri.Scheme is "https" or "http" && uri.UserInfo.Length == 0),
        "PayOS:ReturnUrl must be an absolute HTTP(S) URL without userinfo.")
    .Validate(options => string.IsNullOrWhiteSpace(options.CancelUrl) ||
        (Uri.TryCreate(options.CancelUrl.Trim(), UriKind.Absolute, out var uri) && uri.Scheme is "https" or "http" && uri.UserInfo.Length == 0),
        "PayOS:CancelUrl must be an absolute HTTP(S) URL without userinfo.")
    .ValidateOnStart();
builder.Services.AddHttpClient<IPayOsClient, PayOsHttpClient>((services, client) =>
    {
        var options = services.GetRequiredService<IOptions<PayOsOptions>>().Value;
        client.BaseAddress = new Uri(options.BaseUrl.Trim().TrimEnd('/') + "/");
        client.Timeout = TimeSpan.FromSeconds(options.TimeoutSeconds);
    })
    .ConfigurePrimaryHttpMessageHandler(() => PayOsSocketsHandler.Create())
    .RedactLoggedHeaders(_ => true);
builder.Services.AddScoped<InventoryAdjustmentService>();
builder.Services.AddHttpContextAccessor();
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    // Render/cloud proxies sit outside loopback with dynamic IPs; trust the proxy headers they forward.
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();
});
builder.Services.AddScoped<backend.src.Services.ApprovalServices.BuybackApprovalService>();
builder.Services.AddScoped<backend.src.Services.ApprovalServices.DamagePenaltyApprovalService>();
builder.Services.AddScoped<backend.src.Services.ApprovalServices.DisposalReversalApprovalService>();
builder.Services.AddScoped<backend.src.Services.ApprovalServices.ApprovalsOverviewService>();
builder.Services.AddScoped<backend.src.Services.ApprovalServices.ApprovalsInboxService>();
builder.Services.AddScoped<backend.src.Services.ReportServices.ReportsService>();
//Dependency Injection -> builder.Services.AddScoped<AuthService>();
var app = builder.Build();

app.UseForwardedHeaders();
if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
}
app.Use((context, next) =>
{
    context.Response.OnStarting(() =>
    {
        context.Response.Headers.TryAdd("X-Content-Type-Options", "nosniff");
        context.Response.Headers.TryAdd("X-Frame-Options", "DENY");
        context.Response.Headers.TryAdd("Referrer-Policy", "strict-origin-when-cross-origin");
        return Task.CompletedTask;
    });
    return next(context);
});
app.UseExceptionHandler(new ExceptionHandlerOptions
{
    AllowStatusCode404Response = true
});

app.UseCors("AllowFrontend");
app.UseMiddleware<UnsafeOriginValidationMiddleware>();


if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();

    var csrfHeaderName = app.Services
        .GetRequiredService<IOptions<AuthCookieSettings>>()
        .Value.CsrfHeaderName;

    app.UseSwaggerUI(options =>
    {
        options.SwaggerEndpoint(
            "/openapi/v1.json",
            "Cloud Bookstore API v1"
        );

        options.RoutePrefix = "docs";


        options.UseRequestInterceptor(
    $$"""
    (request) => {
        const authorized =
            window.ui?.authSelectors?.authorized()?.toJS?.() ?? {};

        console.log("Swagger authorized:", authorized);

        const csrfToken = authorized["CsrfToken"]?.value;

        console.log("CSRF token found:", Boolean(csrfToken));

        if (csrfToken) {
            request.headers = request.headers || {};
            request.headers[{{JsonSerializer.Serialize(csrfHeaderName)}}] = csrfToken;
        }

        return request;
    }
    """
);



    });
}
if (args.Contains("--seed", StringComparer.OrdinalIgnoreCase))
{
    await Seed.RunAsync(app.Services, app.Environment.ContentRootPath);
    return;
}
if (args.Contains("--migrate", StringComparer.OrdinalIgnoreCase) ||
    app.Configuration.GetValue<bool>("Database:AutoMigrate"))
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await dbContext.Database.MigrateAsync();
    if (args.Contains("--migrate", StringComparer.OrdinalIgnoreCase))
    {
        return;
    }
}
if (app.Configuration.GetValue<bool>("Database:AutoSeed"))
{
    await Seed.RunIfEmptyAsync(app.Services, app.Environment.ContentRootPath);
}
app.UseAuthentication();
app.UseMiddleware<CsrfProtectionMiddleware>();
app.UseAuthorization();
app.MapControllers();
app.MapHealthChecks("/api/health/readiness", new Microsoft.AspNetCore.Diagnostics.HealthChecks.HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("ready")
});

app.Run();
