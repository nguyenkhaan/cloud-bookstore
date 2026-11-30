using System.ComponentModel.DataAnnotations;

namespace backend.src.Models;

public sealed class PosCommandIdempotencyModel
{
    [Key] public Guid Id { get; set; }
    public Guid ActorId { get; set; }
    [MaxLength(100)] public string Operation { get; set; } = string.Empty;
    [MaxLength(120)] public string IdempotencyKey { get; set; } = string.Empty;
    [MaxLength(64)] public string RequestSha256 { get; set; } = string.Empty;
    [MaxLength(80)] public string? ResourceType { get; set; }
    public Guid? ResourceId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? CompletedAt { get; set; }
}
