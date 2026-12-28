namespace backend.src.Models.Enums;

public enum PaymentWebhookOutcome
{
    MATCHED,
    RECONCILIATION_REQUIRED,
    IGNORED_OUTBOUND,
    DUPLICATE
}
