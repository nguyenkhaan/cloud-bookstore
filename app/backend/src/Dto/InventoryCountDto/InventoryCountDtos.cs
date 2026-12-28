using backend.src.Models.Enums;

namespace backend.src.Dto.InventoryCountDto;

public record InventoryCountQuery(
    string? Search = null,
    InventoryCountStatus? Status = null,
    int Page = 1,
    int PageSize = 20
)
{
    public int Page { get; init; } = Page < 1 ? 1 : Page;
    public int PageSize { get; init; } = PageSize < 1 ? 20 : (PageSize > 100 ? 100 : PageSize);
}

public record CreateInventoryCountRequest(
    string? ScopeLabel = null,
    string? ShelfCode = null,
    Guid? CategoryId = null,
    Guid? SeriesId = null,
    IReadOnlyList<Guid>? CopyIds = null,
    string? Note = null,
    IReadOnlyList<string>? CopyBarcodes = null
);

public record ScanInventoryCountLineRequest(
    string CopyBarcode,
    BookCopyStatus? ObservedStatus = null,
    string? Note = null
);

public record CloseInventoryCountRequest(
    bool CreateAdjustmentRequestsForVariances = true,
    string? Note = null
);

public record InventoryCountLineResponse(
    Guid Id,
    Guid CopyId,
    string CopyBarcode,
    string TitleName,
    BookCopyStatus PreviousStatus,
    BookCopyStatus ExpectedStatus,
    bool IsScanned,
    DateTime? ScannedAt,
    Guid? ScannedBy,
    BookCopyStatus? ObservedStatus,
    InventoryVarianceType? VarianceType,
    string? Note
);

public record InventoryCountSummaryResponse(
    Guid Id,
    string CountCode,
    string ScopeLabel,
    string? ShelfCode,
    Guid? CategoryId,
    Guid? SeriesId,
    InventoryCountStatus Status,
    int ExpectedCount,
    int ScannedCount,
    int VarianceCount,
    string? Note,
    Guid CreatedBy,
    string CreatedByName,
    DateTime CreatedAt,
    Guid? ClosedBy,
    string? ClosedByName,
    DateTime? ClosedAt
);

public record InventoryCountDetailResponse(
    Guid Id,
    string CountCode,
    string ScopeLabel,
    string? ShelfCode,
    Guid? CategoryId,
    Guid? SeriesId,
    InventoryCountStatus Status,
    int ExpectedCount,
    int ScannedCount,
    int VarianceCount,
    int CreatedAdjustmentRequestCount,
    string? Note,
    Guid CreatedBy,
    string CreatedByName,
    DateTime CreatedAt,
    Guid? ClosedBy,
    string? ClosedByName,
    DateTime? ClosedAt,
    IReadOnlyList<InventoryCountLineResponse> Lines
);
