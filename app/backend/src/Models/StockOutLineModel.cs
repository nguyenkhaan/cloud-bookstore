using System.ComponentModel.DataAnnotations;
using backend.src.Models.Enums;

namespace backend.src.Models;

public class StockOutLineModel
{
    [Key] public Guid Id { get; set; } = Guid.NewGuid();
    public Guid StockOutId { get; set; }
    public Guid CopyId { get; set; }
    [MaxLength(30)] public string CopyBarcode { get; set; } = string.Empty;
    [MaxLength(255)] public string TitleName { get; set; } = string.Empty;
    public ConditionGrade ConditionGrade { get; set; }
    [MaxLength(500)] public string? ConditionNote { get; set; }
    public long CostPrice { get; set; }
    public BookCopyStatus PreviousStatus { get; set; }
    public BookCopyStatus TargetStatus { get; set; }
    [MaxLength(500)] public string? LineReason { get; set; }
}
