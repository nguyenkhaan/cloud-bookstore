using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using backend.src.Dto.PaymentDto;
using backend.src.Exceptions;

namespace backend.src.Helpers;

public static class PaymentWebhookAuthenticator
{
    public static bool VerifyHmac(ReadOnlySpan<byte> body, string signature, string secret)
    {
        if (string.IsNullOrWhiteSpace(signature) || string.IsNullOrWhiteSpace(secret)) return false;
        var supplied = signature.StartsWith("sha256=", StringComparison.OrdinalIgnoreCase) ? signature[7..] : signature;
        if (supplied.Length != SHA256.HashSizeInBytes * 2) return false;
        Span<byte> actual = stackalloc byte[SHA256.HashSizeInBytes];
        if (Convert.FromHexString(supplied, actual, out _, out _) != System.Buffers.OperationStatus.Done) return false;
        var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), body);
        return CryptographicOperations.FixedTimeEquals(actual, expected);
    }

    public static bool VerifyApiKey(string supplied, string expected)
    {
        if (string.IsNullOrEmpty(supplied) || string.IsNullOrEmpty(expected)) return false;
        var actualDigest = SHA256.HashData(Encoding.UTF8.GetBytes(supplied));
        var expectedDigest = SHA256.HashData(Encoding.UTF8.GetBytes(expected));
        return CryptographicOperations.FixedTimeEquals(actualDigest, expectedDigest);
    }

    public static PaymentWebhookRequest Parse(string provider, JsonElement json)
    {
        if (json.ValueKind != JsonValueKind.Object) throw new BadRequestException("Webhook event must be a JSON object.");
        string? Text(bool allowNumber, params string[] names)
        {
            foreach (var name in names)
                if (json.TryGetProperty(name, out var value))
                    return value.ValueKind switch
                    {
                        JsonValueKind.Null => null,
                        JsonValueKind.String when value.GetString() is { } text && !text.Contains('\0') => text.Trim(),
                        JsonValueKind.Number when allowNumber => value.GetRawText(),
                        _ => throw new BadRequestException($"Invalid webhook field: {name}.")
                    };
            return null;
        }
        var amountText = provider switch
        {
            "sepay" => Text(true, "transferAmount"),
            "casso" => Text(true, "amount", "amount_in"),
            "generic" => Text(true, "amount", "transferAmount"),
            _ => throw new BadRequestException("Unsupported webhook provider.")
        };
        if (!long.TryParse(amountText, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var amount))
            throw new BadRequestException("Invalid webhook amount.");
        var direction = provider switch
        {
            "sepay" => Text(false, "transferType")?.ToLowerInvariant(),
            "generic" => Text(false, "direction")?.ToLowerInvariant(),
            _ => amount > 0 ? "in" : "out"
        };
        if (direction is not ("in" or "out")) throw new BadRequestException("Invalid or missing webhook direction.");
        var eventId = Text(true, "id", "event_id", "transaction_id", "referenceCode");
        var account = Text(true, "accountNumber", "account_no", "accountNo", "bank_account", "bank_sub_acc_id");
        var bankReference = Text(true, "referenceCode", "transaction_reference", "bank_reference");
        if (string.IsNullOrWhiteSpace(eventId) || eventId.Length > 120 || account?.Length > 80 || bankReference?.Length > 80)
            throw new BadRequestException("Invalid webhook identifiers.");
        return new PaymentWebhookRequest(
            eventId, direction, amount, account,
            Text(false, "content", "description", "transferContent", "reference", "code"), bankReference);
    }
}
