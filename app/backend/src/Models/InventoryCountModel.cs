using System.ComponentModel.DataAnnotations;
using backend.src.Models.Enums;

namespace backend.src.Models;

public class InventoryCountModel
{
    [Key] public Guid Id { get; set; } = Guid.NewGuid();
    [MaxLength(30)] public string CountCode { get; set; } = string.Empty;
    [MaxLength(150)] public string ScopeLabel { get; set; } = string.Empty;
    [MaxLength(30)] public string? ShelfCode { get; set; }
    public Guid? CategoryId { get; set; }
    public Guid? SeriesId { get; set; }
    public InventoryCountStatus Status { get; set; } = InventoryCountStatus.IN_PROGRESS;
    public int ExpectedCount { get; set; }
    public int ScannedCount { get; set; }
    public int VarianceCount { get; set; }
    [MaxLength(500)] public string? Note { get; set; }
    public Guid CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public Guid? ClosedBy { get; set; }
    public DateTime? ClosedAt { get; set; }
}
