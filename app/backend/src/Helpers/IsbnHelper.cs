using System.Text.RegularExpressions;

namespace backend.src.Helpers;

public static partial class IsbnHelper
{
    [GeneratedRegex(@"\b(1[0-9]{3}|20[0-9]{2}|2100)\b", RegexOptions.CultureInvariant)]
    private static partial Regex YearRegex();

    public static string Normalize(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return string.Empty;
        }

        return new string(raw
            .Where(c => !char.IsWhiteSpace(c) && c != '-')
            .ToArray())
            .ToUpperInvariant();
    }

    public static bool TryNormalizeAndValidate(string? raw, out string normalizedIsbn)
    {
        normalizedIsbn = Normalize(raw);
        if (normalizedIsbn.Length == 10)
        {
            return IsValidIsbn10(normalizedIsbn);
        }

        if (normalizedIsbn.Length == 13)
        {
            return IsValidIsbn13(normalizedIsbn);
        }

        return false;
    }

    public static short? ParsePublishYear(string? rawDate)
    {
        if (string.IsNullOrWhiteSpace(rawDate))
        {
            return null;
        }

        var match = YearRegex().Match(rawDate);
        if (match.Success && short.TryParse(match.Value, out var year) && year is >= 1000 and <= 2100)
        {
            return year;
        }

        return null;
    }

    public static string? UpgradeToHttpsUrl(string? rawUrl)
    {
        if (string.IsNullOrWhiteSpace(rawUrl))
        {
            return null;
        }

        if (!Uri.TryCreate(rawUrl.Trim(), UriKind.Absolute, out var uri))
        {
            return null;
        }

        if (uri.Scheme == Uri.UriSchemeHttps)
        {
            return uri.ToString();
        }

        if (uri.Scheme == Uri.UriSchemeHttp)
        {
            var builder = new UriBuilder(uri)
            {
                Scheme = Uri.UriSchemeHttps,
                Port = uri.IsDefaultPort ? -1 : uri.Port
            };
            return builder.Uri.ToString();
        }

        return null;
    }

    private static bool IsValidIsbn10(string isbn10)
    {
        var sum = 0;
        for (var i = 0; i < 10; i++)
        {
            var ch = isbn10[i];
            int digit;
            if (i == 9 && ch == 'X')
            {
                digit = 10;
            }
            else if (ch is >= '0' and <= '9')
            {
                digit = ch - '0';
            }
            else
            {
                return false;
            }

            sum += digit * (10 - i);
        }

        return sum % 11 == 0;
    }

    private static bool IsValidIsbn13(string isbn13)
    {
        if (!isbn13.StartsWith("978", StringComparison.Ordinal) &&
            !isbn13.StartsWith("979", StringComparison.Ordinal))
        {
            return false;
        }

        var sum = 0;
        for (var i = 0; i < 13; i++)
        {
            var ch = isbn13[i];
            if (ch is < '0' or > '9')
            {
                return false;
            }

            var digit = ch - '0';
            sum += i % 2 == 0 ? digit : digit * 3;
        }

        return sum % 10 == 0;
    }
}
