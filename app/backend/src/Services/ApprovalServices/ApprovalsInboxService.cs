using backend.src.Data;
using backend.src.Dto.ApprovalDto;
using backend.src.Exceptions;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services.ApprovalServices;

/// <summary>
/// Read-only Admin inbox (PDR-012 §5, spec A2.6): every request that needs or needed an Admin decision, from
/// the tables that own them, in one time-ordered list. Decisions still go through each source's own endpoint.
/// </summary>
public sealed class ApprovalsInboxService(AppDbContext dbContext)
{
    private sealed record Row(
        string Type,
        Guid SourceId,
        string ReferenceCode,
        string Title,
        long? Amount,
        Guid? RequestedBy,
        DateTime RequestedAt,
        string Status,
        Guid? DecidedBy,
        DateTime? DecidedAt,
        bool BulkApprovable,
        Guid? ParentId = null);

    private sealed record SourceResult(int Count, List<Row> Rows);

    private static readonly Dictionary<BookCopyStatus, string> CopyStatusLabels = new()
    {
        [BookCopyStatus.AVAILABLE] = "Khả dụng",
        [BookCopyStatus.DAMAGED] = "Hư hỏng",
        [BookCopyStatus.LOST] = "Thất lạc",
        [BookCopyStatus.DISCONTINUED] = "Ngừng kinh doanh",
        [BookCopyStatus.DISPOSED] = "Đã thanh lý",
        [BookCopyStatus.RENTED] = "Đang cho thuê",
        [BookCopyStatus.SOLD] = "Đã bán",
        [BookCopyStatus.INVENTORY_LOCKED] = "Khóa kiểm kê",
        [BookCopyStatus.PENDING_RECEIPT] = "Chờ nhập kho",
    };

    public async Task<ApprovalInboxResponse> GetInboxAsync(ApprovalInboxQuery query, CancellationToken cancellationToken = default)
    {
        var status = NormalizeStatus(query.Status);
        var types = NormalizeTypes(query.Type);
        var take = query.Page * query.PageSize;

        var results = new List<SourceResult>();
        foreach (var type in types)
        {
            results.Add(type switch
            {
                ApprovalInboxTypes.Buyback => await BuybackAsync(status, take, cancellationToken),
                ApprovalInboxTypes.DamagePenalty => await DamagePenaltyAsync(status, take, cancellationToken),
                ApprovalInboxTypes.InventoryAdjustment => await InventoryAdjustmentAsync(status, take, cancellationToken),
                ApprovalInboxTypes.Reversal => await ReversalAsync(status, take, cancellationToken),
                ApprovalInboxTypes.CashVariance => await CashVarianceAsync(status, take, cancellationToken),
                ApprovalInboxTypes.CashAdjustment => await CashAdjustmentAsync(status, take, cancellationToken),
                _ => await HrRequestAsync(status, take, cancellationToken),
            });
        }

        var page = results.SelectMany(r => r.Rows)
            .OrderByDescending(r => r.RequestedAt)
            .ThenBy(r => r.ReferenceCode, StringComparer.Ordinal)
            .Skip((query.Page - 1) * query.PageSize)
            .Take(query.PageSize)
            .ToList();

        var employeeIds = page.SelectMany(r => new[] { r.RequestedBy, r.DecidedBy })
            .Where(id => id.HasValue).Select(id => id!.Value).Distinct().ToList();
        var names = employeeIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await dbContext.Employees.AsNoTracking()
                .Where(e => employeeIds.Contains(e.Id))
                .ToDictionaryAsync(e => e.Id, e => e.FullName, cancellationToken);
        string? NameOf(Guid? id) => id.HasValue && names.TryGetValue(id.Value, out var name) ? name : null;

        var items = page.Select(r => new ApprovalInboxItemResponse(
            r.Type, r.SourceId, r.ReferenceCode, r.Title, r.Amount,
            NameOf(r.RequestedBy), r.RequestedAt, r.Status, NameOf(r.DecidedBy), r.DecidedAt,
            r.BulkApprovable && r.Status == ApprovalInboxStatuses.Pending, r.ParentId)).ToList();

        return new ApprovalInboxResponse(
            items,
            results.Sum(r => r.Count),
            query.Page,
            query.PageSize,
            await PendingByTypeAsync(cancellationToken));
    }

