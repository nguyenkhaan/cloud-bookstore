using System.ComponentModel.DataAnnotations;
using backend.src.Models.Enums;

namespace backend.src.Models;

public class ApprovalRequestModel
{
    [Key] public Guid Id { get; set; } = Guid.NewGuid();
    [MaxLength(40)] public string RequestType { get; set; } = string.Empty;
    [MaxLength(50)] public string SourceEntityType { get; set; } = string.Empty;
    public Guid SourceEntityId { get; set; }
    [MaxLength(50)] public string ReferenceCode { get; set; } = string.Empty;
    [MaxLength(255)] public string TitleName { get; set; } = string.Empty;
    public long Amount { get; set; }
    [MaxLength(1000)] public string Reason { get; set; } = string.Empty;
    [MaxLength(2000)] public string? Details { get; set; }
    public ApprovalStatus Status { get; set; } = ApprovalStatus.PENDING_APPROVAL;
    public Guid RequestedBy { get; set; }
    public DateTime RequestedAt { get; set; } = DateTime.UtcNow;
    public Guid? DecidedBy { get; set; }
    public DateTime? DecidedAt { get; set; }
    [MaxLength(1000)] public string? DecisionReason { get; set; }
}
