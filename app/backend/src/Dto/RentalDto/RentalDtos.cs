using backend.src.Dto.Settings;
using backend.src.Models.Enums;

namespace backend.src.Dto.RentalDto;

public sealed record RentalQuery(
    string? Search = null,
    RentalSlipStatus? Status = null,
    Guid? CustomerId = null,
    bool? OverdueOnly = null,
    int Page = 1,
    int PageSize = 20);

public sealed record CreateRentalRequest(
    Guid CustomerId,
    short? RentalDays = null,
    IReadOnlyList<string>? CopyBarcodes = null)
{
    /// <summary>Upper bound for copies held in one create call (PDR-012 §2: scan first, pick customer later).</summary>
    public const int MaxCopyBarcodes = 50;
}

/// <summary>A scanned copy that could not be held when the draft was created, with the counter-facing reason.</summary>
public sealed record RentalRejectedLineResponse(
    string CopyBarcode,
    string Reason);

public sealed record AddRentalLineRequest(
    string CopyBarcode,
    short RentalDays);

public sealed record CancelRentalRequest(
    string? Reason = null);

public sealed record CompleteRentalRequest(
    PaymentMethod PaymentMethod,
    string IdempotencyKey,
    long? CashReceived = null,
    string? BankReference = null,
    short? RentalDays = null,
    string? NationalId = null,
    string? Address = null);

public sealed record ExtendRentalRequest(
    short DaysAdded,
    string? Note = null);

public sealed record ReturnLineEvaluationRequest(
    string CopyBarcode,
    CopyCondition Condition,
    string? DamageConditionName = null,
    bool IsCustomDamage = false,
    long? CustomDamagePenaltyAmount = null,
    string? DamageNote = null);

public sealed record ReturnQuoteRequest(
    IReadOnlyList<ReturnLineEvaluationRequest> Items,
    DateTime? ReturnedAt = null);

public sealed record SettleReturnRequest(
    IReadOnlyList<ReturnLineEvaluationRequest> Items,
    string IdempotencyKey,
    PaymentMethod? SettlementMethod = null,
    long? CashReceived = null,
    string? BankReference = null);

public sealed record RentalListItemResponse(
    Guid Id,
    string SlipNo,
    RentalSlipStatus Status,
    Guid CustomerId,
    string CustomerName,
    string CustomerPhone,
    MembershipTierName TierName,
    DateOnly RentDate,
    DateTime CreatedAt,
    DateTime? ActivatedAt,
    DateTime? ClosedAt,
    int BookCount,
    long TotalDeposit,
    DateTime? EarliestDueAt,
    DateTime? LatestDueAt,
    bool IsOverdue,
    short MaxExtensionCountUsed,
    short MaxExtensionsAllowed);

public sealed record RentalCustomerSummaryResponse(
    Guid Id,
    string FullName,
    string Phone,
    string? NationalId,
    string? Address,
    bool IsFlagged,
    string? FlagReason,
    long EligibleSpend);

public sealed record RentalTierSnapshotResponse(
    Guid TierId,
    MembershipTierName Name,
    short MaxBooks,
    short MaxRentalDays,
    decimal RentDiscountPct,
    int HeldBookCount,
    int RemainingBookQuota);

public sealed record RentalLineItemResponse(
    Guid Id,
    Guid CopyId,
    string CopyBarcode,
    string TitleName,
    string? VolumeLabel,
    ConditionGrade ConditionGrade,
    long DailyRate,
    long BookPriceSnapshot,
    long DepositAmount,
    decimal RentDiscountPct,
    short InitialDays,
    short TotalDays,
    DateTime DueAt,
    bool IsOverdue,
    short ExtensionCount,
    long BaseRentFee,
    long ExtensionFeeTotal,
    RentalLineStatus Status,
    CopyCondition? CopyCondition,
    string? DamageNote,
    bool DamageNeedsApproval,
    ApprovalStatus? DamageApprovalStatus,
    long ChargedDamagePenalty,
    Guid? DamageApprovedBy,
    string? DamageApprovalReason,
    /// <summary>Edition of the copy, used to group lines as "× N" at the counter (spec A3.1).</summary>
    Guid? EditionId = null);

