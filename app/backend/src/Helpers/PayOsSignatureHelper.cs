using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace backend.src.Helpers;

public static class PayOsSignatureHelper
{
    private static readonly JsonSerializerOptions CompactJson = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public static string ComputePaymentRequestSignature(long amount, string cancelUrl, string description,
        long orderCode, string returnUrl, string checksumKey)
        => Convert.ToHexStringLower(Sign(FormattableString.Invariant(
            $"amount={amount}&cancelUrl={cancelUrl}&description={description}&orderCode={orderCode}&returnUrl={returnUrl}"), checksumKey));

    public static string ComputeWebhookDataSignature(JsonElement dataElement, string checksumKey)
        => Convert.ToHexStringLower(Sign(Canonicalize(dataElement), checksumKey));

    public static bool VerifyWebhookSignature(JsonElement dataElement, string? providedSignature, string checksumKey)
    {
        if (dataElement.ValueKind != JsonValueKind.Object || providedSignature is not { Length: 64 } ||
            string.IsNullOrWhiteSpace(checksumKey)) return false;

        Span<byte> signature = stackalloc byte[32];
        return Convert.FromHexString(providedSignature, signature, out _, out _) == System.Buffers.OperationStatus.Done &&
               CryptographicOperations.FixedTimeEquals(signature, Sign(Canonicalize(dataElement), checksumKey));
    }

    private static byte[] Sign(string payload, string checksumKey)
        => HMACSHA256.HashData(Encoding.UTF8.GetBytes(checksumKey), Encoding.UTF8.GetBytes(payload));

    private static string Canonicalize(JsonElement dataElement) => string.Join('&', dataElement.EnumerateObject()
        .OrderBy(property => property.Name, StringComparer.Ordinal)
        .Select(property => $"{property.Name}={CanonicalValue(property.Value)}"));

    private static string CanonicalValue(JsonElement value) => value.ValueKind switch
    {
        JsonValueKind.Null or JsonValueKind.Undefined => "",
        JsonValueKind.String => value.GetString() is { } text && text is not ("null" or "undefined") ? text : "",
        JsonValueKind.Array or JsonValueKind.Object => JsonSerializer.Serialize(value, CompactJson),
        _ => value.GetRawText()
    };
}
