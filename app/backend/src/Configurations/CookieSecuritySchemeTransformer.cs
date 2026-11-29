using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;

namespace backend.src.Configurations;

internal sealed class CookieSecuritySchemeTransformer(AuthCookieSettings authCookieSettings) : IOpenApiDocumentTransformer
{
    internal const string CookieAuth = "CookieAuth";
    internal const string CsrfToken = "CsrfToken";

    public Task TransformAsync(
        OpenApiDocument document,
        OpenApiDocumentTransformerContext context,
        CancellationToken cancellationToken)
    {
        var components = document.Components ??= new OpenApiComponents();
        components.SecuritySchemes ??=
            new Dictionary<string, IOpenApiSecurityScheme>();

        components.SecuritySchemes[CookieAuth] =
            new OpenApiSecurityScheme
            {
                Type = SecuritySchemeType.ApiKey,
                In = ParameterLocation.Cookie,
                Name = authCookieSettings.AccessCookieName,
                Description = "Browser access cookie; logout also accepts a refresh cookie with valid Origin and CSRF."
            };

        components.SecuritySchemes[CsrfToken] =
            new OpenApiSecurityScheme
            {
                Type = SecuritySchemeType.ApiKey,
                In = ParameterLocation.Header,
                Name = authCookieSettings.CsrfHeaderName,
                Description =
                    "CSRF token returned by login, session, or refresh."
            };

        return Task.CompletedTask;
    }
}