    private async Task<IReadOnlyList<ApprovalInboxTypeCount>> PendingByTypeAsync(CancellationToken ct) =>
    [
        new(ApprovalInboxTypes.Buyback, await dbContext.StockReceipts.AsNoTracking().CountAsync(r =>
            r.SourceType == StockReceiptSourceType.CUSTOMER_BUYBACK && r.NeedsApproval && r.Status == ApprovalStatus.PENDING_APPROVAL, ct)),
        new(ApprovalInboxTypes.DamagePenalty, await dbContext.RentalLines.AsNoTracking().CountAsync(l =>
            l.DamageNeedsApproval && l.DamageApprovedBy == null && l.DamageApprovalReason == null, ct)),
        new(ApprovalInboxTypes.InventoryAdjustment, await dbContext.InventoryAdjustmentRequests.AsNoTracking().CountAsync(r =>
            r.Status == InventoryAdjustmentStatus.PENDING_APPROVAL, ct)),
        new(ApprovalInboxTypes.Reversal, await dbContext.ApprovalRequests.AsNoTracking().CountAsync(r =>
            r.Status == ApprovalStatus.PENDING_APPROVAL, ct)),
        new(ApprovalInboxTypes.CashVariance, await dbContext.CashSessions.AsNoTracking().CountAsync(s =>
            s.Status == CashSessionStatus.PENDING_VARIANCE_APPROVAL, ct)),
        new(ApprovalInboxTypes.CashAdjustment, await dbContext.CashSessionAdjustments.AsNoTracking().CountAsync(a =>
            a.Status == CashAdjustmentStatus.PENDING_APPROVAL, ct)),
        new(ApprovalInboxTypes.HrRequest, await dbContext.HrRequests.AsNoTracking().CountAsync(r =>
            r.Status == HrRequestStatus.PENDING, ct)),
    ];

    private static string NormalizeStatus(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return ApprovalInboxStatuses.Pending;
        var upper = raw.Trim().ToUpperInvariant();
        return upper is ApprovalInboxStatuses.Pending or ApprovalInboxStatuses.Approved or ApprovalInboxStatuses.Rejected or ApprovalInboxStatuses.All
            ? upper
            : throw new BadRequestException("Trạng thái chỉ nhận PENDING, APPROVED, REJECTED hoặc ALL.");
    }

    private static IReadOnlyList<string> NormalizeTypes(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return ApprovalInboxTypes.All;
        var upper = raw.Trim().ToUpperInvariant();
        return ApprovalInboxTypes.All.Contains(upper)
            ? [upper]
            : throw new BadRequestException("Loại yêu cầu không hợp lệ.");
    }

    private static string FromApprovalStatus(ApprovalStatus status) => status switch
    {
        ApprovalStatus.PENDING_APPROVAL => ApprovalInboxStatuses.Pending,
        ApprovalStatus.APPROVED or ApprovalStatus.COMPLETED => ApprovalInboxStatuses.Approved,
        ApprovalStatus.REJECTED => ApprovalInboxStatuses.Rejected,
        _ => ApprovalInboxStatuses.Cancelled,
    };

    private static string FriendlyRequestType(string requestType)
    {
        var text = requestType.Replace('_', ' ').Trim().ToLowerInvariant();
        return text.Length == 0 ? "Yêu cầu" : char.ToUpperInvariant(text[0]) + text[1..];
    }

    private async Task<SourceResult> BuybackAsync(string status, int take, CancellationToken ct)
    {
        var q = dbContext.StockReceipts.AsNoTracking().Where(r =>
            r.SourceType == StockReceiptSourceType.CUSTOMER_BUYBACK && r.NeedsApproval && r.Status != ApprovalStatus.DRAFT);
        q = status switch
        {
            ApprovalInboxStatuses.Pending => q.Where(r => r.Status == ApprovalStatus.PENDING_APPROVAL),
            ApprovalInboxStatuses.Approved => q.Where(r => r.Status == ApprovalStatus.APPROVED || r.Status == ApprovalStatus.COMPLETED),
            ApprovalInboxStatuses.Rejected => q.Where(r => r.Status == ApprovalStatus.REJECTED),
            _ => q,
        };
        var rows = await q.OrderByDescending(r => r.CreatedAt).Take(take).ToListAsync(ct);
        return new(await q.CountAsync(ct), rows.Select(r => new Row(
            ApprovalInboxTypes.Buyback, r.Id, r.Code, "Thu mua vượt hạn mức", r.TotalAmount,
            r.CreatedBy, r.CreatedAt, FromApprovalStatus(r.Status), r.ApprovedBy, r.ApprovedAt, false)).ToList());
    }

