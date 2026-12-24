using backend.src.Models.Enums;

namespace backend.src.Dto.PaymentDto;

public sealed record CreatePaymentRequest(
    string IdempotencyKey,
    PaymentDirection Direction,
    PaymentType PaymentType,
    PaymentMethod Method,
    long? Amount,
    long? CashReceived,
    Guid? SaleInvoiceId = null,
    Guid? RentalSlipId = null,
    Guid? ReturnId = null,
    Guid? StockReceiptId = null,
    Guid? WorkRecordId = null,
    string? Note = null);

public sealed record CreatePayOsLinkRequest(bool ForceRegenerate = false, string? ReturnUrl = null, string? CancelUrl = null);

public sealed record ResolvePaymentReconciliationRequest(
    PaymentReconciliationAction Action,
    string Reason,
    Guid? TargetPaymentId = null);

public sealed record PaymentQuery(
    string? Search = null,
    PaymentDirection? Direction = null,
    PaymentType? PaymentType = null,
    PaymentMethod? Method = null,
    PaymentStatus? Status = null,
    DateTime? FromUtc = null,
    DateTime? ToUtc = null,
    int Page = 1,
    int PageSize = 20);

public sealed record RequestPaymentReversalRequest(string Reason);

public sealed record PayOsWebhookDataInput(
    string ExternalEventId,
    bool Success,
    string Code,
    long OrderCode,
    long Amount,
    string? Description,
    string? AccountNumber,
    string? Reference,
    string? PaymentLinkId,
    string? TransactionDateTime);
