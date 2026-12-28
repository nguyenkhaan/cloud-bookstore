using backend.src.Configurations;
using backend.src.Exceptions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.ApiExplorer;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.OpenApi;
using Xunit;

namespace backend.Tests.Configurations;

public sealed class AuthTokenSelectorTests
{
    private static readonly AuthCookieSettings Settings = new();
    private static readonly AuthenticationScheme Scheme = new(JwtBearerDefaults.AuthenticationScheme, null, typeof(JwtBearerHandler));

    [Theory]
    [InlineData(null, false, null)]
    [InlineData("cloudbook_access=", true, null)]
    [InlineData("cloudbook_access=cookie-token", true, "cookie-token")]
    public async Task Selection_and_message_event_use_only_the_access_cookie(string? cookie, bool present, string? token)
    {
        var httpContext = new DefaultHttpContext();
        if (cookie is not null) httpContext.Request.Headers.Cookie = cookie;
        httpContext.Request.Headers.Authorization = "Bearer ignored";

        var selection = AuthTokenSelector.Select(httpContext.Request, Settings.AccessCookieName);
        Assert.Equal(present, selection.AccessCookiePresent);
        if (token is null) Assert.True(string.IsNullOrWhiteSpace(selection.Token));
        else Assert.Equal(token, selection.Token);

        var context = new MessageReceivedContext(httpContext, Scheme, new JwtBearerOptions());
        await AuthTokenSelector.HandleMessageReceived(context, Settings.AccessCookieName);
        Assert.Equal(token, context.Token);
        Assert.Equal(token is not null, httpContext.Items.ContainsKey(AuthTokenSelector.CookieAuthenticationItem));
        if (token is not null) Assert.Null(context.Result);
        else if (present) Assert.Equal("Access cookie is invalid.", context.Result?.Failure?.Message);
        else Assert.True(context.Result?.None);
    }

    [Fact]
    public async Task Challenge_and_unauthorized_exception_do_not_advertise_bearer()
    {
        var context = new JwtBearerChallengeContext(new DefaultHttpContext(), Scheme, new JwtBearerOptions(), new AuthenticationProperties());
        await AuthTokenSelector.HandleChallenge(context);
        Assert.True(context.Handled);
        Assert.Equal(StatusCodes.Status401Unauthorized, context.Response.StatusCode);
        Assert.False(context.Response.Headers.ContainsKey("WWW-Authenticate"));

        var httpContext = new DefaultHttpContext();
        var exceptionHandler = new ApiHandlerException(NullLogger<ApiHandlerException>.Instance);
        Assert.True(await exceptionHandler.TryHandleAsync(httpContext, new UnauthorizedException("Unauthorized"), CancellationToken.None));
        Assert.Equal(StatusCodes.Status401Unauthorized, httpContext.Response.StatusCode);
        Assert.False(httpContext.Response.Headers.ContainsKey("WWW-Authenticate"));
    }

    [Theory]
    [InlineData("GET", false, false, false)]
    [InlineData("POST", false, false, true)]
    [InlineData("PUT", false, false, true)]
    [InlineData("PATCH", false, false, true)]
    [InlineData("DELETE", false, false, true)]
    [InlineData("PUT", true, false, false)]
    [InlineData("POST", false, true, true)]
    public async Task OpenApi_declares_one_cookie_requirement_with_csrf_for_unsafe_actions(
        string method, bool anonymous, bool degradedLogout, bool requiresCsrf)
    {
        using var services = new ServiceCollection().BuildServiceProvider();
        var document = new OpenApiDocument();
        await new CookieSecuritySchemeTransformer(Settings).TransformAsync(document, new OpenApiDocumentTransformerContext
        {
            DocumentName = "v1",
            ApplicationServices = services,
            DescriptionGroups = [],
        }, CancellationToken.None);
        var schemes = Assert.IsAssignableFrom<IDictionary<string, IOpenApiSecurityScheme>>(document.Components?.SecuritySchemes);
        Assert.Equal(2, schemes.Count);
        Assert.Equal(ParameterLocation.Cookie, schemes["CookieAuth"].In);
        Assert.Equal(Settings.AccessCookieName, schemes["CookieAuth"].Name);
        Assert.Equal(ParameterLocation.Header, schemes["CsrfToken"].In);
        Assert.Equal(Settings.CsrfHeaderName, schemes["CsrfToken"].Name);

        IList<object> metadata = degradedLogout ? [new DegradedLogoutEndpointAttribute()] : [new AuthorizeAttribute()];
        if (anonymous) metadata.Add(new AllowAnonymousAttribute());
        var operation = new OpenApiOperation();
        var context = new OpenApiOperationTransformerContext
        {
            Description = new ApiDescription
            {
                HttpMethod = method,
                ActionDescriptor = new ActionDescriptor { EndpointMetadata = metadata },
            },
            DocumentName = "v1",
            ApplicationServices = services,
            Document = document,
        };
        await new CookieSecurityOperation().TransformAsync(operation, context, CancellationToken.None);
        if (anonymous)
        {
            Assert.Empty(operation.Security!);
            return;
        }

        var requirement = Assert.Single(operation.Security!);
        Assert.Equal(requiresCsrf ? ["CookieAuth", "CsrfToken"] : new[] { "CookieAuth" },
            requirement.Keys.Select(key => key.Reference.Id).OrderBy(id => id).ToArray());
    }
}
