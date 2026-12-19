using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using backend.src.Exceptions;

namespace backend.src.Helpers;

public sealed record VietQrDetails(string BankName, string BankBin, string AccountNo, string AccountHolder,
    string Payload, string QuickLink);

public static partial class VietQrPayloadBuilder
{
    private static readonly IReadOnlyDictionary<string, string> BankBins = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
    {
        ["VIETCOMBANK"] = "970436", ["VIETINBANK"] = "970415", ["BIDV"] = "970418",
        ["AGRIBANK"] = "970405", ["TECHCOMBANK"] = "970407", ["MB BANK"] = "970422",
        ["MBBANK"] = "970422", ["ACB"] = "970416", ["VPBANK"] = "970432",
        ["TPBANK"] = "970423", ["SACOMBANK"] = "970403", ["HDBANK"] = "970437",
        ["VIB"] = "970441", ["SHB"] = "970443", ["OCB"] = "970448"
    };

    public static string NormalizeAccountNo(string accountNo)
    {
        var normalized = AccountDigits(accountNo);
        if (normalized.Length is < 6 or > 19)
            throw new ServiceUnavailableException("VietQR account number is not configured correctly.", new InvalidOperationException());
        return normalized;
    }

    public static string AccountDigits(string accountNo) => NonDigitsRegex().Replace(accountNo, string.Empty);

    public static string ResolveBankBin(string bankName)
    {
        var name = bankName.Trim();
        if (Regex.IsMatch(name, "^970\\d{3}$", RegexOptions.CultureInvariant)) return name;
        var key = BankBins.Keys.FirstOrDefault(candidate => name.Contains(candidate, StringComparison.OrdinalIgnoreCase));
        return key is null
            ? throw new ServiceUnavailableException("VietQR bank is not configured correctly.", new InvalidOperationException())
            : BankBins[key];
    }

    public static VietQrDetails Build(string bankName, string accountNo, string accountHolder,
        long amount, string reference)
        => BuildForBeneficiary(bankName.Trim(), ResolveBankBin(bankName), NormalizeAccountNo(accountNo), accountHolder, amount, reference);

    public static VietQrDetails BuildForBeneficiary(string bankName, string bin, string account, string accountHolder,
        long amount, string reference)
    {
        var holder = NormalizeText(accountHolder, 25);
        var transferReference = NormalizeText(reference, 25);
        var beneficiary = Tlv("00", bin) + Tlv("01", account);
        var merchantAccount = Tlv("00", "A000000727") + Tlv("01", beneficiary) + Tlv("02", "QRIBFTTA");
        var additional = Tlv("08", transferReference);
        var payload = Tlv("00", "01") + Tlv("01", "12") + Tlv("38", merchantAccount) +
                      Tlv("52", "0000") + Tlv("53", "704") + Tlv("54", amount.ToString(CultureInfo.InvariantCulture)) +
                      Tlv("58", "VN") + Tlv("59", holder) + Tlv("60", "HANOI") + Tlv("62", additional) + "6304";
        payload += Crc16Ccitt(Encoding.ASCII.GetBytes(payload)).ToString("X4", CultureInfo.InvariantCulture);
        var quickLink = $"https://img.vietqr.io/image/{bin}-{Uri.EscapeDataString(account)}-qr_only.png?amount={amount.ToString(CultureInfo.InvariantCulture)}&addInfo={Uri.EscapeDataString(transferReference)}&accountName={Uri.EscapeDataString(holder)}";
        return new VietQrDetails(bankName, bin, account, holder, payload, quickLink);
    }

    private static string NormalizeText(string value, int maxLength)
    {
        var ascii = string.Concat(value.Normalize(NormalizationForm.FormD)
            .Where(character => System.Globalization.CharUnicodeInfo.GetUnicodeCategory(character) != UnicodeCategory.NonSpacingMark))
            .Normalize(NormalizationForm.FormC).ToUpperInvariant();
        var normalized = Regex.Replace(ascii, "[^A-Z0-9 .-]", " ", RegexOptions.CultureInvariant);
        normalized = Regex.Replace(normalized, "\\s+", " ", RegexOptions.CultureInvariant).Trim();
        return normalized[..Math.Min(maxLength, normalized.Length)];
    }

    private static string Tlv(string id, string value) => id + value.Length.ToString("D2", CultureInfo.InvariantCulture) + value;

    private static ushort Crc16Ccitt(ReadOnlySpan<byte> bytes)
    {
        ushort crc = 0xFFFF;
        foreach (var value in bytes)
        {
            crc ^= (ushort)(value << 8);
            for (var bit = 0; bit < 8; bit++) crc = (ushort)((crc & 0x8000) != 0 ? (crc << 1) ^ 0x1021 : crc << 1);
        }
        return crc;
    }

    [GeneratedRegex("[^0-9]", RegexOptions.CultureInvariant)]
    private static partial Regex NonDigitsRegex();
}
