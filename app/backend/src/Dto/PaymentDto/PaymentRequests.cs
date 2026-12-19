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

public sealed record GenerateVietQrRequest(bool ForceRegenerate = false);

public sealed record ResolvePaymentReconciliationRequest(
    PaymentReconciliationAction Action,
    string Reason,
    Guid? TargetPaymentId = null);

public sealed record PaymentWebhookRequest(
    string ExternalEventId,
    string? TransferType,
    long Amount,
    string? AccountNo,
    string? Reference,
    string? BankReference);
