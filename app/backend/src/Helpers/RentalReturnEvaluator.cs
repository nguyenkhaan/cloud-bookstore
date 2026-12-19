using backend.src.Data;
using backend.src.Dto.RentalDto;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Helpers;

internal static class RentalReturnEvaluator
{
    internal static async Task<ReturnQuoteResponse> EvaluateAsync(
        AppDbContext dbContext,
        SystemSettingsService systemSettingsService,
        EvaluationRequestSpec spec,
        CancellationToken cancellationToken)
    {
        if (spec.Items is null || spec.Items.Count == 0)
        {
            throw new BadRequestException("Danh sách bản sách kiểm định khi trả không được để trống.");
        }

        var slip = await dbContext.RentalSlips.AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == spec.SlipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{spec.SlipId}'.");

        if (slip.Status != RentalSlipStatus.ACTIVE)
        {
            throw new ConflictException(
                $"Chỉ có thể kiểm định/trả sách cho phiếu thuê ở trạng thái ACTIVE (hiện tại: {slip.Status}).");
        }

        var customer = await dbContext.Customers.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng của phiếu thuê '{slip.SlipNo}'.");

        var tier = await RentalValidator.RequireTierAsync(dbContext, slip.TierId, cancellationToken);
        var rentingLines = await dbContext.RentalLines.AsNoTracking()
            .Where(l => l.SlipId == slip.Id && l.Status == RentalLineStatus.RENTING)
            .OrderBy(l => l.Id)
            .ToListAsync(cancellationToken);

        if (rentingLines.Count == 0)
        {
            throw new ConflictException($"Phiếu thuê '{slip.SlipNo}' không có bản sách nào đang cho thuê.");
        }

        var copyMeta = await RentalQueryHelper.LoadCopyDisplayMapAsync(
            dbContext,
            rentingLines.Select(l => l.CopyId),
            cancellationToken);

        var itemsByBarcode = MatchAndValidateItems(slip.SlipNo, rentingLines, copyMeta, spec.Items);
        var policy = await systemSettingsService.GetRentalPolicyAsync(cancellationToken);
        var standardDamagePolicies = FilterStandardDamagePolicies(policy.DamagePenalties);

        var activatedAt = slip.ActivatedAt ?? slip.CreatedAt;
        var lineQuotes = new List<ReturnLineQuoteItemResponse>(rentingLines.Count);
        var blockingReasons = new List<string>();

        var context = new LineEvaluationContext(activatedAt, spec.EvaluatedAtUtc, policy, standardDamagePolicies);

        foreach (var line in rentingLines)
        {
            var meta = copyMeta[line.CopyId];
            var item = itemsByBarcode[meta.CopyBarcode.ToUpperInvariant()];
            var evaluated = EvaluateLine(line, meta, item, context);

            lineQuotes.Add(evaluated.Quote);
            if (!string.IsNullOrWhiteSpace(evaluated.BlockingReason))
            {
                blockingReasons.Add(evaluated.BlockingReason);
            }
        }

        return RentalResponseMapper.BuildReturnQuote(
            new RentalQueryHelper.ReturnQuoteHeader(
                slip.Id, slip.SlipNo, customer.Id, customer.FullName, tier.Name, activatedAt, spec.EvaluatedAtUtc),
            lineQuotes,
            blockingReasons);
    }

