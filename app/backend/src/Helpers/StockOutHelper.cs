using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.StockOutDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Helpers;

public static class StockOutHelper
{
    public const string AuditEntityType = "DISPOSAL_REVERSAL_APPROVAL";
    public const string BookCopyAuditEntityType = "BookCopy";
    public const string SourceEntityType = "StockOut";
    public const string ActionCreated = "STOCK_OUT_CREATED";
    public const string ActionApproved = "REVERSAL_APPROVED";
    public const string ActionRejected = "REVERSAL_REJECTED";
    public const string ActionCancelled = "STOCK_OUT_CANCELLED";
    public const string ActionConfirmed = "STOCK_OUT_CONFIRMED";
    public const string ActionBookCopyStatusChange = "BOOK_COPY_STATUS_CHANGE";

    private static readonly HashSet<BookCopyStatus> BlockedSourceStatuses =
    [
        BookCopyStatus.RENTED,
        BookCopyStatus.SOLD,
        BookCopyStatus.DISPOSED,
        BookCopyStatus.INVENTORY_LOCKED,
        BookCopyStatus.PENDING_RECEIPT,
        BookCopyStatus.LOST,
        BookCopyStatus.DISCONTINUED
    ];

    public static async Task<Guid> RequireActorIdAsync(
        AppDbContext dbContext,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        if (auditContext.ActorId is not { } actorId || actorId == Guid.Empty)
        {
            throw new UnauthorizedException("Không xác định được nhân viên thực hiện thao tác.");
        }

        var exists = await dbContext.Employees.AsNoTracking()
            .AnyAsync(e => e.Id == actorId, cancellationToken);
        if (!exists)
        {
            throw new UnauthorizedException("Tài khoản nhân viên thực hiện thao tác không tồn tại.");
        }

        return actorId;
    }

    public static string? ValidateOptionalText(string? rawValue, string fieldLabel, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(rawValue))
        {
            return null;
        }

        var trimmed = rawValue.Trim();
        if (trimmed.Length > maxLength)
        {
            throw new BadRequestException($"{fieldLabel} không được vượt quá {maxLength} ký tự.");
        }

