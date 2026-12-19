using System.ComponentModel.DataAnnotations;
using backend.src.Models.Enums;

namespace backend.src.Models;

public class CashSessionAdjustmentModel
{
    [Key] public Guid Id { get; set; } = Guid.NewGuid();
    [MaxLength(24)] public string AdjustmentNo { get; set; } = string.Empty;
    [MaxLength(80)] public string? IdempotencyKey { get; set; }
    public Guid CashSessionId { get; set; }
    public CashAdjustmentDirection Direction { get; set; }
    public long Amount { get; set; }
    [MaxLength(500)] public string Reason { get; set; } = string.Empty;
    public CashAdjustmentStatus Status { get; set; } = CashAdjustmentStatus.PENDING_APPROVAL;
    public bool IsPostClose { get; set; }
    public Guid RequestedBy { get; set; }
    public DateTime RequestedAt { get; set; } = DateTime.UtcNow;
    public Guid? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
    [MaxLength(500)] public string? ReviewNote { get; set; }
}
