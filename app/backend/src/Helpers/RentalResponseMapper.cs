using backend.src.Dto.RentalDto;
using backend.src.Models;
using backend.src.Models.Enums;

namespace backend.src.Helpers;

internal static class RentalResponseMapper
{
    internal static List<RentalLineModel> SelectEffectiveLines(RentalSlipStatus status, List<RentalLineModel> lines)
        => status == RentalSlipStatus.CANCELLED
            ? lines
            : lines.Where(l => l.Status != RentalLineStatus.CANCELLED).ToList();

    internal static RentalPaymentItemResponse MapPayment(PaymentModel payment) => new(
        payment.Id,
        payment.PaymentNo,
        payment.IdempotencyKey,
        payment.Direction,
        payment.PaymentType,
        payment.Method,
        payment.Amount,
        payment.Status,
        payment.CashSessionId,
        payment.CashReceived,
        payment.BankReference,
        payment.CreatedAt,
        payment.PaidAt);

    internal static RentalListItemResponse MapListItem(
        RentalSlipModel slip,
        CustomerModel? customer,
        MembershipTierModel? tier,
        List<RentalLineModel> slipLines,
        short maxExtensionsAllowed,
        DateTime nowUtc)
    {
        var effectiveLines = SelectEffectiveLines(slip.Status, slipLines);
        var earliestDue = effectiveLines.Count > 0 ? effectiveLines.Min(l => l.DueAt) : (DateTime?)null;
        var latestDue = effectiveLines.Count > 0 ? effectiveLines.Max(l => l.DueAt) : (DateTime?)null;
        var isOverdue = slip.Status == RentalSlipStatus.ACTIVE &&
                        effectiveLines.Any(l => l.Status == RentalLineStatus.RENTING && l.DueAt < nowUtc);
        var maxExtUsed = effectiveLines.Count > 0 ? effectiveLines.Max(l => l.ExtensionCount) : (short)0;

        return new RentalListItemResponse(
            slip.Id,
            slip.SlipNo,
            slip.Status,
            slip.CustomerId,
            customer?.FullName ?? string.Empty,
            customer?.Phone ?? string.Empty,
            tier?.Name ?? MembershipTierName.REGULAR,
            slip.RentDate,
            slip.CreatedAt,
            slip.ActivatedAt,
            slip.ClosedAt,
            effectiveLines.Count,
            effectiveLines.Sum(l => l.DepositAmount),
            earliestDue,
            latestDue,
            isOverdue,
            maxExtUsed,
            maxExtensionsAllowed);
    }

    internal static RentalLineItemResponse MapLineItem(
        RentalSlipStatus slipStatus,
        RentalLineModel line,
        RentalQueryHelper.CopyDisplayRow? meta,
        DateTime nowUtc) => new(
        line.Id,
        line.CopyId,
        meta?.CopyBarcode ?? string.Empty,
        meta?.TitleName ?? string.Empty,
        meta?.VolumeLabel,
        meta?.ConditionGrade ?? ConditionGrade.A,
        line.DailyRate,
        line.BookPriceSnapshot,
        line.DepositAmount,
        line.RentDiscountPct,
        line.InitialDays,
        line.TotalDays,
        line.DueAt,
        slipStatus == RentalSlipStatus.ACTIVE && line.Status == RentalLineStatus.RENTING && line.DueAt < nowUtc,
        line.ExtensionCount,
        line.BaseRentFee,
        line.ExtensionFeeTotal,
        line.Status,
        line.CopyCondition,
        line.DamageNote,
        line.DamageNeedsApproval,
        RentalValidator.ResolveDamageApprovalStatus(line),
        line.ChargedDamagePenalty,
        line.DamageApprovedBy,
        line.DamageApprovalReason,
        meta?.EditionId);

