using backend.src.Models.Enums;

namespace backend.src.Dto.SaleDto;

public record SaleCustomerSummaryResponse(
    Guid Id,
    string FullName,
    string Phone,
    MembershipTierName TierName,
    decimal SaleDiscountPct,
    long EligibleSpend);

public record SaleInvoiceLineResponse(
    Guid Id,
    Guid CopyId,
    string CopyBarcode,
    Guid EditionId,
    Guid TitleId,
    string TitleName,
    string? VolumeLabel,
    string? Publisher,
    short? PublishYear,
    ConditionGrade ConditionGrade,
    long ListPrice,
    decimal DiscountPct,
    long DiscountAmount,
    long FinalPrice,
    SaleInvoiceLineStatus Status);

public record SalePaymentSummaryResponse(
    Guid Id,
    string PaymentNo,
    PaymentMethod Method,
    PaymentStatus Status,
    long Amount,
    long? CashReceived,
    long ChangeAmount,
    long? PayOsOrderCode,
    string? PayOsPaymentLinkId,
    string? BankReference,
    DateTime CreatedAt,
    DateTime? PaidAt);

public record SaleInvoiceSummaryResponse(
    Guid Id,
    string? InvoiceNo,
    SaleInvoiceStatus Status,
    Guid CashSessionId,
    Guid? CustomerId,
    string? CustomerName,
    string? CustomerPhone,
    bool IsWalkIn,
    long Subtotal,
    long DiscountTotal,
    long TotalPayable,
    int LineCount,
    PaymentMethod? PrimaryPaymentMethod,
    Guid CreatedBy,
    string? CreatedByName,
    DateTime CreatedAt,
    DateTime? PaidAt,
    bool IsWithinReversalWindow,
    bool HasReversedLines);

public record SaleInvoiceDetailResponse(
    Guid Id,
    string? InvoiceNo,
    SaleInvoiceStatus Status,
    Guid CashSessionId,
    Guid? CustomerId,
    bool IsWalkIn,
    SaleCustomerSummaryResponse? Customer,
    MembershipTierName AppliedTierName,
    decimal AppliedDiscountPct,
    long Subtotal,
    long DiscountTotal,
    long TotalPayable,
    Guid CreatedBy,
    string? CreatedByName,
    DateTime CreatedAt,
    DateTime? PaidAt,
    bool IsWithinReversalWindow,
    bool HasReversedLines,
    IReadOnlyList<SaleInvoiceLineResponse> Lines,
    IReadOnlyList<SalePaymentSummaryResponse> Payments);

public record SaleQuoteLineResponse(
    Guid LineId,
    Guid CopyId,
    string CopyBarcode,
    string TitleName,
    string? VolumeLabel,
    long SnapshotListPrice,
    long CurrentListPrice,
    decimal DiscountPct,
    long DiscountAmount,
    long FinalPrice,
    bool PriceChangedSinceScan);

public record SaleQuoteResponse(
    Guid InvoiceId,
    SaleInvoiceStatus Status,
    Guid? PreviewCustomerId,
    bool IsWalkIn,
    MembershipTierName AppliedTierName,
    decimal AppliedDiscountPct,
    bool AppliedToDraft,
    long Subtotal,
    long DiscountTotal,
    long TotalPayable,
    IReadOnlyList<SaleQuoteLineResponse> Lines);
