namespace backend.src.Dto.Settings;

public sealed record DamagePenaltyConfigDto(
    string ConditionName,
    decimal PenaltyPct,
    string Basis,
    string SettlementRule
);

public sealed record RentalPolicyConfigDto(
    decimal DepositRatePct,
    short MaxExtensions,
    short ExtensionDaysPerTime,
    string FeeCollectionTiming,
    short GracePeriodHours,
    decimal LatePenaltyRatePct,
    IReadOnlyList<DamagePenaltyConfigDto> DamagePenalties,
    string PolicyVersion,
    DateTime? LastUpdatedAt,
    string? LastUpdatedByName,
    string? ChangeReason
);

public sealed record UpdateRentalPolicyRequest(
    short MaxExtensions,
    short ExtensionDaysPerTime,
    short GracePeriodHours,
    decimal LatePenaltyRatePct,
    IReadOnlyList<DamagePenaltyConfigDto>? DamagePenalties,
    string ChangeReason
);

public sealed record MembershipTierItemDto(
    string Name,
    string DisplayName,
    short RankOrder,
    long MinSpend,
    long? MaxSpend,
    short MaxBooks,
    short MaxRentalDays,
    decimal RentDiscountPct,
    decimal SaleDiscountPct,
    string Description
);

public sealed record MembershipPolicyConfigDto(
    IReadOnlyList<MembershipTierItemDto> Tiers,
    DateTime? LastUpdatedAt,
    string? LastUpdatedByName,
    string? ChangeReason
);

public sealed record UpdateMembershipPolicyRequest(
    IReadOnlyList<MembershipTierItemDto> Tiers,
    string ChangeReason
);

public sealed record PreviewMembershipPolicyRequest(
    IReadOnlyList<MembershipTierItemDto> Tiers
);

public sealed record MembershipPolicyImpactPreviewDto(
    int TotalCustomers,
    int AffectedCustomers,
    int UpgradedCount,
    int DowngradedCount,
    int RegularCount,
    int SilverCount,
    int GoldCount
);

public sealed record RbacMatrixItemDto(
    string PermissionCode,
    string PermissionName,
    string ModuleCode,
    string ModuleTitle,
    bool CashierAllowed,
    bool WarehouseAllowed,
    bool AdminAllowed,
    bool AdminOnly
);

public sealed record RbacMatrixConfigDto(
    IReadOnlyList<RbacMatrixItemDto> Items,
    DateTime? LastUpdatedAt,
    string? LastUpdatedByName,
    string? ChangeReason
);

public sealed record UpdateRbacMatrixRequest(
    IReadOnlyList<RbacMatrixItemDto> Items,
    string ChangeReason
);

public sealed record SettingsHistoryItemDto(
    Guid Id, string Group, Guid? ActorId, string? ActorName, DateTime OccurredAt,
    DateTime EffectiveAt, string Reason, string? BeforeJson, string AfterJson
);

public sealed record PayOsIntegrationDto(
    short ExpireMinutes,
    bool IsConfigured = false,
    string Status = ""
);

public sealed record UpdatePayOsIntegrationDto(
    short ExpireMinutes
);

internal sealed record PayOsRuntimeConfig(
    string ClientId,
    string ApiKey,
    string ChecksumKey,
    short ExpireMinutes,
    string ReturnUrl,
    string CancelUrl
);

public sealed record ZaloOaIntegrationDto(
    string AppId,
    string OaId,
    string SecretKey,
    string AccessToken,
    string TemplatePaymentSuccess,
    string TemplateDueReminder,
    string TemplateOverdue,
    string TemplateDepositSettled,
    string ReminderSchedule,
    string Status
);

public sealed record BookMetadataIntegrationDto(
    string PriorityService,
    string GoogleBooksApiKey,
    string OpenLibraryEndpoint,
    string Status
);

public sealed record SmtpIntegrationDto(
    string Host,
    int Port,
    string Security,
    string SenderEmail,
    string Password,
    string Status
);

public sealed record IntegrationsConfigDto(
    PayOsIntegrationDto PayOs,
    ZaloOaIntegrationDto ZaloOa,
    BookMetadataIntegrationDto BookMetadata,
    SmtpIntegrationDto Smtp,
    DateTime? LastUpdatedAt,
    string? LastUpdatedByName,
    string? ChangeReason
);

public sealed record UpdateIntegrationsRequest(
    UpdatePayOsIntegrationDto? PayOs = null,
    ZaloOaIntegrationDto? ZaloOa = null,
    BookMetadataIntegrationDto? BookMetadata = null,
    SmtpIntegrationDto? Smtp = null,
    string ChangeReason = ""
);

/// <summary>Suggested buy price range per condition grade, as a percentage of the edition cover price.</summary>
public sealed record BuybackGradeRuleDto(
    string Grade,
    decimal MinPctOfCover,
    decimal MaxPctOfCover,
    bool WarnReject
);

public sealed record BuybackPolicyConfigDto(
    long SingleItemApprovalLimit,
    long SlipTotalApprovalLimit,
    IReadOnlyList<BuybackGradeRuleDto> Grades,
    DateTime? LastUpdatedAt,
    string? LastUpdatedByName,
    string? ChangeReason
);

public sealed record UpdateBuybackPolicyRequest(
    long SingleItemApprovalLimit,
    long SlipTotalApprovalLimit,
    IReadOnlyList<BuybackGradeRuleDto> Grades,
    string ChangeReason
);

public sealed record TestIsbnIntegrationRequest(string? Isbn = null);

public sealed record TestSmtpIntegrationRequest(string? RecipientEmail = null);

public sealed record IntegrationTestResultDto(
    bool Success,
    string Provider,
    string Message,
    long LatencyMs
);
