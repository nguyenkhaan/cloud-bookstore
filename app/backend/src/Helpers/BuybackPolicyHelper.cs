using System.Text.Json;
using backend.src.Data;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Helpers;

public sealed record BuybackPolicyValues(
    long SingleItemApprovalLimit,
    long SlipTotalApprovalLimit,
    IReadOnlyList<BuybackGradeRuleDto> Grades,
    DateTime? UpdatedAt,
    Guid? UpdatedBy,
    string? ChangeReason);

/// <summary>
/// Buyback approval limits and grade price ranges (CONFIG-001, BUY-004, BUY-005, BR-BUY-003).
/// Defaults follow the suggested price table in BUSINESS_RULES.md.
/// </summary>
public static class BuybackPolicyHelper
{
    public const string KeyPrefix = "buyback.";
    public const string SingleItemLimitKey = "buyback.single_item_limit";
    public const string SlipTotalLimitKey = "buyback.slip_total_limit";
    public const string GradesKey = "buyback.grades_json";
    public const string ChangeReasonKey = "buyback.last_change_reason";

    public const long DefaultSingleItemApprovalLimit = 200_000L;
    public const long DefaultSlipTotalApprovalLimit = 1_000_000L;

    public static readonly IReadOnlyList<BuybackGradeRuleDto> DefaultGrades =
    [
        new("A", 35m, 45m, false),
        new("B", 20m, 30m, false),
        new("C", 10m, 15m, false),
        new("D", 0m, 0m, true),
    ];

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static async Task<BuybackPolicyValues> ReadAsync(AppDbContext dbContext, CancellationToken cancellationToken = default)
    {
        var settings = await dbContext.SystemSettings.AsNoTracking()
            .Where(s => s.Key.StartsWith(KeyPrefix))
            .ToDictionaryAsync(s => s.Key, cancellationToken);

        var single = settings.TryGetValue(SingleItemLimitKey, out var s1) ? (long)s1.Value : DefaultSingleItemApprovalLimit;
        var slip = settings.TryGetValue(SlipTotalLimitKey, out var s2) ? (long)s2.Value : DefaultSlipTotalApprovalLimit;
        var grades = DefaultGrades;
        if (settings.TryGetValue(GradesKey, out var s3) && !string.IsNullOrWhiteSpace(s3.Description))
        {
            var parsed = JsonSerializer.Deserialize<List<BuybackGradeRuleDto>>(s3.Description, JsonOptions);
            if (parsed is { Count: > 0 }) grades = parsed;
        }

        var latest = settings.Values.OrderByDescending(s => s.UpdatedAt).FirstOrDefault();
        var reason = settings.TryGetValue(ChangeReasonKey, out var s4) ? s4.Description : null;
        return new BuybackPolicyValues(single, slip, grades, latest?.UpdatedAt, latest?.UpdatedBy, reason);
    }

    public static string SerializeGrades(IReadOnlyList<BuybackGradeRuleDto> grades)
        => JsonSerializer.Serialize(grades, JsonOptions);

    /// <summary>Returns the four grades A–D in order, normalized; throws on invalid input.</summary>
    public static IReadOnlyList<BuybackGradeRuleDto> Validate(UpdateBuybackPolicyRequest request)
    {
        if (request.SingleItemApprovalLimit <= 0 || request.SlipTotalApprovalLimit <= 0)
            throw new BadRequestException("Hạn mức duyệt thu mua phải lớn hơn 0.");
        if (request.SlipTotalApprovalLimit < request.SingleItemApprovalLimit)
            throw new BadRequestException("Hạn mức cả phiếu không được nhỏ hơn hạn mức một cuốn.");

        var expected = Enum.GetNames<ConditionGrade>();
        var grades = request.Grades ?? [];
        if (grades.Count != expected.Length
            || !expected.All(name => grades.Count(g => string.Equals(g?.Grade, name, StringComparison.OrdinalIgnoreCase)) == 1))
            throw new BadRequestException("Phải khai báo đủ và không trùng các Grade A, B, C, D.");

        foreach (var grade in grades)
        {
            if (grade.MinPctOfCover < 0 || grade.MaxPctOfCover > 100 || grade.MinPctOfCover > grade.MaxPctOfCover)
                throw new BadRequestException($"Khoảng giá Grade {grade.Grade} phải nằm trong 0–100% và tối thiểu không lớn hơn tối đa.");
        }

        return expected
            .Select(name => grades.Single(g => string.Equals(g.Grade, name, StringComparison.OrdinalIgnoreCase)) with { Grade = name })
            .ToArray();
    }
}