    private static Dictionary<string, ReturnLineEvaluationRequest> MatchAndValidateItems(
        string slipNo,
        List<RentalLineModel> rentingLines,
        Dictionary<Guid, RentalQueryHelper.CopyDisplayRow> copyMeta,
        IReadOnlyList<ReturnLineEvaluationRequest> items)
    {
        var expectedBarcodes = rentingLines
            .Select(l => copyMeta[l.CopyId].CopyBarcode.ToUpperInvariant())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var itemsByBarcode = new Dictionary<string, ReturnLineEvaluationRequest>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in items)
        {
            var normalized = BookCopyValidator.NormalizeBarcode(item.CopyBarcode)
                ?? throw new BadRequestException("Mỗi dòng kiểm định phải có CopyBarcode hợp lệ.");

            if (!itemsByBarcode.TryAdd(normalized, item))
            {
                throw new BadRequestException($"CopyBarcode '{normalized}' bị quét trùng trong danh sách trả.");
            }

            if (!expectedBarcodes.Contains(normalized))
            {
                throw new BadRequestException($"CopyBarcode '{normalized}' không thuộc phiếu thuê '{slipNo}'.");
            }

            if (!Enum.IsDefined(item.Condition))
            {
                throw new BadRequestException($"Tình trạng trả của bản sách '{normalized}' không hợp lệ.");
            }

            RentalValidator.NormalizeOptionalText(item.DamageNote, $"Ghi chú hư hỏng cho bản '{normalized}'");
        }

        var missingBarcodes = expectedBarcodes
            .Where(code => !itemsByBarcode.ContainsKey(code))
            .OrderBy(code => code)
            .ToList();

        if (missingBarcodes.Count > 0)
        {
            throw new BadRequestException(
                $"Chưa quét đủ toàn bộ bản sách của phiếu (MVP không hỗ trợ trả từng phần). " +
                $"Còn thiếu: {string.Join(", ", missingBarcodes)}.");
        }

