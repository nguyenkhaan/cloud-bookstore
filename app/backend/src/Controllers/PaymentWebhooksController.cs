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

    [HttpPost("payos")]
    [RequestSizeLimit(MaxBodySize)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<PaymentWebhookAckResponse>> ReceivePayOs(CancellationToken ct)
    {
        if (Request.ContentLength > MaxBodySize) return StatusCode(StatusCodes.Status413PayloadTooLarge);
        var credentials = settings.GetPayOsCredentials()
            ?? throw new ServiceUnavailableException("Cấu hình PayOS chưa sẵn sàng.", new InvalidOperationException());

        using var stream = new MemoryStream();
        var buffer = new byte[8192];
        try
        {
            int read;
            while ((read = await Request.Body.ReadAsync(buffer, ct)) != 0)
            {
                if (stream.Length + read > MaxBodySize) return StatusCode(StatusCodes.Status413PayloadTooLarge);
                stream.Write(buffer, 0, read);
            }
        }
        catch (BadHttpRequestException exception) when (exception.StatusCode == StatusCodes.Status413PayloadTooLarge)
        {
            return StatusCode(StatusCodes.Status413PayloadTooLarge);
        }

        var body = stream.GetBuffer().AsMemory(0, (int)stream.Length);
        var input = ParseEnvelope(body, credentials.ChecksumKey);
        if (input is null) return Unauthorized();
        if (input.OrderCode == 123 && input.PaymentLinkId == "124c33293c43417ab7879e14c8d9eb18")
            return Ok(new PaymentWebhookAckResponse(Guid.Empty, "payos", input.ExternalEventId, "WEBHOOK_VERIFIED", null, false, null, null));
        return Ok(await payments.ProcessPayOsWebhookAsync(input, ct));
    }

    private static PayOsWebhookDataInput? ParseEnvelope(ReadOnlyMemory<byte> body, string checksumKey)
    {
        try
        {
            if (body.Span.StartsWith(Encoding.UTF8.Preamble)) body = body[Encoding.UTF8.Preamble.Length..];
            _ = StrictUtf8.GetCharCount(body.Span);
            using var document = JsonDocument.Parse(body);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object) throw InvalidPayload();
            if (HasDuplicateProperties(root)) throw InvalidPayload();
            if (!root.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Object)
                return null;
            if (HasDuplicateProperties(data)) throw InvalidPayload();
            if (!PayOsSignatureHelper.VerifyWebhookSignature(data, ReadString(root, "signature"), checksumKey))
                return null;
            var amount = ReadNumber(data, "amount");
            var orderCode = ReadNumber(data, "orderCode");
            var linkId = ReadString(data, "paymentLinkId");
            var reference = ReadString(data, "reference");
            var success = root.TryGetProperty("success", out var flag) && flag.ValueKind == JsonValueKind.True;
            var code = ReadString(root, "code") == "00" ? ReadString(data, "code") ?? "" : "";
            var eventId = string.IsNullOrWhiteSpace(reference)
                ? PayOsSignatureHelper.ComputeWebhookDataSignature(data, checksumKey)
                : reference;
            return new(eventId, success, code, orderCode, amount, ReadString(data, "description"),
                ReadString(data, "accountNumber"), reference, linkId, ReadString(data, "transactionDateTime"));
        }
        catch (Exception exception) when (exception is JsonException or DecoderFallbackException or InvalidOperationException)
        {
            throw InvalidPayload();
        }
    }

    private static string? ReadString(JsonElement value, string field)
        => value.TryGetProperty(field, out var property) && property.ValueKind == JsonValueKind.String ? property.GetString() : null;

    private static long ReadNumber(JsonElement value, string field)
        => value.TryGetProperty(field, out var property) && property.ValueKind == JsonValueKind.Number && property.TryGetInt64(out var number)
            ? number : throw InvalidPayload();

    private static bool HasDuplicateProperties(JsonElement value)
    {
        var names = new HashSet<string>(StringComparer.Ordinal);
        return value.EnumerateObject().Any(property => !names.Add(property.Name));
    }

    private static BadRequestException InvalidPayload() => new("Nội dung webhook PayOS không hợp lệ.");
}
