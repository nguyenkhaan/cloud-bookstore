using System.Net;
using System.Text;
using backend.src.Data;
using backend.src.Dto.EditionDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Infrastructure.BookMetadata;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace backend.Tests.Services;

public sealed class BookMetadataLookupServiceTests
{
    [Theory]
    [InlineData("978-0-13-235088-4", "9780132350884")]
    [InlineData("978 0 13 235088 4", "9780132350884")]
    [InlineData("0-306-40615-2", "0306406152")]
    [InlineData("0-8044-2957-x", "080442957X")]
    public void IsbnHelper_accepts_valid_isbn10_and_isbn13(string raw, string expected)
    {
        Assert.True(IsbnHelper.TryNormalizeAndValidate(raw, out var normalized));
        Assert.Equal(expected, normalized);
    }

    [Theory]
    [InlineData("")]
    [InlineData("12345")]
    [InlineData("9780132350885")]
    [InlineData("0306406153")]
    [InlineData("9770132350884")]
    [InlineData("ABCDEFGHIJ")]
    public async Task LookupByIsbnAsync_rejects_invalid_isbn_with_bad_request(string raw)
    {
        var (service, _) = CreateService(new FakeProviderClient());
        await Assert.ThrowsAsync<BadRequestException>(() => service.LookupByIsbnAsync(raw));
    }

    [Fact]
    public async Task LookupByIsbnAsync_returns_google_books_and_caches_successful_lookup()
    {
        var fake = new FakeProviderClient
        {
            GoogleHandler = _ => new BookMetadataProviderResult(true, [SampleCandidate(MetadataSource.GOOGLE_BOOKS)])
        };
        var (service, _) = CreateService(fake);

        var first = await service.LookupByIsbnAsync("978-0-13-235088-4");
        var second = await service.LookupByIsbnAsync("9780132350884");

        Assert.Equal(MetadataSource.GOOGLE_BOOKS, first.Source);
        Assert.False(first.FallbackUsed);
        Assert.False(first.ProviderUnavailable);
        Assert.Null(first.WarningMessage);
        Assert.Single(first.Candidates);
        Assert.Equal("978-0-13-235088-4", first.Isbn);
        Assert.Equal("9780132350884", second.Isbn);
        Assert.Equal(1, fake.GoogleCalls);
        Assert.Equal(0, fake.OpenLibraryCalls);
    }

    [Fact]
    public async Task LookupByIsbnAsync_falls_back_to_open_library_when_google_returns_empty()
    {
        var fake = new FakeProviderClient
        {
            GoogleHandler = _ => new BookMetadataProviderResult(true, []),
            OpenLibraryHandler = _ => new BookMetadataProviderResult(true, [SampleCandidate(MetadataSource.OPEN_LIBRARY)])
        };
        var (service, _) = CreateService(fake);

        var result = await service.LookupByIsbnAsync("9780132350884");

        Assert.Equal(MetadataSource.OPEN_LIBRARY, result.Source);
        Assert.True(result.FallbackUsed);
        Assert.False(result.ProviderUnavailable);
        Assert.NotNull(result.WarningMessage);
        Assert.Single(result.Candidates);
        Assert.Equal(1, fake.GoogleCalls);
        Assert.Equal(1, fake.OpenLibraryCalls);
    }

    [Fact]
    public async Task LookupByIsbnAsync_falls_back_to_open_library_when_google_fails()
    {
        var fake = new FakeProviderClient
        {
            GoogleHandler = _ => new BookMetadataProviderResult(false, [], "Google Books HTTP 429"),
            OpenLibraryHandler = _ => new BookMetadataProviderResult(true, [SampleCandidate(MetadataSource.OPEN_LIBRARY)])
        };
        var (service, _) = CreateService(fake);

        var result = await service.LookupByIsbnAsync("9780132350884");

        Assert.Equal(MetadataSource.OPEN_LIBRARY, result.Source);
        Assert.True(result.FallbackUsed);
        Assert.False(result.ProviderUnavailable);
        Assert.Contains("Google Books", result.WarningMessage);
        Assert.Single(result.Candidates);
    }

