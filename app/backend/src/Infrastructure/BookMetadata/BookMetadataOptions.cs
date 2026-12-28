namespace backend.src.Infrastructure.BookMetadata;

public sealed class BookMetadataOptions
{
    public const string SectionName = "BookMetadata";

    public string GoogleBooksBaseUrl { get; set; } = "https://www.googleapis.com/books/v1/";
    public string GoogleBooksApiKey { get; set; } = "";
    public string OpenLibraryBaseUrl { get; set; } = "https://openlibrary.org/";
    public int TimeoutSeconds { get; set; } = 8;
    public int CacheMinutes { get; set; } = 15;
}
