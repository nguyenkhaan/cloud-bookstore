using backend.src.Models.Enums;

namespace backend.src.Dto.EditionDto;

public record IsbnLookupCandidateDto(
    MetadataSource Source,
    string? ExternalId,
    string Title,
    string? Subtitle,
    IReadOnlyList<string> Authors,
    string? Publisher,
    short? PublishYear,
    string? Isbn10,
    string? Isbn13,
    string? Format,
    int? PageCount,
    string? Language,
    string? Description,
    IReadOnlyList<string> Categories,
    string? CoverThumbnailUrl,
    long? SuggestedCoverPriceVnd
);

public record IsbnLookupResponse(
    string Isbn,
    string NormalizedIsbn,
    MetadataSource? Source,
    bool FallbackUsed,
    bool ProviderUnavailable,
    string? WarningMessage,
    IReadOnlyList<IsbnLookupCandidateDto> Candidates
);
