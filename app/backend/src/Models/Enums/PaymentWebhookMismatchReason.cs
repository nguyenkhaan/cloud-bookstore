namespace backend.src.Models.Enums;

public enum PaymentWebhookMismatchReason
{
    REFERENCE_NOT_FOUND,
    ACCOUNT_MISMATCH,
    UNDERPAID,
    OVERPAID,
    EXPIRED_LATE,
    INVALID_PAYMENT_STATE,
    ALREADY_SETTLED
}