public sealed record RentalExtensionItemResponse(
    Guid Id,
    Guid RentalLineId,
    string CopyBarcode,
    short Seq,
    DateTime ExtendedAt,
    short DaysAdded,
    long ExtensionFee,
    DateTime OldDueAt,
    DateTime NewDueAt,
    Guid PerformedBy,
    string PerformedByName);

public sealed record RentalPaymentItemResponse(
    Guid Id,
    string PaymentNo,
    string IdempotencyKey,
    PaymentDirection Direction,
    PaymentType PaymentType,
    PaymentMethod Method,
    long Amount,
    PaymentStatus Status,
    Guid? CashSessionId,
    long? CashReceived,
    string? BankReference,
    DateTime CreatedAt,
    DateTime? PaidAt);

public sealed record RentalPolicySnapshotResponse(
    decimal DepositRatePct,
    short MaxExtensions,
    short ExtensionDaysPerTime,
    short GracePeriodHours,
    decimal LatePenaltyRatePct,
    IReadOnlyList<DamagePenaltyConfigDto> DamagePenalties);

public sealed record RentalDetailResponse(
    Guid Id,
    string SlipNo,
    RentalSlipStatus Status,
    DateOnly RentDate,
    DateTime CreatedAt,
    DateTime? ActivatedAt,
    DateTime? ClosedAt,
    Guid CreatedBy,
    string CreatedByName,
    RentalCustomerSummaryResponse Customer,
    RentalTierSnapshotResponse Tier,
    IReadOnlyList<RentalLineItemResponse> Lines,
    IReadOnlyList<RentalExtensionItemResponse> Extensions,
    IReadOnlyList<RentalPaymentItemResponse> Payments,
    long TotalDeposit,
    bool RequiresIdentityVerification,
    bool HasRequiredIdentity,
    long EstimatedRentFee,
    long EstimatedExtensionFee,
    short? PreviewDays,
    long? PreviewFeeForRequestedDays,
    bool IsOverdue,
    RentalPolicySnapshotResponse Policy)
{
    /// <summary>Copies from <see cref="CreateRentalRequest.CopyBarcodes"/> that were not held; empty otherwise.</summary>
    public IReadOnlyList<RentalRejectedLineResponse> RejectedLines { get; init; } = [];
}

public sealed record ReturnLineQuoteItemResponse(
    Guid RentalLineId,
    Guid CopyId,
    string CopyBarcode,
    string TitleName,
    string? VolumeLabel,
    long DepositAmount,
    long BookPriceSnapshot,
    long DailyRate,
    decimal RentDiscountPct,
    short InitialDays,
    short TotalDays,
    short ActualDaysHeld,
    CopyCondition Condition,
    BookCopyStatus CopyStatusAfter,
    short LateDays,
    long ChargedRentFee,
    long ChargedExtensionFee,
    long ChargedLatePenalty,
    long ChargedDamagePenalty,
    long LostRetainedAmount,
    long LineTotalObligation,
    long LineNetSettlement,
    string? DamageConditionName,
    string? DamageNote,
    bool IsCustomDamage,
    bool RequiresApproval,
    ApprovalStatus? DamageApprovalStatus,
    string? DamageApprovalReason);

public sealed record ReturnQuoteResponse(
    Guid SlipId,
    string SlipNo,
    Guid CustomerId,
    string CustomerName,
    MembershipTierName TierName,
    DateTime ActivatedAt,
    DateTime EvaluatedAt,
    long TotalDeposit,
    long TotalRentFee,
    long TotalExtensionFee,
    long TotalLatePenalty,
    long TotalDamagePenalty,
    long TotalLostRetained,
    long TotalObligation,
    long NetSettlement,
    long RefundAmount,
    long AdditionalAmountDue,
    long EligibleSpendGain,
    bool CanSettle,
    IReadOnlyList<string> BlockingReasons,
    IReadOnlyList<ReturnLineQuoteItemResponse> Lines);

public sealed record ReturnSettlementResponse(
    Guid ReturnId,
    string ReturnNo,
    Guid SlipId,
    string SlipNo,
    ReturnStatus Status,
    DateTime ReturnedAt,
    DateTime SettledAt,
    ReturnQuoteResponse Quote,
    RentalPaymentItemResponse? Payment,
    long NewEligibleSpend,
    MembershipTierName PreviousTierName,
    MembershipTierName NewTierName,
    bool TierChanged);