    internal static RentalExtensionItemResponse MapExtensionItem(
        RentalExtensionModel ext,
        Dictionary<Guid, RentalLineModel> lineById,
        Dictionary<Guid, RentalQueryHelper.CopyDisplayRow> copyMeta,
        Dictionary<Guid, string> employeeNames)
    {
        var copyBarcode = lineById.TryGetValue(ext.RentalLineId, out var line) &&
                          copyMeta.TryGetValue(line.CopyId, out var meta)
            ? meta.CopyBarcode
            : string.Empty;

        return new RentalExtensionItemResponse(
            ext.Id,
            ext.RentalLineId,
            copyBarcode,
            ext.Seq,
            ext.ExtendedAt,
            ext.DaysAdded,
            ext.ExtensionFee,
            ext.OldDueAt,
            ext.NewDueAt,
            ext.PerformedBy,
            employeeNames.GetValueOrDefault(ext.PerformedBy, string.Empty));
    }

    internal static ReturnLineQuoteItemResponse MapSettledLineQuote(
        RentalLineModel line,
        RentalQueryHelper.CopyDisplayRow meta,
        DateTime activatedAt,
        DateTime evaluatedAt)
    {
        var condition = line.CopyCondition ??
                        (line.Status == RentalLineStatus.LOST ? CopyCondition.LOST : CopyCondition.NORMAL);
        var obligation = line.ChargedRentFee + line.ChargedExtensionFee + line.ChargedLatePenalty +
                         line.ChargedDamagePenalty + line.LostRetainedAmount;
        var statusAfter = condition switch
        {
            CopyCondition.LOST => BookCopyStatus.LOST,
            CopyCondition.DAMAGED => BookCopyStatus.DAMAGED,
            _ => BookCopyStatus.AVAILABLE
        };
        var actualDays = condition == CopyCondition.LOST
            ? (short)0
            : RentalPricingHelper.CalculateHeldDays(activatedAt, evaluatedAt);

        return new ReturnLineQuoteItemResponse(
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
            condition,
            statusAfter,
            line.LateDays,
            line.ChargedRentFee,
            line.ChargedExtensionFee,
            line.ChargedLatePenalty,
            line.ChargedDamagePenalty,
            line.LostRetainedAmount,
            obligation,
            line.DepositAmount - obligation,
            DamageConditionName: null,
            DamageNote: line.DamageNote,
            IsCustomDamage: line.DamageNeedsApproval,
            RequiresApproval: false,
            DamageApprovalStatus: RentalValidator.ResolveDamageApprovalStatus(line),
            DamageApprovalReason: line.DamageApprovalReason);
    }

    internal static ReturnQuoteResponse BuildReturnQuote(
        RentalQueryHelper.ReturnQuoteHeader header,
        IReadOnlyList<ReturnLineQuoteItemResponse> lineQuotes,
        IReadOnlyList<string> blockingReasons)
    {
        var totalDeposit = lineQuotes.Sum(l => l.DepositAmount);
        var totalRent = lineQuotes.Sum(l => l.ChargedRentFee);
        var totalExtension = lineQuotes.Sum(l => l.ChargedExtensionFee);
        var totalLate = lineQuotes.Sum(l => l.ChargedLatePenalty);
        var totalDamage = lineQuotes.Sum(l => l.ChargedDamagePenalty);
        var totalLost = lineQuotes.Sum(l => l.LostRetainedAmount);
        var totalObligation = lineQuotes.Sum(l => l.LineTotalObligation);
        var netSettlement = totalDeposit - totalObligation;

        return new ReturnQuoteResponse(
            header.SlipId,
            header.SlipNo,
            header.CustomerId,
            header.CustomerName,
            header.TierName,
            header.ActivatedAt,
            header.EvaluatedAt,
            totalDeposit,
            totalRent,
            totalExtension,
            totalLate,
            totalDamage,
            totalLost,
            totalObligation,
            netSettlement,
            RefundAmount: Math.Max(0L, netSettlement),
            AdditionalAmountDue: Math.Max(0L, -netSettlement),
            EligibleSpendGain: totalRent + totalExtension,
            CanSettle: blockingReasons.Count == 0,
            BlockingReasons: blockingReasons,
            Lines: lineQuotes);
    }
}
