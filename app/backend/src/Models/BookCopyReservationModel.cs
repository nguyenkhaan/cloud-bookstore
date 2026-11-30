using System.ComponentModel.DataAnnotations;
using backend.src.Models.Enums;

namespace backend.src.Models;

public sealed class BookCopyReservationModel
{
    [Key] public Guid CopyId { get; set; }
    public PosReservationOwnerType OwnerType { get; set; }
    public Guid OwnerId { get; set; }
    public DateTimeOffset? ExpiresAt { get; set; }
    public long Version { get; set; } = 1;
    public Guid ClaimedBy { get; set; }
    public DateTimeOffset ClaimedAt { get; set; }
    public bool LegacyHold { get; set; }
}