        return itemsByBarcode;
    }

    private static List<DamagePenaltyConfigDto> FilterStandardDamagePolicies(
        IReadOnlyList<DamagePenaltyConfigDto> penalties)
        => penalties
            .Where(p => p.PenaltyPct > 0m &&
                        p.PenaltyPct < 100m &&
                        !p.ConditionName.Contains("mất sách", StringComparison.OrdinalIgnoreCase))
            .ToList();

    private static LineEvaluationOutcome EvaluateLine(
        RentalLineModel line,
        RentalQueryHelper.CopyDisplayRow meta,
        ReturnLineEvaluationRequest item,
        LineEvaluationContext context)
        => item.Condition == CopyCondition.LOST
            ? EvaluateLostLine(line, meta, item)
            : EvaluateReturnedLine(line, meta, item, context);

    private static LineEvaluationOutcome EvaluateLostLine(
        RentalLineModel line,
        RentalQueryHelper.CopyDisplayRow meta,
        ReturnLineEvaluationRequest item)
    {
        var lostRetained = line.DepositAmount;
        var note = string.IsNullOrWhiteSpace(item.DamageNote) ? "Mất sách" : item.DamageNote.Trim();

        return new LineEvaluationOutcome(
            new ReturnLineQuoteItemResponse(
                line.Id,
                line.CopyId,
                meta.CopyBarcode,
                meta.TitleName,
                meta.VolumeLabel,
                line.DepositAmount,
                line.BookPriceSnapshot,
                line.DailyRate,
                line.RentDiscountPct,
                line.InitialDays,
                line.TotalDays,
                ActualDaysHeld: 0,
                CopyCondition.LOST,
                BookCopyStatus.LOST,
                LateDays: 0,
                ChargedRentFee: 0L,
                ChargedExtensionFee: 0L,
                ChargedLatePenalty: 0L,
                ChargedDamagePenalty: 0L,
                LostRetainedAmount: lostRetained,
                LineTotalObligation: lostRetained,
                LineNetSettlement: line.DepositAmount - lostRetained,
                DamageConditionName: null,
                DamageNote: note,
                IsCustomDamage: false,
                RequiresApproval: false,
                DamageApprovalStatus: null,
                DamageApprovalReason: null),
            BlockingReason: null);
    }

    private static LineEvaluationOutcome EvaluateReturnedLine(
        RentalLineModel line,
        RentalQueryHelper.CopyDisplayRow meta,
        ReturnLineEvaluationRequest item,
        LineEvaluationContext context)
    {
        var actualDays = RentalPricingHelper.CalculateHeldDays(context.ActivatedAtUtc, context.EvaluatedAtUtc);
        var inTermDays = Math.Min(actualDays, line.TotalDays);
        var baseDays = Math.Min(inTermDays, line.InitialDays);
        var extDays = Math.Max(0, inTermDays - line.InitialDays);

        var chargedRentFee = RentalPricingHelper.CalculateDiscountedFee(baseDays, line.DailyRate, line.RentDiscountPct);
        var chargedExtFee = RentalPricingHelper.CalculateDiscountedFee(extDays, line.DailyRate, line.RentDiscountPct);
        var lateDays = RentalPricingHelper.CalculateLateDays(line.DueAt, context.EvaluatedAtUtc, context.Policy.GracePeriodHours);
        var chargedLatePenalty = RentalPricingHelper.CalculateLatePenalty(
            lateDays,
            line.DailyRate,
            line.BookPriceSnapshot,
            context.Policy.LatePenaltyRatePct);

        var damage = ResolveDamage(line, meta.CopyBarcode, item, context.StandardDamagePolicies);
        var lineObligation = chargedRentFee + chargedExtFee + chargedLatePenalty + damage.PenaltyAmount;
        var copyStatusAfter = item.Condition == CopyCondition.NORMAL
            ? BookCopyStatus.AVAILABLE
            : BookCopyStatus.DAMAGED;

        return new LineEvaluationOutcome(
            new ReturnLineQuoteItemResponse(
                line.Id,
                line.CopyId,
                meta.CopyBarcode,
                meta.TitleName,
                meta.VolumeLabel,
                line.DepositAmount,
                line.BookPriceSnapshot,
                line.DailyRate,
                line.RentDiscountPct,
                line.InitialDays,
                line.TotalDays,
                actualDays,
                item.Condition,
                copyStatusAfter,
                lateDays,
                chargedRentFee,
                chargedExtFee,
                chargedLatePenalty,
                damage.PenaltyAmount,
                LostRetainedAmount: 0L,
                LineTotalObligation: lineObligation,
                LineNetSettlement: line.DepositAmount - lineObligation,
                DamageConditionName: damage.ConditionName,
                DamageNote: damage.Note,
                IsCustomDamage: damage.IsCustom,
                RequiresApproval: damage.RequiresApproval,
                DamageApprovalStatus: damage.ApprovalStatus,
                DamageApprovalReason: damage.ApprovalReason),
            damage.BlockingReason);
    }

    private static DamageResolution ResolveDamage(
        RentalLineModel line,
        string copyBarcode,
        ReturnLineEvaluationRequest item,
        IReadOnlyList<DamagePenaltyConfigDto> standardDamagePolicies)
    {
        var trimmedNote = string.IsNullOrWhiteSpace(item.DamageNote) ? null : item.DamageNote.Trim();
        if (item.Condition != CopyCondition.DAMAGED)
        {
            return new DamageResolution(0L, null, trimmedNote, false, false, null, null, null);
        }

        var useCustomFlow = item.IsCustomDamage ||
                            (string.IsNullOrWhiteSpace(item.DamageConditionName) && line.DamageNeedsApproval);

        return useCustomFlow
            ? ResolveCustomDamage(line, copyBarcode, item, trimmedNote)
            : ResolveStandardDamage(line, copyBarcode, item.DamageConditionName, trimmedNote, standardDamagePolicies);
    }

    private static DamageResolution ResolveCustomDamage(
        RentalLineModel line,
        string copyBarcode,
        ReturnLineEvaluationRequest item,
        string? trimmedNote)
    {
        var approvalStatus = RentalValidator.ResolveDamageApprovalStatus(line);
        var effectiveNote = trimmedNote ?? line.DamageNote;

        if (approvalStatus == ApprovalStatus.APPROVED)
        {
            return new DamageResolution(
                line.ChargedDamagePenalty,
                ConditionName: null,
                effectiveNote,
                IsCustom: true,
                RequiresApproval: false,
                approvalStatus,
                line.DamageApprovalReason,
                BlockingReason: null);
        }

        if (item.CustomDamagePenaltyAmount is < 0)
        {
            throw new BadRequestException($"Mức phạt hư hỏng đề xuất cho bản '{copyBarcode}' không được âm.");
        }

        if (item.CustomDamagePenaltyAmount.HasValue && item.CustomDamagePenaltyAmount.Value > line.BookPriceSnapshot)
        {
            throw new BadRequestException(
                $"Mức phạt hư hỏng đề xuất cho bản '{copyBarcode}' không được vượt giá bán thực tế ({line.BookPriceSnapshot:N0} VNĐ).");
        }

        var previewPenalty = line.DamageNeedsApproval
            ? line.ChargedDamagePenalty
            : (item.CustomDamagePenaltyAmount ?? 0L);

        var blockingReason = approvalStatus switch
        {
            ApprovalStatus.PENDING_APPROVAL =>
                $"Bản sách '{copyBarcode}' có hư hỏng ngoại lệ đang chờ Admin phê duyệt.",
            ApprovalStatus.REJECTED =>
                $"Mức phạt hư hỏng ngoại lệ của bản '{copyBarcode}' đã bị Admin từ chối ({line.DamageApprovalReason}). Cần cập nhật lại trước khi quyết toán.",
            _ =>
                $"Bản sách '{copyBarcode}' được đánh dấu hư hỏng ngoại lệ nhưng chưa gửi/được Admin phê duyệt."
        };

        return new DamageResolution(
            previewPenalty,
            ConditionName: null,
            effectiveNote,
            IsCustom: true,
            RequiresApproval: true,
            approvalStatus,
            line.DamageApprovalReason,
            blockingReason);
    }

    private static DamageResolution ResolveStandardDamage(
        RentalLineModel line,
        string copyBarcode,
        string? requestedConditionName,
        string? trimmedNote,
        IReadOnlyList<DamagePenaltyConfigDto> standardDamagePolicies)
    {
        var requestedName = requestedConditionName?.Trim();
        var matched = string.IsNullOrWhiteSpace(requestedName)
            ? null
            : standardDamagePolicies.FirstOrDefault(p =>
                string.Equals(p.ConditionName.Trim(), requestedName, StringComparison.OrdinalIgnoreCase));

        if (matched is null)
        {
            var allowedNames = string.Join(", ", standardDamagePolicies.Select(p => $"'{p.ConditionName}'"));
            throw new BadRequestException(
                $"Mức hư hỏng chuẩn của bản '{copyBarcode}' không hợp lệ. " +
                $"Chọn một trong: {allowedNames}, hoặc bật hư hỏng ngoại lệ để gửi Admin duyệt.");
        }

        var penalty = RentalPricingHelper.RoundVnd(line.BookPriceSnapshot * matched.PenaltyPct / 100m);
        var note = string.IsNullOrWhiteSpace(trimmedNote)
            ? matched.ConditionName
            : $"{matched.ConditionName} — {trimmedNote}";

        return new DamageResolution(
            penalty,
            matched.ConditionName,
            note,
            IsCustom: false,
            RequiresApproval: false,
            ApprovalStatus: null,
            ApprovalReason: null,
            BlockingReason: null);
    }

    internal sealed record EvaluationRequestSpec(
        Guid SlipId,
        IReadOnlyList<ReturnLineEvaluationRequest>? Items,
        DateTime EvaluatedAtUtc);

    private sealed record LineEvaluationContext(
        DateTime ActivatedAtUtc,
        DateTime EvaluatedAtUtc,
        RentalPolicyConfigDto Policy,
        IReadOnlyList<DamagePenaltyConfigDto> StandardDamagePolicies);

    private sealed record LineEvaluationOutcome(ReturnLineQuoteItemResponse Quote, string? BlockingReason);

    private sealed record DamageResolution(
        long PenaltyAmount,
        string? ConditionName,
        string? Note,
        bool IsCustom,
        bool RequiresApproval,
        ApprovalStatus? ApprovalStatus,
        string? ApprovalReason,
        string? BlockingReason);
}