    private async Task<SourceResult> DamagePenaltyAsync(string status, int take, CancellationToken ct)
    {
        var lines = dbContext.RentalLines.AsNoTracking().Where(l => l.DamageNeedsApproval);
        lines = status switch
        {
            ApprovalInboxStatuses.Pending => lines.Where(l => l.DamageApprovedBy == null && l.DamageApprovalReason == null),
            ApprovalInboxStatuses.Approved => lines.Where(l => l.DamageApprovedBy != null),
            ApprovalInboxStatuses.Rejected => lines.Where(l => l.DamageApprovedBy == null && l.DamageApprovalReason != null),
            _ => lines,
        };
        var q = from l in lines
                join r in dbContext.Returns.AsNoTracking() on l.ReturnId equals r.Id
                join s in dbContext.RentalSlips.AsNoTracking() on l.SlipId equals s.Id
                select new { Line = l, Return = r, s.SlipNo };
        var rows = await q.OrderByDescending(x => x.Return.ReturnedAt).Take(take).ToListAsync(ct);
        return new(await q.CountAsync(ct), rows.Select(x => new Row(
            ApprovalInboxTypes.DamagePenalty, x.Line.Id, x.Return.ReturnNo, $"Phạt hư hỏng · phiếu {x.SlipNo}",
            x.Line.ChargedDamagePenalty, x.Return.CreatedBy, x.Return.ReturnedAt,
            x.Line.DamageApprovedBy != null ? ApprovalInboxStatuses.Approved
                : x.Line.DamageApprovalReason != null ? ApprovalInboxStatuses.Rejected : ApprovalInboxStatuses.Pending,
            x.Line.DamageApprovedBy, null, false)).ToList());
    }

    private async Task<SourceResult> InventoryAdjustmentAsync(string status, int take, CancellationToken ct)
    {
        var requests = dbContext.InventoryAdjustmentRequests.AsNoTracking().AsQueryable();
        requests = status switch
        {
            ApprovalInboxStatuses.Pending => requests.Where(r => r.Status == InventoryAdjustmentStatus.PENDING_APPROVAL),
            ApprovalInboxStatuses.Approved => requests.Where(r => r.Status == InventoryAdjustmentStatus.APPROVED || r.Status == InventoryAdjustmentStatus.APPLIED),
            ApprovalInboxStatuses.Rejected => requests.Where(r => r.Status == InventoryAdjustmentStatus.REJECTED),
            _ => requests,
        };
        var q = from r in requests
                join c in dbContext.InventoryChecks.AsNoTracking() on r.InventoryCheckId equals c.Id
                select new { Request = r, c.CheckCode };
        var rows = await q.OrderByDescending(x => x.Request.RequestedAt).Take(take).ToListAsync(ct);
        return new(await q.CountAsync(ct), rows.Select(x => new Row(
            ApprovalInboxTypes.InventoryAdjustment, x.Request.Id, x.CheckCode,
            $"Điều chỉnh kho → {CopyStatusLabels.GetValueOrDefault(x.Request.RequestedStatus, x.Request.RequestedStatus.ToString())}",
            null, x.Request.RequestedBy, x.Request.RequestedAt,
            x.Request.Status switch
            {
                InventoryAdjustmentStatus.PENDING_APPROVAL => ApprovalInboxStatuses.Pending,
                InventoryAdjustmentStatus.APPROVED or InventoryAdjustmentStatus.APPLIED => ApprovalInboxStatuses.Approved,
                InventoryAdjustmentStatus.REJECTED => ApprovalInboxStatuses.Rejected,
                _ => ApprovalInboxStatuses.Cancelled,
            },
            x.Request.ApprovedBy, x.Request.ApprovedAt, true)).ToList());
    }

    private async Task<SourceResult> ReversalAsync(string status, int take, CancellationToken ct)
    {
        var q = dbContext.ApprovalRequests.AsNoTracking().AsQueryable();
        q = status switch
        {
            ApprovalInboxStatuses.Pending => q.Where(r => r.Status == ApprovalStatus.PENDING_APPROVAL),
            ApprovalInboxStatuses.Approved => q.Where(r => r.Status == ApprovalStatus.APPROVED || r.Status == ApprovalStatus.COMPLETED),
            ApprovalInboxStatuses.Rejected => q.Where(r => r.Status == ApprovalStatus.REJECTED),
            _ => q,
        };
        var rows = await q.OrderByDescending(r => r.RequestedAt).Take(take).ToListAsync(ct);
        return new(await q.CountAsync(ct), rows.Select(r => new Row(
            ApprovalInboxTypes.Reversal, r.Id, r.ReferenceCode, $"{FriendlyRequestType(r.RequestType)} · {r.TitleName}",
            r.Amount, r.RequestedBy, r.RequestedAt, FromApprovalStatus(r.Status), r.DecidedBy, r.DecidedAt, false)).ToList());
    }

