using System.Security.Cryptography;
using System.Text;
using backend.src.Helpers;
using Xunit;

namespace backend.Tests.Helpers;

public sealed class PaymentHelpersTests
{
    [Fact]
    public void VietQrPayload_contains_emvco_fields_and_valid_crc()
    {
        var details = VietQrPayloadBuilder.Build("Vietcombank", "0123456789", "Nha Sach Test", 125000, "CB261220ABCDEFGH");

        Assert.StartsWith("000201", details.Payload);
        Assert.Contains("A000000727", details.Payload);
        Assert.Contains("38540010A00000072701240006970436011001234567890208QRIBFTTA", details.Payload);
        Assert.Contains("5406125000", details.Payload);
        Assert.EndsWith(Crc16(details.Payload[..^4]), details.Payload);
        Assert.Equal("970436", details.BankBin);
    }

    [Fact]
    public void VietQr_normalizes_repeated_spaces_and_diacritics_without_truncation_errors()
    {
        var details = VietQrPayloadBuilder.Build("Vietcombank", "0123456789", "Nha    Sach    Test", 125000, "CB261220ABCDEFGH");
        Assert.Equal("NHA SACH TEST", details.AccountHolder);
    }

    [Fact]
    public void Webhook_authentication_uses_hmac_and_constant_time_key_comparison()
    {
        const string payload = "{\"id\":\"event-1\"}";
        const string secret = "secret";
        var signature = Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(payload)));

        Assert.True(PaymentWebhookAuthenticator.VerifyHmac(Encoding.UTF8.GetBytes(payload), signature, secret));
        Assert.False(PaymentWebhookAuthenticator.VerifyHmac(Encoding.UTF8.GetBytes(payload + " "), signature, secret));
        Assert.True(PaymentWebhookAuthenticator.VerifyApiKey("key", "key"));
        Assert.False(PaymentWebhookAuthenticator.VerifyApiKey("key", "KEY"));
    }

    private static string Crc16(string value)
    {
        ushort crc = 0xFFFF;
        foreach (var character in Encoding.ASCII.GetBytes(value))
        {
            crc ^= (ushort)(character << 8);
            for (var bit = 0; bit < 8; bit++) crc = (ushort)((crc & 0x8000) != 0 ? (crc << 1) ^ 0x1021 : crc << 1);
        }
        return crc.ToString("X4");
    }
}
