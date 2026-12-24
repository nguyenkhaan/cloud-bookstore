using System.ComponentModel.DataAnnotations;
using backend.src.Models.Enums;

namespace backend.src.Models;

public class InventoryCountLineModel
{
    [Key] public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CountId { get; set; }
    public Guid CopyId { get; set; }
    [MaxLength(30)] public string CopyBarcode { get; set; } = string.Empty;
    public BookCopyStatus PreviousStatus { get; set; }
    public BookCopyStatus ExpectedStatus { get; set; }
    public bool IsScanned { get; set; }
    public DateTime? ScannedAt { get; set; }
    public Guid? ScannedBy { get; set; }
    public BookCopyStatus? ObservedStatus { get; set; }
    public InventoryVarianceType? VarianceType { get; set; }
    [MaxLength(500)] public string? Note { get; set; }
}
