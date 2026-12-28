using backend.src.Dto.EditionDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Infrastructure.BookMetadata;
using backend.src.Models.Enums;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

namespace backend.src.Services;

public sealed class BookMetadataLookupService(
    IBookMetadataProviderClient providerClient,
    SystemSettingsService systemSettingsService,
    IOptions<BookMetadataOptions> options,
    IMemoryCache memoryCache,
    ILogger<BookMetadataLookupService> logger)
{
    public const string CacheKeyPrefix = "isbn-lookup:";

    public async Task<IsbnLookupResponse> LookupByIsbnAsync(
        string rawIsbn,
        CancellationToken cancellationToken = default)
    {
        if (!IsbnHelper.TryNormalizeAndValidate(rawIsbn, out var normalizedIsbn))
        {
            throw new BadRequestException("ISBN không hợp lệ. Vui lòng nhập đúng mã ISBN-10 hoặc ISBN-13.");
        }

        var trimmedInput = rawIsbn.Trim();
        var cacheKey = $"{CacheKeyPrefix}{normalizedIsbn}";
        if (options.Value.CacheMinutes > 0 &&
            memoryCache.TryGetValue<IsbnLookupResponse>(cacheKey, out var cached) &&
            cached is not null)
        {
            return cached with { Isbn = trimmedInput };
        }

        var (fallbackApiKey, fallbackOpenLibraryEndpoint) =
            await systemSettingsService.GetBookMetadataFallbackConfigAsync(cancellationToken);

        var apiKey = !string.IsNullOrWhiteSpace(options.Value.GoogleBooksApiKey)
            ? options.Value.GoogleBooksApiKey.Trim()
            : fallbackApiKey;

        var googleResult = await providerClient.SearchGoogleBooksAsync(normalizedIsbn, apiKey, cancellationToken);
        if (googleResult.Succeeded && googleResult.Candidates.Count > 0)
        {
            var response = new IsbnLookupResponse(
                Isbn: trimmedInput,
                NormalizedIsbn: normalizedIsbn,
                Source: MetadataSource.GOOGLE_BOOKS,
                FallbackUsed: false,
                ProviderUnavailable: false,
                WarningMessage: null,
                Candidates: googleResult.Candidates);

            CacheIfEnabled(cacheKey, response);
            return response;
        }

        var openLibraryResult = await providerClient.SearchOpenLibraryAsync(
            normalizedIsbn,
            fallbackOpenLibraryEndpoint,
            cancellationToken);

        if (openLibraryResult.Succeeded && openLibraryResult.Candidates.Count > 0)
        {
            var warning = googleResult.Succeeded
                ? "Không tìm thấy trên Google Books; đã lấy gợi ý từ Open Library."
                : "Google Books tạm thời không phản hồi; đã lấy gợi ý dự phòng từ Open Library.";

            var response = new IsbnLookupResponse(
                Isbn: trimmedInput,
                NormalizedIsbn: normalizedIsbn,
                Source: MetadataSource.OPEN_LIBRARY,
                FallbackUsed: true,
                ProviderUnavailable: false,
                WarningMessage: warning,
                Candidates: openLibraryResult.Candidates);

            CacheIfEnabled(cacheKey, response);
            return response;
        }

        if (!googleResult.Succeeded && !openLibraryResult.Succeeded)
        {
            logger.LogWarning(
                "Both book metadata providers failed for ISBN {Isbn} (Google: {GoogleError}, OpenLibrary: {OpenLibraryError}).",
                normalizedIsbn,
                googleResult.ErrorDetail ?? "error",
                openLibraryResult.ErrorDetail ?? "error");

            return new IsbnLookupResponse(
                Isbn: trimmedInput,
                NormalizedIsbn: normalizedIsbn,
                Source: null,
                FallbackUsed: true,
                ProviderUnavailable: true,
                WarningMessage: "Dịch vụ tra cứu Google Books và Open Library tạm thời không khả dụng. Vui lòng nhập thông tin ấn bản thủ công.",
                Candidates: []);
        }

        var emptyResponse = new IsbnLookupResponse(
            Isbn: trimmedInput,
            NormalizedIsbn: normalizedIsbn,
            Source: null,
            FallbackUsed: true,
            ProviderUnavailable: false,
            WarningMessage: "Không tìm thấy dữ liệu sách khớp với ISBN này trên Google Books hoặc Open Library. Vui lòng nhập thông tin thủ công.",
            Candidates: []);

        // Cache empty misses only when both providers responded cleanly.
        if (googleResult.Succeeded && openLibraryResult.Succeeded)
        {
            CacheIfEnabled(cacheKey, emptyResponse);
        }

        return emptyResponse;
    }

    private void CacheIfEnabled(string cacheKey, IsbnLookupResponse response)
    {
        if (options.Value.CacheMinutes <= 0)
        {
            return;
        }

        memoryCache.Set(cacheKey, response, TimeSpan.FromMinutes(options.Value.CacheMinutes));
    }
}
