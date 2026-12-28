using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Http;

namespace backend.src.Configurations;

public readonly record struct AuthTokenSelection(bool AccessCookiePresent, string? Token);

public static class AuthTokenSelector
{
    public const string CookieAuthenticationItem = "AuthTokenSelector.CookieAuthentication";

    public static AuthTokenSelection Select(HttpRequest request, string accessCookieName)
    {
        if (request.Cookies.TryGetValue(accessCookieName, out var accessCookie))
        {
            return new AuthTokenSelection(true, accessCookie);
        }

        if (HasCookieNamed(request.Headers.Cookie.ToString(), accessCookieName))
        {
            return new AuthTokenSelection(true, null);
        }

        return new AuthTokenSelection(false, null);
    }

    public static Task HandleMessageReceived(MessageReceivedContext context, string accessCookieName)
    {
        var selection = Select(context.Request, accessCookieName);
        if (!selection.AccessCookiePresent)
        {
            // Stop the JWT handler from checking the Authorization header.
            context.NoResult();
        }
        else if (string.IsNullOrWhiteSpace(selection.Token))
        {
            context.Fail("Access cookie is invalid.");
        }
        else
        {
            context.HttpContext.Items[CookieAuthenticationItem] = true;
            context.Token = selection.Token;
        }

        return Task.CompletedTask;
    }

    public static Task HandleChallenge(JwtBearerChallengeContext context)
    {
        context.HandleResponse();
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return Task.CompletedTask;
    }

    private static bool HasCookieNamed(string cookieHeader, string cookieName)
    {
        foreach (var cookie in cookieHeader.Split(';', StringSplitOptions.TrimEntries))
        {
            var separator = cookie.IndexOf('=');
            var name = separator >= 0 ? cookie[..separator] : cookie;
            if (string.Equals(name, cookieName, StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }
}
