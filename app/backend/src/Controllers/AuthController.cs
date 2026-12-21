using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using System.IdentityModel.Tokens.Jwt;
using backend.src.Configurations;
using backend.src.Dto.AuthDto;
using backend.src.Dto.UploadDto;
using backend.src.Exceptions;
using backend.src.Services;

namespace backend.src.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController(
    AuthService authService,
    AuthCookieService authCookieService,
    AuthCookieSettings authCookieSettings) : ControllerBase
{
    // [AllowAnonymous]
    [HttpPost("login")]
    [RequestSizeLimit(4096)]
    [ProducesResponseType<AuthenticationResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    public async Task<ActionResult<AuthenticationResponse>> Login(
        [FromBody] LoginRequest request
    )
    {
        var session = await authService.Login(request, Request.Headers.UserAgent.ToString());
        authCookieService.AppendAuthenticationCookies(Response, session.AccessToken, session.RefreshToken);
        return Ok(new AuthenticationResponse(session.CsrfToken, session.User));
    }

    [AllowAnonymous]
    [HttpPost("register")]
    [RequestSizeLimit(4096)]
    [ProducesResponseType<RegisterResponse>(StatusCodes.Status201Created)]
    public async Task<IActionResult> Register([FromBody] RegisterRequest request)
    {
        var response = await authService.Register(request, HttpContext.Connection.RemoteIpAddress?.ToString());
        return Created(string.Empty, response);
    }

    [AllowAnonymous]
    [HttpPost("verify")]
    [RequestSizeLimit(4096)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> Verify([FromBody] VerifyRequest request)
    {
        await authService.Verify(request.Token);
        return NoContent();
    }

    [AllowAnonymous]
    [HttpPost("verification-resends")]
    [RequestSizeLimit(4096)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> ResendVerification([FromBody] ResendVerificationRequest request)
    {
        await authService.ResendVerificationAsync(request.Email, HttpContext.Connection.RemoteIpAddress?.ToString());
        return NoContent();
    }

    // [AllowAnonymous]
    [HttpPost("password-reset-requests")]
    public async Task<IActionResult> RequestPasswordReset([FromBody] ForgotPasswordRequest request)
    {
        await authService.RequestPasswordReset(request, HttpContext.Connection.RemoteIpAddress?.ToString());
        return NoContent();
    }

    // [AllowAnonymous]
    [HttpPost("password-resets")]
    public async Task<IActionResult> ResetPassword([FromBody] ResetPasswordRequest request)
    {
        await authService.ResetPassword(request);
        return NoContent();
    }

    [HttpPost("logout")]
    [DegradedLogoutEndpoint]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<LogoutIncompleteResponse>(StatusCodes.Status503ServiceUnavailable)]
    public async Task<IActionResult> Logout()
    {
        var refreshToken = Request.Cookies[authCookieSettings.RefreshCookieName];
        if (User.Identity?.IsAuthenticated is not true)
        {
            if (string.IsNullOrWhiteSpace(refreshToken))
                throw new UnauthorizedException("Invalid or expired access token");
            if (!authCookieSettings.IsAllowedOrigin(Request.Headers.Origin.ToString()))
                return StatusCode(StatusCodes.Status403Forbidden);

            var csrfToken = Request.Headers[authCookieSettings.CsrfHeaderName].ToString();
            var outcome = await authService.LogoutByRefreshCookieAsync(refreshToken, csrfToken, HttpContext.RequestAborted);
            if (outcome == RefreshCookieLogoutOutcome.CsrfRejected)
                return StatusCode(StatusCodes.Status403Forbidden, new
                {
                    code = CsrfProtectionMiddleware.CsrfRejectedCode,
                    message = "CSRF token is missing or invalid.",
                });

            return CompleteLogout(outcome == RefreshCookieLogoutOutcome.Completed);
        }

        var (employeeId, accessJti) = GetIdentity();
        bool revocationCompleted;
        if (!string.IsNullOrWhiteSpace(refreshToken))
        {
            try
            {
                revocationCompleted = await authService.LogoutByRefreshTokenAsync(employeeId, refreshToken, accessJti);
            }
            catch (UnauthorizedException)
            {
                revocationCompleted = await authService.LogoutByAccessTokenAsync(employeeId, accessJti);
            }
        }
        else
        {
            revocationCompleted = await authService.LogoutByAccessTokenAsync(employeeId, accessJti);
        }

        return CompleteLogout(revocationCompleted && HttpContext.Items[AccessTokenValidation.TokenStateUnavailableItem] is not true);
    }

    private IActionResult CompleteLogout(bool revocationCompleted)
    {
        Response.OnStarting(() =>
        {
            authCookieService.ExpireAuthenticationCookies(Response);
            return Task.CompletedTask;
        });

        if (!revocationCompleted)
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new LogoutIncompleteResponse(
                "LOGOUT_REVOCATION_INCOMPLETE", true, false,
                "Authentication cookies were cleared, but server-side session revocation could not be confirmed."));

        return NoContent();
    }

    [HttpPost("refresh")]
    [ProducesResponseType<AuthenticationResponse>(StatusCodes.Status200OK)]
    public async Task<ActionResult<AuthenticationResponse>> Refresh()
    {
        try
        {
            var refreshToken = Request.Cookies[authCookieSettings.RefreshCookieName] ?? string.Empty;
            var csrfToken = Request.Headers[authCookieSettings.CsrfHeaderName].ToString();
            var session = await authService.Refresh(refreshToken, csrfToken, Request.Headers.UserAgent.ToString());
            authCookieService.AppendAuthenticationCookies(Response, session.AccessToken, session.RefreshToken);
            return Ok(new AuthenticationResponse(session.CsrfToken, session.User));
        }
        catch (UnauthorizedException)
        {
            // Exception handling clears headers before writing the error response.
            Response.OnStarting(() =>
            {
                authCookieService.ExpireAuthenticationCookies(Response);
                return Task.CompletedTask;
            });
            throw;
        }
    }

    [Authorize]
    [HttpGet("session")]
    [ProducesResponseType<BrowserSessionResponse>(StatusCodes.Status200OK)]
    public async Task<ActionResult<BrowserSessionResponse>> GetSession()
    {
        var (employeeId, accessJti) = GetIdentity();
        return Ok(await authService.GetBrowserSessionAsync(accessJti, employeeId));
    }

    [Authorize]
    [HttpGet("profile")]
    [ProducesResponseType<EmployeeProfileResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<EmployeeProfileResponse>> GetProfile()
        => Ok(await authService.GetProfileAsync(GetIdentity().EmployeeId));

    [Authorize]
    [HttpPut("profile")]
    [ProducesResponseType<EmployeeProfileResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<EmployeeProfileResponse>> UpdateProfile([FromBody] UpdateProfileRequest request)
        => Ok(await authService.UpdateProfileAsync(GetIdentity().EmployeeId, request));

    [Authorize]
    [HttpPut("profile/avatar")]
    [ProducesResponseType<EmployeeProfileResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<EmployeeProfileResponse>> UpdateProfileAvatar([FromBody] CloudinaryUploadResultRequest request)
        => Ok(await authService.UpdateProfileAvatarAsync(GetIdentity().EmployeeId, request));

    [Authorize]
    [HttpPost("change-password")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> ChangePassword([FromBody] ChangePasswordRequest request)
    {
        var (employeeId, accessJti) = GetIdentity();
        await authService.ChangePasswordAsync(employeeId, accessJti, request);
        return NoContent();
    }

    [Authorize]
    [HttpGet("sessions")]
    [ProducesResponseType<List<EmployeeSessionResponse>>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<List<EmployeeSessionResponse>>> GetSessions()
    {
        var (employeeId, accessJti) = GetIdentity();
        return Ok(await authService.GetSessionsAsync(employeeId, accessJti));
    }

    [Authorize]
    [HttpDelete("sessions/{sessionId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RevokeSession(Guid sessionId)
    {
        var (employeeId, accessJti) = GetIdentity();
        await authService.RevokeSessionAsync(employeeId, accessJti, sessionId);
        return NoContent();
    }

    [Authorize]
    [HttpPost("sessions/revoke-others")]
    [ProducesResponseType<RevokeOtherSessionsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<RevokeOtherSessionsResponse>> RevokeOtherSessions()
    {
        var (employeeId, accessJti) = GetIdentity();
        return Ok(await authService.RevokeOtherSessionsAsync(employeeId, accessJti));
    }

    private (Guid EmployeeId, string AccessJti) GetIdentity()
    {
        var accessJti = User.FindFirst(JwtRegisteredClaimNames.Jti)?.Value;
        if (string.IsNullOrWhiteSpace(accessJti) || !Guid.TryParse(User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value, out var employeeId))
            throw new UnauthorizedException("Invalid or expired access token");
        return (employeeId, accessJti);
    }
}
