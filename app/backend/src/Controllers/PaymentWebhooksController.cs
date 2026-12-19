using System.Text;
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
    private const int MaxBodySize = 256 * 1024;
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);

    [HttpPost("{provider}")]
    [RequestSizeLimit(MaxBodySize)]
    public async Task<ActionResult<PaymentWebhookAckResponse>> Receive(string provider, CancellationToken ct)
    {
        provider = provider.ToLowerInvariant();
        if (provider is not ("sepay" or "casso" or "generic")) return BadRequest(new { message = "Unsupported webhook provider." });
        if (Request.ContentLength > MaxBodySize) return StatusCode(StatusCodes.Status413PayloadTooLarge);
        using var stream = new MemoryStream();
        var buffer = new byte[8192];
        int read;
        while ((read = await Request.Body.ReadAsync(buffer, ct)) != 0)
        {
            if (stream.Length + read > MaxBodySize) return StatusCode(StatusCodes.Status413PayloadTooLarge);
            stream.Write(buffer, 0, read);
        }
        var body = stream.GetBuffer().AsMemory(0, (int)stream.Length);
        var config = await settings.GetVietQrConfigInternalAsync(ct);
        var authorization = Request.Headers.Authorization.ToString();
        var apiKey = provider switch
        {
            "sepay" when authorization.StartsWith("Apikey ", StringComparison.Ordinal) => authorization[7..],
            "casso" => Request.Headers["secure-token"].ToString(),
            _ => string.Empty
        };
        var signature = Request.Headers["X-Webhook-Signature"].ToString();
        var hasApiKey = IsConfiguredSecret(config.ApiKey);
        var hasChecksum = IsConfiguredSecret(config.ChecksumSecret);
        var verified = hasChecksum && (PaymentWebhookAuthenticator.VerifyHmac(body.Span, signature, config.ChecksumSecret)
                || provider == "casso" && PaymentWebhookAuthenticator.VerifyHmac(body.Span, Request.Headers["X-Casso-Signature"].ToString(), config.ChecksumSecret))
            || provider != "generic" && hasApiKey && PaymentWebhookAuthenticator.VerifyApiKey(apiKey, config.ApiKey);
        if (!verified)
        {
            if (provider == "generic" ? !hasChecksum : !hasApiKey && !hasChecksum)
                throw new ServiceUnavailableException("Webhook secrets are not configured.", new InvalidOperationException());
            return Unauthorized();
        }
        try
        {
            if (body.Span.StartsWith(Encoding.UTF8.Preamble)) body = body[Encoding.UTF8.Preamble.Length..];
            _ = StrictUtf8.GetCharCount(body.Span);
            using var document = JsonDocument.Parse(body);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object) throw new BadRequestException("Webhook root must be a JSON object.");
            if (provider == "casso" && root.TryGetProperty("data", out var data))
            {
                if (data.ValueKind == JsonValueKind.Object)
                    return Ok(await payments.ProcessWebhookAsync(provider, PaymentWebhookAuthenticator.Parse(provider, data), ct));
                if (data.ValueKind != JsonValueKind.Array || data.GetArrayLength() == 0)
                    throw new BadRequestException("Invalid webhook batch.");
                var batch = data.EnumerateArray().Select(item => PaymentWebhookAuthenticator.Parse(provider, item)).ToArray();
                PaymentWebhookAckResponse? first = null;
                foreach (var item in batch)
                {
                    var result = await payments.ProcessWebhookAsync(provider, item, ct);
                    first ??= result;
                }
                return Ok(first);
            }
            return Ok(await payments.ProcessWebhookAsync(provider, PaymentWebhookAuthenticator.Parse(provider, root), ct));
        }
        catch (Exception exception) when (exception is JsonException or DecoderFallbackException)
        {
            throw new BadRequestException("Invalid webhook JSON.");
        }
    }

    private static bool IsConfiguredSecret(string? value)
        => !string.IsNullOrWhiteSpace(value) && !value.Contains('*') && !value.Contains('•') && !value.Contains("DEMO", StringComparison.OrdinalIgnoreCase);
}
