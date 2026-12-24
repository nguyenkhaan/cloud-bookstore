using System.ComponentModel.DataAnnotations;
using backend.src.Dto.Common;

namespace backend.src.Dto.ReportDto;

public sealed record BusinessReportQuery(
    DateOnly? From = null,
    DateOnly? To = null,
    [MaxLength(30)] string? View = null,
    [MaxLength(150)] string? Search = null,
    [MaxLength(150)] string? Title = null,
    [MaxLength(150)] string? Category = null,
    [MaxLength(150)] string? Employee = null,
    int Page = 1,
    int PageSize = 20,
    [MaxLength(50)] string? Status = null);

// The view supplies the labels for its numeric columns; amounts are integer VND.
public sealed class BusinessReportRow
{
    [Required] public Guid Id { get; init; }
    [Required] public Guid SourceId { get; init; }
    [Required] public string SourceType { get; init; } = string.Empty;
    [Required] public string Code { get; init; } = string.Empty;
    [Required] public DateTime OccurredAt { get; init; }
    [Required] public string Subject { get; init; } = string.Empty;
    [Required] public string Title { get; init; } = string.Empty;
    [Required] public string Category { get; init; } = string.Empty;
    [Required] public string Employee { get; init; } = string.Empty;
    [Required] public string Status { get; init; } = string.Empty;
    [Required] public long Quantity { get; init; }
    [Required] public long Amount { get; init; }
    public long? SecondaryAmount { get; init; }
    [Required] public long ThirdAmount { get; init; }
    public long? FourthAmount { get; init; }
    public long? FifthAmount { get; init; }
}

public sealed record BusinessReportTotals(
    long Quantity, long Amount, long SecondaryAmount, long ThirdAmount,
    long? FourthAmount, long? FifthAmount);

public sealed record BusinessReportResponse(
    DateOnly From, DateOnly To, DateTime SnapshotAt, string View,
    BusinessReportTotals Totals, PagedResult<BusinessReportRow> Rows);