    private async Task<SourceResult> CashVarianceAsync(string status, int take, CancellationToken ct)
    {
        var q = dbContext.CashSessions.AsNoTracking().Where(s => s.VarianceSubmittedAt != null);
        q = status switch
        {
            ApprovalInboxStatuses.Pending => q.Where(s => s.Status == CashSessionStatus.PENDING_VARIANCE_APPROVAL),
            ApprovalInboxStatuses.Approved => q.Where(s => s.VarianceDecision == CashVarianceDecision.APPROVED),
            ApprovalInboxStatuses.Rejected => q.Where(s => s.VarianceDecision == CashVarianceDecision.REJECTED),
            _ => q,
        };
        var rows = await q.OrderByDescending(s => s.VarianceSubmittedAt).Take(take).ToListAsync(ct);
        return new(await q.CountAsync(ct), rows.Select(s => new Row(
            ApprovalInboxTypes.CashVariance, s.Id, $"CA-{s.OpenedAt:yyyyMMdd-HHmm}", "Chênh lệch két khi đóng ca",
            (s.ClosingCounted ?? 0) - (s.ClosingExpected ?? 0), s.ClosedBy ?? s.OpenedBy, s.VarianceSubmittedAt!.Value,
            s.Status == CashSessionStatus.PENDING_VARIANCE_APPROVAL ? ApprovalInboxStatuses.Pending
                : s.VarianceDecision == CashVarianceDecision.REJECTED ? ApprovalInboxStatuses.Rejected : ApprovalInboxStatuses.Approved,
            s.VarianceApprovedBy, s.VarianceApprovedAt, false)).ToList());
    }

    private async Task<SourceResult> CashAdjustmentAsync(string status, int take, CancellationToken ct)
    {
        // Only adjustments that went through review: pending ones, or ones an Admin decided.
        var q = dbContext.CashSessionAdjustments.AsNoTracking()
            .Where(a => a.Status == CashAdjustmentStatus.PENDING_APPROVAL || a.ReviewedBy != null);
        q = status switch
        {
            ApprovalInboxStatuses.Pending => q.Where(a => a.Status == CashAdjustmentStatus.PENDING_APPROVAL),
            ApprovalInboxStatuses.Approved => q.Where(a => a.Status == CashAdjustmentStatus.APPROVED),
            ApprovalInboxStatuses.Rejected => q.Where(a => a.Status == CashAdjustmentStatus.REJECTED),
            _ => q,
        };
        var rows = await q.OrderByDescending(a => a.RequestedAt).Take(take).ToListAsync(ct);
        return new(await q.CountAsync(ct), rows.Select(a => new Row(
            ApprovalInboxTypes.CashAdjustment, a.Id, a.AdjustmentNo,
            a.Direction == CashAdjustmentDirection.IN ? "Nạp tiền vào két" : "Rút tiền khỏi két",
            a.Amount, a.RequestedBy, a.RequestedAt,
            a.Status switch
            {
                CashAdjustmentStatus.PENDING_APPROVAL => ApprovalInboxStatuses.Pending,
                CashAdjustmentStatus.APPROVED => ApprovalInboxStatuses.Approved,
                _ => ApprovalInboxStatuses.Rejected,
            },
            a.ReviewedBy, a.ReviewedAt, false, a.CashSessionId)).ToList());
    }

    private async Task<SourceResult> HrRequestAsync(string status, int take, CancellationToken ct)
    {
        var q = dbContext.HrRequests.AsNoTracking().AsQueryable();
        q = status switch
        {
            ApprovalInboxStatuses.Pending => q.Where(r => r.Status == HrRequestStatus.PENDING),
            ApprovalInboxStatuses.Approved => q.Where(r => r.Status == HrRequestStatus.APPROVED),
            ApprovalInboxStatuses.Rejected => q.Where(r => r.Status == HrRequestStatus.REJECTED),
            _ => q,
        };
        var rows = await q.OrderByDescending(r => r.CreatedAt).Take(take).ToListAsync(ct);
        return new(await q.CountAsync(ct), rows.Select(r => new Row(
            ApprovalInboxTypes.HrRequest, r.Id, r.RequestCode,
            $"{(r.Type switch { HrRequestType.SHIFT_SWAP => "Đổi ca", HrRequestType.LEAVE => "Nghỉ phép", _ => "Giải trình chấm công" })} · {r.ApplyDate:dd/MM/yyyy}",
            null, r.RequesterId, r.CreatedAt,
            r.Status switch
            {
                HrRequestStatus.PENDING => ApprovalInboxStatuses.Pending,
                HrRequestStatus.APPROVED => ApprovalInboxStatuses.Approved,
                HrRequestStatus.REJECTED => ApprovalInboxStatuses.Rejected,
                _ => ApprovalInboxStatuses.Cancelled,
            },
            r.ReviewedBy, r.ReviewedAt, true)).ToList());
    }
}
