using backend.src.Dto.EditionDto;

namespace backend.src.Infrastructure.BookMetadata;

public sealed record BookMetadataProviderResult(
    bool Succeeded,
    IReadOnlyList<IsbnLookupCandidateDto> Candidates,
    string? ErrorDetail = null
);

public interface IBookMetadataProviderClient
{
    Task<BookMetadataProviderResult> SearchGoogleBooksAsync(
        string normalizedIsbn,
        string? apiKey,
        CancellationToken cancellationToken = default);

    Task<BookMetadataProviderResult> SearchOpenLibraryAsync(
        string normalizedIsbn,
        string? openLibraryEndpointOverride,
        CancellationToken cancellationToken = default);
}
