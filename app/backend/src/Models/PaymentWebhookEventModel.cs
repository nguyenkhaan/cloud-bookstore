using System.ComponentModel.DataAnnotations;
using backend.src.Models.Enums;

namespace backend.src.Models;

public sealed class PaymentWebhookEventModel
{
    [Key] public Guid Id { get; set; } = Guid.NewGuid();
    [MaxLength(30)] public string Provider { get; set; } = string.Empty;
    [MaxLength(120)] public string ExternalEventId { get; set; } = string.Empty;
    public PaymentWebhookOutcome ProcessingOutcome { get; set; }
    public PaymentWebhookMismatchReason? MismatchReason { get; set; }
    public PaymentReconciliationStatus? ReconciliationStatus { get; set; }
    public Guid? PaymentId { get; set; }
    public long Amount { get; set; }
    [MaxLength(80)] public string? AccountNo { get; set; }
    [MaxLength(80)] public string? BankReference { get; set; }
    [MaxLength(500)] public string? TransferContent { get; set; }
    public long? PayOsOrderCode { get; set; }
    [MaxLength(120)] public string? PayOsPaymentLinkId { get; set; }
    public DateTime ReceivedAt { get; set; } = DateTime.UtcNow;
    public Guid? ResolvedBy { get; set; }
    public DateTime? ResolvedAt { get; set; }
    [MaxLength(500)] public string? ResolutionNote { get; set; }
}
