using System.ComponentModel.DataAnnotations;
using backend.src.Models.Enums;

namespace backend.src.Models;

public class StockOutModel
{
    [Key] public Guid Id { get; set; } = Guid.NewGuid();
    [MaxLength(30)] public string Code { get; set; } = string.Empty;
    [MaxLength(40)] public string StockOutType { get; set; } = string.Empty;
    [MaxLength(120)] public string StockOutTypeLabel { get; set; } = string.Empty;
    public BookCopyStatus TargetStatus { get; set; }
    public ApprovalStatus Status { get; set; } = ApprovalStatus.PENDING_APPROVAL;
    [MaxLength(500)] public string Reason { get; set; } = string.Empty;
    [MaxLength(255)] public string? EvidenceFileName { get; set; }
    public long TotalCost { get; set; }
    public Guid CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public Guid? ApprovedBy { get; set; }
    public DateTime? ApprovedAt { get; set; }
    [MaxLength(500)] public string? DecisionReason { get; set; }
    public Guid? ConfirmedBy { get; set; }
    public DateTime? ConfirmedAt { get; set; }
}