    [Fact]
    public async Task LookupByIsbnAsync_returns_provider_unavailable_without_caching_when_both_fail()
    {
        var fake = new FakeProviderClient
        {
            GoogleHandler = _ => new BookMetadataProviderResult(false, [], "Timeout"),
            OpenLibraryHandler = _ => new BookMetadataProviderResult(false, [], "HTTP 503")
        };
        var (service, _) = CreateService(fake);

        var first = await service.LookupByIsbnAsync("9780132350884");
        var second = await service.LookupByIsbnAsync("9780132350884");

        Assert.Null(first.Source);
        Assert.True(first.FallbackUsed);
        Assert.True(first.ProviderUnavailable);
        Assert.Empty(first.Candidates);
        Assert.NotNull(first.WarningMessage);
        Assert.True(second.ProviderUnavailable);
        Assert.Equal(2, fake.GoogleCalls);
        Assert.Equal(2, fake.OpenLibraryCalls);
    }

    [Fact]
    public async Task LookupByIsbnAsync_caches_clean_empty_miss_when_both_providers_succeed()
    {
        var fake = new FakeProviderClient
        {
            GoogleHandler = _ => new BookMetadataProviderResult(true, []),
            OpenLibraryHandler = _ => new BookMetadataProviderResult(true, [])
        };
        var (service, _) = CreateService(fake);

        var first = await service.LookupByIsbnAsync("9780132350884");
        var second = await service.LookupByIsbnAsync("9780132350884");

        Assert.Null(first.Source);
        Assert.False(first.ProviderUnavailable);
        Assert.Empty(first.Candidates);
        Assert.NotNull(second.WarningMessage);
        Assert.Equal(1, fake.GoogleCalls);
        Assert.Equal(1, fake.OpenLibraryCalls);
    }

    [Fact]
    public async Task HttpClient_parses_google_books_payload_upgrades_thumbnail_and_checks_vnd_price()
    {
        const string json = """
        {
          "items": [
            {
              "id": "gb-1",
              "volumeInfo": {
                "title": "Clean Code",
                "subtitle": "A Handbook",
                "authors": ["Robert C. Martin"],
                "publisher": "Prentice Hall",
                "publishedDate": "2008-08-01",
                "industryIdentifiers": [
                  { "type": "ISBN_10", "identifier": "0132350882" },
                  { "type": "ISBN_13", "identifier": "9780132350884" }
                ],
                "printType": "BOOK",
                "pageCount": 464,
                "language": "en",
                "description": "Agile software craftsmanship",
                "categories": ["Computers"],
                "imageLinks": {
                  "thumbnail": "http://books.google.com/books/content?id=gb-1&printsec=frontcover"
                }
              },
              "saleInfo": {
                "listPrice": { "amount": 240000.4, "currencyCode": "VND" }
              }
            },
            {
              "id": "gb-2",
              "volumeInfo": {
                "title": "Clean Code USD",
                "saleInfo": {}
              },
              "saleInfo": {
                "listPrice": { "amount": 49.99, "currencyCode": "USD" }
              }
            }
          ]
        }
        """;

        Uri? capturedUri = null;
        var handler = new StubHttpMessageHandler(req =>
        {
            capturedUri = req.RequestUri;
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(json, Encoding.UTF8, "application/json")
            };
        });

        var client = new BookMetadataHttpClient(
            new HttpClient(handler),
            Options.Create(new BookMetadataOptions()),
            NullLogger<BookMetadataHttpClient>.Instance);

        var result = await client.SearchGoogleBooksAsync("9780132350884", null);

        Assert.True(result.Succeeded);
        Assert.NotNull(capturedUri);
        Assert.DoesNotContain("key=", capturedUri!.Query, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(2, result.Candidates.Count);

        var first = result.Candidates[0];
        Assert.Equal(MetadataSource.GOOGLE_BOOKS, first.Source);
        Assert.Equal("Clean Code", first.Title);
        Assert.Equal((short)2008, first.PublishYear);
        Assert.Equal("0132350882", first.Isbn10);
        Assert.Equal("9780132350884", first.Isbn13);
        Assert.Equal(464, first.PageCount);
        Assert.StartsWith("https://books.google.com/", first.CoverThumbnailUrl, StringComparison.Ordinal);
        Assert.Equal(240000L, first.SuggestedCoverPriceVnd);

        Assert.Null(result.Candidates[1].SuggestedCoverPriceVnd);
    }

