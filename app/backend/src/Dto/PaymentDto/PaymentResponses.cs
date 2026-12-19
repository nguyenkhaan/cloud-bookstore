using backend.src.Models.Enums;

namespace backend.src.Dto.PaymentDto;

public sealed record PaymentSourceLineDto(Guid Id, string CopyBarcode, string TitleName, long ListPrice,
    decimal DiscountPct, long DiscountAmount, long FinalPrice);

public sealed record PaymentSourceSummaryDto(PaymentType SourceType, Guid SourceId, string? SourceCode,
    string SourceStatus, string? CustomerName, string? CustomerTier, long Subtotal, long DiscountTotal,
    long TotalPayable, IReadOnlyList<PaymentSourceLineDto> Lines);

public sealed record PaymentDetailResponse(Guid Id, string PaymentNo, string IdempotencyKey,
    PaymentDirection Direction, PaymentType PaymentType, PaymentMethod Method, PaymentStatus Status,
    long Amount, long? CashReceived, long ChangeAmount, Guid? CashSessionId, Guid? SaleInvoiceId,
    Guid? RentalSlipId, Guid? ReturnId, Guid? StockReceiptId, Guid? WorkRecordId, string? QrReference,
    string? QrPayload, string? QrImageUrl, DateTime? QrExpiresAt, string? BankName, string? BankBin,
    string? AccountNo, string? AccountHolder, string? BankReference, DateTime CreatedAt, DateTime? PaidAt,
    bool IsExpired, bool HasReconciliationIssue, string? ReconciliationReason,
    PaymentSourceSummaryDto? SourceSummary);

public sealed record VietQrResponse(Guid PaymentId, string PaymentNo, PaymentStatus Status, long Amount,
    string QrReference, string QrPayload, string QrImageUrl, string BankName, string BankBin,
    string AccountNo, string AccountHolder, DateTime QrExpiresAt, short ExpireMinutes);

public sealed record PaymentWebhookAckResponse(Guid EventId, string Provider, string ExternalEventId,
    string Outcome, string? MismatchReason, bool Duplicate, Guid? PaymentId, string? PaymentStatus);

public sealed record PaymentReconciliationItemResponse(Guid EventId, string Provider, string ExternalEventId,
    DateTime ReceivedAt, long Amount, string? AccountNo, string? BankReference, string? TransferContent, string? ExtractedQrReference, Guid? PaymentId,
    string? PaymentNo, string? MismatchReason, string? Status, Guid? ResolvedBy, DateTime? ResolvedAt,
    string? ResolutionNote);

public sealed record PaymentReconciliationPageResponse(IReadOnlyList<PaymentReconciliationItemResponse> Items,
    int Page, int PageSize, int TotalCount, int PendingCount);