        return trimmed;
    }

    public static (string NormalizedType, string Label, BookCopyStatus TargetStatus) ResolveStockOutType(string? rawType)
    {
        var normalized = string.IsNullOrWhiteSpace(rawType)
            ? "DISPOSAL_DAMAGED"
            : rawType.Trim().ToUpperInvariant();

        return normalized switch
        {
            "DISPOSAL_DAMAGED" => ("DISPOSAL_DAMAGED", "Xuất hủy sách hư hỏng", BookCopyStatus.DISPOSED),
            "DISCONTINUED_CIRCULATION" => ("DISCONTINUED_CIRCULATION", "Ngừng lưu hành / kinh doanh", BookCopyStatus.DISCONTINUED),
            "LOST_WRITE_OFF" => ("LOST_WRITE_OFF", "Xuất xóa sổ sách thất lạc", BookCopyStatus.LOST),
            "RETURN_SUPPLIER" => ("RETURN_SUPPLIER", "Xuất trả nhà cung cấp", BookCopyStatus.DISPOSED),
            _ => throw new BadRequestException($"Loại xuất kho '{rawType}' không hợp lệ.")
        };
    }

    public static string ValidateReason(string? rawReason)
    {
        if (string.IsNullOrWhiteSpace(rawReason))
        {
            throw new BadRequestException("Lý do nghiệp vụ xuất kho không được để trống.");
        }

        var trimmed = rawReason.Trim();
        if (trimmed.Length > 500)
        {
            throw new BadRequestException("Lý do nghiệp vụ không được vượt quá 500 ký tự.");
        }

        return trimmed;
    }

    public static async Task<List<(BookCopyModel Copy, string TitleName, string? LineReason)>> ValidateAndLoadCopiesAsync(
        AppDbContext dbContext,
        IReadOnlyList<StockOutLineRequest>? lines,
        CancellationToken cancellationToken = default)
    {
        if (lines is null || lines.Count == 0)
        {
            throw new BadRequestException("Phiếu xuất kho phải có ít nhất 1 bản sách (CopyBarcode).");
        }

        var normalizedBarcodes = new List<string>(lines.Count);
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var line in lines)
        {
            var code = BookCopyValidator.NormalizeBarcode(line.CopyBarcode)
                ?? throw new BadRequestException("CopyBarcode trong danh sách xuất kho không được để trống.");

            if (!seen.Add(code))
            {
                throw new BadRequestException($"Mã vạch '{code}' bị lặp lại trong cùng một phiếu xuất kho.");
            }

            normalizedBarcodes.Add(code);
        }

        var copyIds = await dbContext.BookCopies.AsNoTracking()
            .Where(c => normalizedBarcodes.Contains(c.CopyBarcode)).Select(c => c.Id).ToListAsync(cancellationToken);
        var trackedCopies = await SaleInvoiceHelper.LockBookCopiesByIdsAsync(dbContext, copyIds, cancellationToken);

        var editionIds = trackedCopies.Select(c => c.EditionId).Distinct().ToList();
        var titleByEditionId = editionIds.Count == 0
            ? new Dictionary<Guid, (string Name, string? VolumeLabel)>()
            : await (from e in dbContext.Editions.AsNoTracking()
                     where editionIds.Contains(e.Id)
                     join t in dbContext.Titles.AsNoTracking() on e.TitleId equals t.Id
                     select new { e.Id, t.Name, t.VolumeLabel })
                .ToDictionaryAsync(x => x.Id, x => (x.Name, (string?)x.VolumeLabel), cancellationToken);

        var copyByBarcode = trackedCopies.ToDictionary(c => c.CopyBarcode, StringComparer.OrdinalIgnoreCase);
        var result = new List<(BookCopyModel Copy, string TitleName, string? LineReason)>(lines.Count);

        foreach (var line in lines)
        {
            var code = BookCopyValidator.NormalizeBarcode(line.CopyBarcode)!;
            if (!copyByBarcode.TryGetValue(code, out var copy))
            {
                throw new NotFoundException($"Không tìm thấy bản sách vật lý có CopyBarcode '{code}'.");
            }

            if (BlockedSourceStatuses.Contains(copy.Status))
            {
                throw new ConflictException(
                    $"Không thể xuất kho bản sách '{copy.CopyBarcode}' vì đang ở trạng thái {copy.Status}.");
            }

            await BookCopyValidator.EnsureNoActiveReferenceAsync(dbContext, copy.Id, cancellationToken);
            await InventoryAdjustmentWorkflowHelper.EnsureNoOpenRequestForCopyAsync(dbContext, copy.Id, copy.CopyBarcode, cancellationToken);

            var (titleName, volumeLabel) = titleByEditionId.TryGetValue(copy.EditionId, out var info)
                ? info
                : ("Bản sách", null);
            var fullTitle = string.IsNullOrWhiteSpace(volumeLabel)
                ? titleName
                : $"{titleName} - {volumeLabel}";

            var lineReason = ValidateOptionalText(line.LineReason, "Lý do chi tiết từng bản sách", 500);
            result.Add((copy, fullTitle, lineReason));
        }

        return result;
    }

    public static async Task<PagedResult<StockOutDetailResponse>> GetPagedAsync(
        AppDbContext dbContext,
        StockOutQuery query,
        CancellationToken cancellationToken = default)
    {
        var baseQuery = dbContext.StockOuts.AsNoTracking();

        if (query.Status.HasValue)
        {
            baseQuery = baseQuery.Where(s => s.Status == query.Status.Value);
        }

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var q = query.Search.Trim().ToLower();
            var matchingSlipIds = await dbContext.StockOutLines.AsNoTracking()
                .Where(l => l.CopyBarcode.ToLower().Contains(q) || l.TitleName.ToLower().Contains(q))
                .Select(l => l.StockOutId)
                .Distinct()
                .ToListAsync(cancellationToken);

            baseQuery = baseQuery.Where(s =>
                s.Code.ToLower().Contains(q) ||
                s.Reason.ToLower().Contains(q) ||
                matchingSlipIds.Contains(s.Id));
        }

        var totalCount = await baseQuery.CountAsync(cancellationToken);
        var slips = await baseQuery
            .OrderByDescending(s => s.CreatedAt)
            .Skip((query.Page - 1) * query.PageSize)
            .Take(query.PageSize)
            .ToListAsync(cancellationToken);

        var items = new List<StockOutDetailResponse>(slips.Count);
        foreach (var slip in slips)
        {
            items.Add(await BuildDetailAsync(dbContext, slip, cancellationToken));
        }

        return new PagedResult<StockOutDetailResponse>(items, totalCount, query.Page, query.PageSize);
    }

    public static async Task<StockOutDetailResponse> GetByIdAsync(
        AppDbContext dbContext,
        Guid id,
        CancellationToken cancellationToken = default)
    {
        var slip = await dbContext.StockOuts.AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu xuất kho với ID '{id}'.");

        return await BuildDetailAsync(dbContext, slip, cancellationToken);
    }

    public static async Task<StockOutDetailResponse> BuildDetailAsync(
        AppDbContext dbContext,
        StockOutModel slip,
        CancellationToken cancellationToken = default)
    {
        var lines = await dbContext.StockOutLines.AsNoTracking()
            .Where(l => l.StockOutId == slip.Id)
            .OrderBy(l => l.CopyBarcode)
            .ToListAsync(cancellationToken);

        var copyIds = lines.Select(l => l.CopyId).Distinct().ToList();
        var currentCopyStatuses = copyIds.Count == 0
            ? new Dictionary<Guid, BookCopyStatus>()
            : await dbContext.BookCopies.AsNoTracking()
                .Where(c => copyIds.Contains(c.Id))
                .ToDictionaryAsync(c => c.Id, c => c.Status, cancellationToken);

        var logs = await dbContext.AuditLogs.AsNoTracking()
            .Where(a => a.EntityType == AuditEntityType && a.EntityId == slip.Id)
            .OrderBy(a => a.OccurredAt)
            .ToListAsync(cancellationToken);

        var actorIds = new HashSet<Guid> { slip.CreatedBy };
        if (slip.ApprovedBy.HasValue) actorIds.Add(slip.ApprovedBy.Value);
        if (slip.ConfirmedBy.HasValue) actorIds.Add(slip.ConfirmedBy.Value);
        foreach (var log in logs)
        {
            if (log.ActorId.HasValue) actorIds.Add(log.ActorId.Value);
        }

        var actors = await dbContext.Employees.AsNoTracking()
            .Where(e => actorIds.Contains(e.Id))
            .ToDictionaryAsync(e => e.Id, e => e.FullName, cancellationToken);

        var lineResponses = lines.Select(l =>
        {
            var currentStatus = currentCopyStatuses.TryGetValue(l.CopyId, out var st)
                ? st.ToString()
                : l.TargetStatus.ToString();

            return new StockOutLineResponse(
                l.CopyId,
                l.CopyBarcode,
                l.TitleName,
                l.ConditionGrade.ToString(),
                l.ConditionNote,
                l.CostPrice,
                currentStatus,
                l.TargetStatus.ToString(),
                l.LineReason);
        }).ToList();

        var history = logs.Select(l =>
        {
            var actorName = l.ActorId.HasValue
                ? actors.GetValueOrDefault(l.ActorId.Value, "Nhân viên")
                : "Hệ thống";

            var actionLabel = l.Action switch
            {
                ActionCreated => "Lập phiếu xuất & gửi phê duyệt",
                ActionApproved => "Quản lý phê duyệt phiếu xuất",
                ActionRejected => "Quản lý từ chối phiếu xuất",
                ActionCancelled => "Hủy phiếu xuất kho",
                ActionConfirmed => "Xác nhận xuất kho & cập nhật trạng thái sách",
                _ => l.Action
            };

            return new StockOutHistoryItemResponse(
                l.Id,
                l.OccurredAt,
                l.ActorId,
                actorName,
                actionLabel,
                l.Reason);
        }).ToList();

        return new StockOutDetailResponse(
            slip.Id,
            slip.Code,
            slip.StockOutType,
            slip.StockOutTypeLabel,
            slip.Status,
            slip.Reason,
            slip.EvidenceFileName,
            lineResponses.Count,
            slip.TotalCost,
            slip.CreatedBy,
            actors.GetValueOrDefault(slip.CreatedBy, "Nhân viên kho"),
            slip.CreatedAt,
            slip.ApprovedBy,
            slip.ApprovedBy.HasValue ? actors.GetValueOrDefault(slip.ApprovedBy.Value, "Quản lý") : null,
            slip.ApprovedAt,
            lineResponses,
            history);
    }
}