    [Fact]
    public async Task HttpClient_parses_open_library_and_blocks_non_openlibrary_override_hosts()
    {
        const string json = """
        {
          "ISBN:9780132350884": {
            "key": "/books/OL123M",
            "title": "Clean Code",
            "authors": [{ "name": "Robert C. Martin" }],
            "publishers": [{ "name": "Prentice Hall" }],
            "publish_date": "August 2008",
            "identifiers": { "isbn_10": ["0132350882"], "isbn_13": ["9780132350884"] },
            "physical_format": "Paperback",
            "number_of_pages": 464,
            "subjects": [{ "name": "Software Engineering" }],
            "cover": { "medium": "http://covers.openlibrary.org/b/id/1-M.jpg" }
          }
        }
        """;

        Uri? capturedUri = null;
        var handler = new StubHttpMessageHandler(req =>
        {
            capturedUri = req.RequestUri;
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(json, Encoding.UTF8, "application/json")
            };
        });

        var client = new BookMetadataHttpClient(
            new HttpClient(handler),
            Options.Create(new BookMetadataOptions()),
            NullLogger<BookMetadataHttpClient>.Instance);

        var result = await client.SearchOpenLibraryAsync(
            "9780132350884",
            "https://evil.example.com/api/books");

        Assert.True(result.Succeeded);
        Assert.NotNull(capturedUri);
        Assert.Equal("openlibrary.org", capturedUri!.Host);
        var candidate = Assert.Single(result.Candidates);
        Assert.Equal(MetadataSource.OPEN_LIBRARY, candidate.Source);
        Assert.Equal("Clean Code", candidate.Title);
        Assert.Equal((short)2008, candidate.PublishYear);
        Assert.Equal("Paperback", candidate.Format);
        Assert.StartsWith("https://covers.openlibrary.org/", candidate.CoverThumbnailUrl, StringComparison.Ordinal);
    }

    private static (BookMetadataLookupService Service, IMemoryCache Cache) CreateService(
        FakeProviderClient fake,
        BookMetadataOptions? options = null)
    {
        var dbOptions = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .Options;
        var db = new AppDbContext(dbOptions);
        var settings = new SystemSettingsService(
            db,
            TimeProvider.System,
            new EphemeralDataProtectionProvider(),
            new RolePermissionService(db));
        var cache = new MemoryCache(new MemoryCacheOptions());
        var service = new BookMetadataLookupService(
            fake,
            settings,
            Options.Create(options ?? new BookMetadataOptions()),
            cache,
            NullLogger<BookMetadataLookupService>.Instance);
        return (service, cache);
    }

    private static IsbnLookupCandidateDto SampleCandidate(MetadataSource source) => new(
        Source: source,
        ExternalId: "id-1",
        Title: "Clean Code",
        Subtitle: null,
        Authors: ["Robert C. Martin"],
        Publisher: "Prentice Hall",
        PublishYear: 2008,
        Isbn10: "0132350882",
        Isbn13: "9780132350884",
        Format: "BOOK",
        PageCount: 464,
        Language: "en",
        Description: "Desc",
        Categories: ["Tech"],
        CoverThumbnailUrl: "https://example.com/cover.jpg",
        SuggestedCoverPriceVnd: 240000);

    private sealed class FakeProviderClient : IBookMetadataProviderClient
    {
        public int GoogleCalls { get; private set; }
        public int OpenLibraryCalls { get; private set; }
        public Func<string, BookMetadataProviderResult> GoogleHandler { get; init; } =
            _ => new BookMetadataProviderResult(true, []);
        public Func<string, BookMetadataProviderResult> OpenLibraryHandler { get; init; } =
            _ => new BookMetadataProviderResult(true, []);

        public Task<BookMetadataProviderResult> SearchGoogleBooksAsync(
            string normalizedIsbn,
            string? apiKey,
            CancellationToken cancellationToken = default)
        {
            GoogleCalls++;
            return Task.FromResult(GoogleHandler(normalizedIsbn));
        }

        public Task<BookMetadataProviderResult> SearchOpenLibraryAsync(
            string normalizedIsbn,
            string? openLibraryEndpointOverride,
            CancellationToken cancellationToken = default)
        {
            OpenLibraryCalls++;
            return Task.FromResult(OpenLibraryHandler(normalizedIsbn));
        }
    }

    private sealed class StubHttpMessageHandler(Func<HttpRequestMessage, HttpResponseMessage> handler)
        : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
            => Task.FromResult(handler(request));
    }
}
