namespace backend.src.Dto.ApprovalDto;

/// <summary>Kinds of requests gathered in the Admin "Việc cần duyệt" inbox (PDR-012 §5, spec A2.6).</summary>
public static class ApprovalInboxTypes
{
    public const string Buyback = "BUYBACK";
    public const string DamagePenalty = "DAMAGE_PENALTY";
    public const string InventoryAdjustment = "INVENTORY_ADJUSTMENT";
    public const string Reversal = "REVERSAL";
    public const string CashVariance = "CASH_VARIANCE";
    public const string CashAdjustment = "CASH_ADJUSTMENT";
    public const string HrRequest = "HR_REQUEST";

    public static readonly IReadOnlyList<string> All =
        [Buyback, DamagePenalty, InventoryAdjustment, Reversal, CashVariance, CashAdjustment, HrRequest];
}

/// <summary>Normalised decision state; <c>ALL</c> is only a filter value.</summary>
public static class ApprovalInboxStatuses
{
    public const string Pending = "PENDING";
    public const string Approved = "APPROVED";
    public const string Rejected = "REJECTED";
    public const string Cancelled = "CANCELLED";
    public const string All = "ALL";
}

public record ApprovalInboxQuery(
    string? Type = null,
    string? Status = null,
    int Page = 1,
    int PageSize = 20
)
{
    public int Page { get; init; } = Page < 1 ? 1 : Page;
    public int PageSize { get; init; } = PageSize < 1 ? 20 : (PageSize > 100 ? 100 : PageSize);
}

public record ApprovalInboxItemResponse(
    string Type,
    Guid SourceId,
    string ReferenceCode,
    string Title,
    long? Amount,
    string? RequestedByName,
    DateTime RequestedAt,
    string Status,
    string? DecidedByName,
    DateTime? DecidedAt,
    /// <summary>True for low-risk kinds the Admin may approve together (HR requests, inventory adjustments).</summary>
    bool BulkApprovable,
    /// <summary>Owning record needed to open the decision view (cash session of a cash adjustment); otherwise null.</summary>
    Guid? ParentId = null
);

public record ApprovalInboxTypeCount(string Type, int Pending);

public record ApprovalInboxResponse(
    IReadOnlyList<ApprovalInboxItemResponse> Items,
    int TotalCount,
    int Page,
    int PageSize,
    IReadOnlyList<ApprovalInboxTypeCount> PendingByType
)
{
    public int TotalPages => PageSize > 0 ? (int)Math.Ceiling((double)TotalCount / PageSize) : 0;
}
