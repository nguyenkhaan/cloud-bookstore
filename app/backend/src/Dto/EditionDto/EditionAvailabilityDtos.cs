using backend.src.Models.Enums;

namespace backend.src.Dto.EditionDto;

public record AvailableCopySearchQuery(
    string? Search = null,
    string? Channel = null,
    int Limit = 8
)
{
    public const int MaxLimit = 20;

    public int Limit { get; init; } = Limit < 1 ? 8 : (Limit > MaxLimit ? MaxLimit : Limit);
}

public record AvailableCopyResponse(
    Guid CopyId,
    string CopyBarcode,
    string? ShelfCode,
    ConditionGrade ConditionGrade,
    BookChannelAvailability Availability,
    long? SellingPrice,
    long? RentalRate,
    bool CanSell,
    bool CanRent
);

/// <summary>One transactable copy with its edition context, for the POS CopyBarcode combobox.</summary>
public record AvailableCopySearchItemResponse(
    Guid CopyId,
    string CopyBarcode,
    string? ShelfCode,
    ConditionGrade ConditionGrade,
    BookChannelAvailability Availability,
    long? SellingPrice,
    long? RentalRate,
    bool CanSell,
    bool CanRent,
    Guid EditionId,
    string TitleName,
    string? VolumeLabel,
    string? EditionStatement,
    string? Isbn,
    int EditionAvailableForSale,
    int EditionAvailableForRental
);

public record EditionAvailabilityDetailResponse(
    Guid EditionId,
    Guid TitleId,
    string TitleName,
    string? VolumeLabel,
    string? Author,
    string? EditionStatement,
    string? Isbn,
    string? Publisher,
    short? PublishYear,
    int AvailableForSale,
    int AvailableForRental,
    IReadOnlyList<AvailableCopyResponse> Copies
);
