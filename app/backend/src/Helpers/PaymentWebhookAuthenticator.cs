using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using backend.src.Dto.PaymentDto;

namespace backend.src.Helpers;

public static class PaymentWebhookAuthenticator
{
    public static bool VerifyHmac(string body, string signature, string secret)
    {
        if (string.IsNullOrWhiteSpace(signature) || string.IsNullOrWhiteSpace(secret)) return false;
        var supplied = signature.StartsWith("sha256=", StringComparison.OrdinalIgnoreCase) ? signature[7..] : signature;
        byte[] actual;
        try { actual = Convert.FromHexString(supplied); }
        catch (FormatException) { return false; }
        var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(body));
        return actual.Length == expected.Length && CryptographicOperations.FixedTimeEquals(actual, expected);
    }

    public static bool VerifyApiKey(string supplied, string expected)
    {
        if (string.IsNullOrEmpty(supplied) || string.IsNullOrEmpty(expected)) return false;
        var actualBytes = Encoding.UTF8.GetBytes(supplied);
        var expectedBytes = Encoding.UTF8.GetBytes(expected);
        return actualBytes.Length == expectedBytes.Length && CryptographicOperations.FixedTimeEquals(actualBytes, expectedBytes);
    }

    public static PaymentWebhookRequest Parse(string provider, JsonElement json)
    {
        var nested = json.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Object ? data : json;
        string? Text(params string[] names)
        {
            foreach (var name in names)
                if (nested.TryGetProperty(name, out var value) && value.ValueKind != JsonValueKind.Null)
                    return value.ValueKind == JsonValueKind.String ? value.GetString() : value.ToString();
            return null;
        }
        var amountText = Text("transferAmount", "amount", "amount_in");
        _ = long.TryParse(amountText, out var amount);
        return new PaymentWebhookRequest(
            Text("id", "event_id", "transaction_id", "referenceCode") ?? string.Empty,
            Text("transferType", "transfer_type", "type"), amount,
            Text("accountNumber", "account_no", "accountNo", "bank_account", "bank_sub_acc_id"),
            Text("content", "description", "reference", "code"),
            Text("referenceCode", "transaction_reference", "bank_reference"));
    }
}
