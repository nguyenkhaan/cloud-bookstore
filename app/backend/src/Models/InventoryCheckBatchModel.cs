using System.ComponentModel.DataAnnotations;

namespace backend.src.Models;

public class InventoryCheckBatchModel
{
    [Key] public Guid Id { get; set; } = Guid.NewGuid();
    public string Status { get; set; } = "OPEN";
    public Guid CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ClosedAt { get; set; }
}
