using System.ComponentModel.DataAnnotations;

namespace backend.src.Dto.PosDto;

public class IdempotentCommandDto
{
    [Required, StringLength(120, MinimumLength = 1)]
    public string IdempotencyKey { get; set; } = string.Empty;
}

public sealed class VersionedCommandDto : IdempotentCommandDto
{
    [Range(1, long.MaxValue)]
    public long ExpectedVersion { get; set; }
}
