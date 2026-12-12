using backend.src.Models.Enums;

namespace backend.src.Dto.InventoryCheckDto;

public record CreateInventoryCheckRequest(IReadOnlyList<string>? CopyBarcodes);
public record ScanInventoryCheckRequest(string? CopyBarcode, BookCopyStatus? ObservedStatus);
public record InventoryCheckCopyResponse(Guid Id, string CopyBarcode, BookCopyStatus ExpectedStatus,
    BookCopyStatus? ObservedStatus, bool IsFound, InventoryVarianceType? VarianceType, Guid? AdjustmentRequestId);
public record InventoryCheckBatchResponse(Guid Id, string Status, DateTime CreatedAt, DateTime? ClosedAt,
    int Total, int Scanned, IReadOnlyList<InventoryCheckCopyResponse> Copies);
