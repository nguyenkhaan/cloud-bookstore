using System.Net.Http.Headers;
using System.Text.Json;
using backend.src.Dto.EditionDto;
using backend.src.Helpers;
using backend.src.Models.Enums;
using Microsoft.Extensions.Options;

namespace backend.src.Infrastructure.BookMetadata;

public sealed class BookMetadataHttpClient(
    HttpClient httpClient,
    IOptions<BookMetadataOptions> options,
    ILogger<BookMetadataHttpClient> logger) : IBookMetadataProviderClient
{
    private const int MaxCandidates = 5;
    private static readonly string[] AllowedOpenLibrarySuffixes = [".openlibrary.org"];

    public async Task<BookMetadataProviderResult> SearchGoogleBooksAsync(
        string normalizedIsbn,
        string? apiKey,
        CancellationToken cancellationToken = default)
    {
        var baseUrl = NormalizeBaseUrl(options.Value.GoogleBooksBaseUrl, "https://www.googleapis.com/books/v1/");
        var relative = $"volumes?q=isbn:{Uri.EscapeDataString(normalizedIsbn)}&maxResults={MaxCandidates}";
        if (!string.IsNullOrWhiteSpace(apiKey))
        {
            relative += $"&key={Uri.EscapeDataString(apiKey.Trim())}";
        }

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(baseUrl, relative));
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));

            using var response = await httpClient.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                logger.LogWarning(
                    "Google Books lookup returned HTTP {StatusCode} for ISBN {Isbn}.",
                    (int)response.StatusCode,
                    normalizedIsbn);
                return new BookMetadataProviderResult(false, [], $"Google Books HTTP {(int)response.StatusCode}");
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var document = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
            var candidates = ParseGoogleBooksResponse(document.RootElement);
            return new BookMetadataProviderResult(true, candidates);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException)
        {
            logger.LogWarning(
                "Google Books lookup failed ({ErrorType}) for ISBN {Isbn}.",
                ex.GetType().Name,
                normalizedIsbn);
            return new BookMetadataProviderResult(false, [], ex.GetType().Name);
        }
    }

    public async Task<BookMetadataProviderResult> SearchOpenLibraryAsync(
        string normalizedIsbn,
        string? openLibraryEndpointOverride,
        CancellationToken cancellationToken = default)
    {
        var requestUri = BuildOpenLibraryUri(normalizedIsbn, openLibraryEndpointOverride);

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, requestUri);
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));

            using var response = await httpClient.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                logger.LogWarning(
                    "Open Library lookup returned HTTP {StatusCode} for ISBN {Isbn}.",
                    (int)response.StatusCode,
                    normalizedIsbn);
                return new BookMetadataProviderResult(false, [], $"Open Library HTTP {(int)response.StatusCode}");
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var document = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
            var candidates = ParseOpenLibraryResponse(document.RootElement, normalizedIsbn);
            return new BookMetadataProviderResult(true, candidates);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException)
        {
            logger.LogWarning(
                "Open Library lookup failed ({ErrorType}) for ISBN {Isbn}.",
                ex.GetType().Name,
                normalizedIsbn);
            return new BookMetadataProviderResult(false, [], ex.GetType().Name);
        }
    }

    internal static IReadOnlyList<IsbnLookupCandidateDto> ParseGoogleBooksResponse(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object ||
            !root.TryGetProperty("items", out var items) ||
            items.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        var results = new List<IsbnLookupCandidateDto>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var item in items.EnumerateArray())
        {
            if (results.Count >= MaxCandidates)
            {
                break;
            }

            if (item.ValueKind != JsonValueKind.Object ||
                !item.TryGetProperty("volumeInfo", out var info) ||
                info.ValueKind != JsonValueKind.Object)
            {
                continue;
            }

            var title = ReadString(info, "title");
            if (string.IsNullOrWhiteSpace(title))
            {
                continue;
            }

            var externalId = ReadString(item, "id");
            var publisher = ReadString(info, "publisher");
            var publishYear = IsbnHelper.ParsePublishYear(ReadString(info, "publishedDate"));
            var (isbn10, isbn13) = ParseGoogleIdentifiers(info);
            var dedupeKey = !string.IsNullOrWhiteSpace(externalId)
                ? externalId
                : $"{title}|{publisher}|{publishYear}|{isbn13 ?? isbn10}";
            if (!seen.Add(dedupeKey))
            {
                continue;
            }

            results.Add(new IsbnLookupCandidateDto(
                Source: MetadataSource.GOOGLE_BOOKS,
                ExternalId: externalId,
                Title: title,
                Subtitle: ReadString(info, "subtitle"),
                Authors: ReadStringArray(info, "authors", 10),
                Publisher: publisher,
                PublishYear: publishYear,
                Isbn10: isbn10,
                Isbn13: isbn13,
                Format: ReadString(info, "printType"),
                PageCount: ReadPositiveInt(info, "pageCount"),
                Language: ReadString(info, "language"),
                Description: ReadString(info, "description"),
                Categories: ReadStringArray(info, "categories", 5),
                CoverThumbnailUrl: ReadGoogleThumbnail(info),
                SuggestedCoverPriceVnd: ReadGoogleVndListPrice(item)));
        }

        return results;
    }

    internal static IReadOnlyList<IsbnLookupCandidateDto> ParseOpenLibraryResponse(
        JsonElement root,
        string normalizedIsbn)
    {
        if (root.ValueKind != JsonValueKind.Object)
        {
            return [];
        }

        var expectedKey = $"ISBN:{normalizedIsbn}";
        if (!root.TryGetProperty(expectedKey, out var entry) || entry.ValueKind != JsonValueKind.Object)
        {
            return [];
        }

        var title = ReadString(entry, "title");
        if (string.IsNullOrWhiteSpace(title))
        {
            return [];
        }

        string? isbn10 = null;
        string? isbn13 = null;
        if (entry.TryGetProperty("identifiers", out var identifiers) &&
            identifiers.ValueKind == JsonValueKind.Object)
        {
            isbn10 = ReadFirstString(identifiers, "isbn_10");
            isbn13 = ReadFirstString(identifiers, "isbn_13");
        }

        string? coverUrl = null;
        if (entry.TryGetProperty("cover", out var cover) && cover.ValueKind == JsonValueKind.Object)
        {
            coverUrl = IsbnHelper.UpgradeToHttpsUrl(
                ReadString(cover, "medium") ?? ReadString(cover, "large") ?? ReadString(cover, "small"));
        }

        var candidate = new IsbnLookupCandidateDto(
            Source: MetadataSource.OPEN_LIBRARY,
            ExternalId: ReadString(entry, "key"),
            Title: title,
            Subtitle: ReadString(entry, "subtitle"),
            Authors: ReadNamedObjectArray(entry, "authors", 10),
            Publisher: ReadNamedObjectArray(entry, "publishers", 1).FirstOrDefault(),
            PublishYear: IsbnHelper.ParsePublishYear(ReadString(entry, "publish_date")),
            Isbn10: isbn10,
            Isbn13: isbn13,
            Format: ReadString(entry, "physical_format"),
            PageCount: ReadPositiveInt(entry, "number_of_pages"),
            Language: null,
            Description: null,
            Categories: ReadNamedObjectArray(entry, "subjects", 5),
            CoverThumbnailUrl: coverUrl,
            SuggestedCoverPriceVnd: null);

        return [candidate];
    }

    internal Uri BuildOpenLibraryUri(string normalizedIsbn, string? overrideEndpoint)
    {
        var query = $"?bibkeys=ISBN:{Uri.EscapeDataString(normalizedIsbn)}&format=json&jscmd=data";
        if (TryBuildAllowedOpenLibraryEndpoint(overrideEndpoint, out var validatedEndpoint))
        {
            return new Uri(validatedEndpoint + query);
        }

        var baseUrl = NormalizeBaseUrl(options.Value.OpenLibraryBaseUrl, "https://openlibrary.org/");
        return new Uri(baseUrl, $"api/books{query}");
    }

    internal static bool TryBuildAllowedOpenLibraryEndpoint(string? candidate, out string endpoint)
    {
        endpoint = string.Empty;
        if (string.IsNullOrWhiteSpace(candidate))
        {
            return false;
        }

        if (!Uri.TryCreate(candidate.Trim(), UriKind.Absolute, out var uri))
        {
            return false;
        }

        if (uri.Scheme != Uri.UriSchemeHttps ||
            uri.UserInfo.Length > 0 ||
            !string.IsNullOrEmpty(uri.Query) ||
            !string.IsNullOrEmpty(uri.Fragment))
        {
            return false;
        }

        var host = uri.Host;
        var isAllowedHost =
            string.Equals(host, "openlibrary.org", StringComparison.OrdinalIgnoreCase) ||
            AllowedOpenLibrarySuffixes.Any(suffix => host.EndsWith(suffix, StringComparison.OrdinalIgnoreCase));

        if (!isAllowedHost)
        {
            return false;
        }

        endpoint = uri.ToString().TrimEnd('/');
        return true;
    }

    private static Uri NormalizeBaseUrl(string? raw, string fallback)
    {
        var candidate = string.IsNullOrWhiteSpace(raw) ? fallback : raw.Trim();
        return new Uri(candidate.TrimEnd('/') + "/");
    }

    private static (string? Isbn10, string? Isbn13) ParseGoogleIdentifiers(JsonElement info)
    {
        string? isbn10 = null;
        string? isbn13 = null;

        if (!info.TryGetProperty("industryIdentifiers", out var ids) || ids.ValueKind != JsonValueKind.Array)
        {
            return (null, null);
        }

        foreach (var entry in ids.EnumerateArray())
        {
            if (entry.ValueKind != JsonValueKind.Object)
            {
                continue;
            }

            var type = ReadString(entry, "type");
            var identifier = IsbnHelper.Normalize(ReadString(entry, "identifier"));
            if (string.IsNullOrWhiteSpace(identifier))
            {
                continue;
            }

            if (string.Equals(type, "ISBN_10", StringComparison.OrdinalIgnoreCase) && isbn10 is null)
            {
                isbn10 = identifier;
            }
            else if (string.Equals(type, "ISBN_13", StringComparison.OrdinalIgnoreCase) && isbn13 is null)
            {
                isbn13 = identifier;
            }
        }

        return (isbn10, isbn13);
    }

    private static string? ReadGoogleThumbnail(JsonElement info)
    {
        if (!info.TryGetProperty("imageLinks", out var imageLinks) || imageLinks.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        var rawUrl = ReadString(imageLinks, "thumbnail") ?? ReadString(imageLinks, "smallThumbnail");
        return IsbnHelper.UpgradeToHttpsUrl(rawUrl);
    }

    private static long? ReadGoogleVndListPrice(JsonElement item)
    {
        if (!item.TryGetProperty("saleInfo", out var saleInfo) || saleInfo.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        if (!saleInfo.TryGetProperty("listPrice", out var listPrice) || listPrice.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        var currency = ReadString(listPrice, "currencyCode");
        if (!string.Equals(currency, "VND", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        if (!listPrice.TryGetProperty("amount", out var amountEl) || amountEl.ValueKind != JsonValueKind.Number)
        {
            return null;
        }

        if (!amountEl.TryGetDecimal(out var amount) || amount <= 0)
        {
            return null;
        }

        return (long)Math.Round(amount, 0, MidpointRounding.AwayFromZero);
    }

    private static string? ReadString(JsonElement obj, string propertyName)
    {
        if (!obj.TryGetProperty(propertyName, out var prop) || prop.ValueKind != JsonValueKind.String)
        {
            return null;
        }

        var value = prop.GetString()?.Trim();
        return string.IsNullOrWhiteSpace(value) ? null : value;
    }

    private static string? ReadFirstString(JsonElement obj, string propertyName)
    {
        if (!obj.TryGetProperty(propertyName, out var prop) || prop.ValueKind != JsonValueKind.Array)
        {
            return null;
        }

        foreach (var item in prop.EnumerateArray())
        {
            if (item.ValueKind == JsonValueKind.String)
            {
                var value = item.GetString()?.Trim();
                if (!string.IsNullOrWhiteSpace(value))
                {
                    return value;
                }
            }
        }

        return null;
    }

    private static int? ReadPositiveInt(JsonElement obj, string propertyName)
    {
        if (!obj.TryGetProperty(propertyName, out var prop) || prop.ValueKind != JsonValueKind.Number)
        {
            return null;
        }

        return prop.TryGetInt32(out var value) && value > 0 ? value : null;
    }

    private static IReadOnlyList<string> ReadStringArray(JsonElement obj, string propertyName, int limit)
    {
        if (!obj.TryGetProperty(propertyName, out var prop) || prop.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        var list = new List<string>();
        foreach (var item in prop.EnumerateArray())
        {
            if (list.Count >= limit)
            {
                break;
            }

            if (item.ValueKind == JsonValueKind.String)
            {
                var value = item.GetString()?.Trim();
                if (!string.IsNullOrWhiteSpace(value))
                {
                    list.Add(value);
                }
            }
        }

        return list;
    }

    private static IReadOnlyList<string> ReadNamedObjectArray(JsonElement obj, string propertyName, int limit)
    {
        if (!obj.TryGetProperty(propertyName, out var prop) || prop.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        var list = new List<string>();
        foreach (var item in prop.EnumerateArray())
        {
            if (list.Count >= limit)
            {
                break;
            }

            if (item.ValueKind == JsonValueKind.Object)
            {
                var name = ReadString(item, "name");
                if (!string.IsNullOrWhiteSpace(name))
                {
                    list.Add(name);
                }
            }
        }

        return list;
    }
}
