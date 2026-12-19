using System.Text.Json;
using backend.src.Dto.PaymentDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace backend.src.Controllers;

[ApiController]
[AllowAnonymous]
[Route("api/payment-webhooks")]
public sealed class PaymentWebhooksController(PaymentService payments, SystemSettingsService settings) : ControllerBase
{
    [HttpPost("{provider}")]
    [RequestSizeLimit(64 * 1024)]
    public async Task<ActionResult<PaymentWebhookAckResponse>> Receive(string provider, CancellationToken ct)
    {
        provider = provider.ToLowerInvariant();
        if (provider is not ("sepay" or "casso" or "generic")) return BadRequest(new { message = "Unsupported webhook provider." });
        using var reader = new StreamReader(Request.Body);
        var body = await reader.ReadToEndAsync(ct);
        var config = await settings.GetVietQrConfigInternalAsync(ct);
        var apiKey = Request.Headers.Authorization.ToString();
        if (apiKey.StartsWith("Apikey ", StringComparison.OrdinalIgnoreCase)) apiKey = apiKey[7..].Trim();
        if (string.IsNullOrWhiteSpace(apiKey)) apiKey = Request.Headers["secure-token"].ToString();
        var signature = Request.Headers["X-Webhook-Signature"].ToString();
        if (provider == "casso" && !string.IsNullOrWhiteSpace(Request.Headers["X-Casso-Signature"]))
            signature = Request.Headers["X-Casso-Signature"].ToString();
        var hasApiKey = IsConfiguredSecret(config.ApiKey);
        var hasChecksum = IsConfiguredSecret(config.ChecksumSecret);
        var verified = hasChecksum && PaymentWebhookAuthenticator.VerifyHmac(body, signature, config.ChecksumSecret)
            || provider != "generic" && hasApiKey && PaymentWebhookAuthenticator.VerifyApiKey(apiKey, config.ApiKey);
        if (!verified)
        {
            if (provider == "generic" ? !hasChecksum : !hasApiKey && !hasChecksum)
                throw new ServiceUnavailableException("Webhook secrets are not configured.", new InvalidOperationException());
            return Unauthorized();
        }
        try
        {
            using var document = JsonDocument.Parse(body);
            if (provider == "casso" && document.RootElement.TryGetProperty("data", out var batch) && batch.ValueKind == JsonValueKind.Array)
            {
                if (batch.GetArrayLength() == 0) throw new BadRequestException("Webhook batch is empty.");
                PaymentWebhookAckResponse? first = null;
                foreach (var item in batch.EnumerateArray())
                {
                    var result = await payments.ProcessWebhookAsync(provider, PaymentWebhookAuthenticator.Parse(provider, item), ct);
                    first ??= result;
                }
                return Ok(first);
            }
            return Ok(await payments.ProcessWebhookAsync(provider, PaymentWebhookAuthenticator.Parse(provider, document.RootElement), ct));
        }
        catch (JsonException exception)
        {
            throw new BadRequestException($"Invalid webhook JSON: {exception.Message}");
        }
    }

    private static bool IsConfiguredSecret(string? value)
        => !string.IsNullOrWhiteSpace(value) && !value.Contains('*') && !value.Contains('•') && !value.Contains("DEMO", StringComparison.OrdinalIgnoreCase);
}
