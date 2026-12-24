using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.InventoryCountDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services;

public class InventoryCountService(
    AppDbContext dbContext,
    AuditLogService auditLogService)
{
    public const string AuditEntityType = "InventoryCount";

    private static readonly HashSet<BookCopyStatus> CountableStatuses =
    [
        BookCopyStatus.AVAILABLE,
        BookCopyStatus.DAMAGED,
        BookCopyStatus.PENDING_RECEIPT
    ];

    private static readonly HashSet<BookCopyStatus> ObservableStatuses =
    [
        BookCopyStatus.AVAILABLE,
        BookCopyStatus.DAMAGED,
        BookCopyStatus.LOST,
        BookCopyStatus.DISCONTINUED
    ];

    public async Task<PagedResult<InventoryCountSummaryResponse>> GetPagedAsync(
        InventoryCountQuery query,
        CancellationToken cancellationToken = default)
    {
        var baseQuery = dbContext.InventoryCounts.AsNoTracking();
        if (query.Status.HasValue)
        {
            baseQuery = baseQuery.Where(c => c.Status == query.Status.Value);
        }

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var term = query.Search.Trim().ToLower();
            baseQuery = baseQuery.Where(c =>
                c.CountCode.ToLower().Contains(term) ||
                c.ScopeLabel.ToLower().Contains(term) ||
                (c.ShelfCode != null && c.ShelfCode.ToLower().Contains(term)));
        }

        var totalCount = await baseQuery.CountAsync(cancellationToken);
        var rows = await baseQuery
            .OrderByDescending(c => c.CreatedAt)
            .Skip((query.Page - 1) * query.PageSize)
            .Take(query.PageSize)
            .ToListAsync(cancellationToken);

        var actorIds = new HashSet<Guid>();
        foreach (var r in rows)
        {
            actorIds.Add(r.CreatedBy);
            if (r.ClosedBy.HasValue) actorIds.Add(r.ClosedBy.Value);
        }

        var actors = actorIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await dbContext.Employees.AsNoTracking()
                .Where(e => actorIds.Contains(e.Id))
                .ToDictionaryAsync(e => e.Id, e => e.FullName, cancellationToken);

        var items = rows.Select(r => new InventoryCountSummaryResponse(
            r.Id,
            r.CountCode,
            r.ScopeLabel,
            r.ShelfCode,
            r.CategoryId,
            r.SeriesId,
            r.Status,
            r.ExpectedCount,
            r.ScannedCount,
            r.VarianceCount,
            r.Note,
            r.CreatedBy,
            actors.GetValueOrDefault(r.CreatedBy, "Nhân viên kho"),
            r.CreatedAt,
            r.ClosedBy,
            r.ClosedBy.HasValue ? actors.GetValueOrDefault(r.ClosedBy.Value) : null,
            r.ClosedAt
        )).ToList();

        return new PagedResult<InventoryCountSummaryResponse>(items, totalCount, query.Page, query.PageSize);
    }

    public Task<InventoryCountDetailResponse> GetByIdAsync(
        Guid id,
        CancellationToken cancellationToken = default)
        => BuildDetailAsync(id, createdAdjustments: 0, cancellationToken);

    public async Task<InventoryCountDetailResponse> CreateAsync(
        CreateInventoryCountRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var shelf = string.IsNullOrWhiteSpace(request.ShelfCode) ? null : request.ShelfCode.Trim();
        var hasScope = shelf is not null || request.CategoryId.HasValue || request.SeriesId.HasValue || (request.CopyIds is { Count: > 0 });
        if (!hasScope)
        {
            throw new BadRequestException("Vui lòng chọn phạm vi kiểm kê (kệ, thể loại, bộ sách hoặc danh sách bản sách).");
        }

        var query = from c in dbContext.BookCopies
                    join e in dbContext.Editions.AsNoTracking() on c.EditionId equals e.Id
                    join t in dbContext.Titles.AsNoTracking() on e.TitleId equals t.Id
                    select new { Copy = c, Title = t };

        if (request.CopyIds is { Count: > 0 })
        {
            var ids = request.CopyIds.Distinct().ToList();
            query = query.Where(x => ids.Contains(x.Copy.Id));
        }

        if (shelf is not null)
        {
            var shelfLower = shelf.ToLower();
            query = query.Where(x => x.Copy.ShelfCode != null && x.Copy.ShelfCode.ToLower() == shelfLower);
        }

        if (request.SeriesId.HasValue)
        {
            query = query.Where(x => x.Title.SeriesId == request.SeriesId.Value);
        }

        if (request.CategoryId.HasValue)
        {
            query = query.Where(x => x.Title.CategoryId == request.CategoryId.Value);
        }

        var scopedCopyIds = await query.Select(x => x.Copy.Id).Distinct().ToListAsync(cancellationToken);
        if (scopedCopyIds.Count == 0)
        {
            throw new BadRequestException("Không tìm thấy bản sách nào thuộc phạm vi kiểm kê đã chọn.");
        }

        var scopedCopies = await dbContext.BookCopies
            .Where(c => scopedCopyIds.Contains(c.Id))
            .ToListAsync(cancellationToken);

        var lockedCopy = scopedCopies.FirstOrDefault(c => c.Status == BookCopyStatus.INVENTORY_LOCKED);
        if (lockedCopy is not null)
        {
            throw new ConflictException($"Bản sách '{lockedCopy.CopyBarcode}' đang bị khóa bởi một phiên kiểm kê hoặc phiếu xuất kho khác.");
        }

        var countableCopies = scopedCopies.Where(c => CountableStatuses.Contains(c.Status)).ToList();
        if (countableCopies.Count == 0)
        {
            throw new BadRequestException("Không có bản sách khả dụng nào trong phạm vi để lập phiên kiểm kê.");
        }

        var now = DateTime.UtcNow;
        var countNum = await dbContext.InventoryCounts.AsNoTracking().CountAsync(cancellationToken) + 1;
        var code = $"KK-{now:yyyyMMdd}-{countNum:D3}";
        while (await dbContext.InventoryCounts.AsNoTracking().AnyAsync(c => c.CountCode == code, cancellationToken))
        {
            countNum++;
            code = $"KK-{now:yyyyMMdd}-{countNum:D3}";
        }

        var scopeLabel = !string.IsNullOrWhiteSpace(request.ScopeLabel)
            ? request.ScopeLabel.Trim()
            : shelf is not null ? $"Kiểm kê kệ {shelf}" : "Kiểm kê theo phạm vi";

        var session = new InventoryCountModel
        {
            Id = Guid.NewGuid(),
            CountCode = code,
            ScopeLabel = scopeLabel,
            ShelfCode = shelf,
            CategoryId = request.CategoryId,
            SeriesId = request.SeriesId,
            Status = InventoryCountStatus.IN_PROGRESS,
            ExpectedCount = countableCopies.Count,
            ScannedCount = 0,
            VarianceCount = 0,
            Note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim(),
            CreatedBy = actorId,
            CreatedAt = now
        };

        var lines = new List<InventoryCountLineModel>(countableCopies.Count);
        foreach (var copy in countableCopies)
        {
            var prev = copy.Status;
            // BR-INV-002: Lock every book copy in scope so POS sales/rentals cannot touch it while counting.
            copy.Status = BookCopyStatus.INVENTORY_LOCKED;

            lines.Add(new InventoryCountLineModel
            {
                Id = Guid.NewGuid(),
                CountId = session.Id,
                CopyId = copy.Id,
                CopyBarcode = copy.CopyBarcode,
                PreviousStatus = prev,
                ExpectedStatus = prev,
                IsScanned = false
            });
        }

        dbContext.InventoryCounts.Add(session);
        dbContext.InventoryCountLines.AddRange(lines);
        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "INVENTORY_COUNT_CREATED",
                AuditEntityType,
                session.Id,
                null,
                new { session.CountCode, session.ScopeLabel, session.ExpectedCount },
                session.Note ?? $"Mở phiên kiểm kê {session.CountCode} và khóa {countableCopies.Count} bản sách",
                effectiveAuditCtx),
            cancellationToken);

        return await BuildDetailAsync(session.Id, 0, cancellationToken);
    }

    public async Task<InventoryCountDetailResponse> ScanCopyAsync(
        Guid countId,
        ScanInventoryCountLineRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var barcode = BookCopyValidator.NormalizeBarcode(request.CopyBarcode)
            ?? throw new BadRequestException("CopyBarcode không được để trống.");

        var session = await dbContext.InventoryCounts.FirstOrDefaultAsync(c => c.Id == countId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiên kiểm kê '{countId}'.");

        if (session.Status != InventoryCountStatus.IN_PROGRESS)
        {
            throw new ConflictException($"Phiên kiểm kê '{session.CountCode}' đã kết thúc ({session.Status}).");
        }

        var line = await dbContext.InventoryCountLines
            .FirstOrDefaultAsync(l => l.CountId == countId && l.CopyBarcode == barcode, cancellationToken)
            ?? throw new BadRequestException($"Bản sách '{barcode}' không thuộc phạm vi của phiên kiểm kê '{session.CountCode}'.");

        var observed = request.ObservedStatus ?? line.ExpectedStatus;
        if (observed != line.ExpectedStatus && !ObservableStatuses.Contains(observed))
        {
            throw new BadRequestException(
                $"Trạng thái quan sát '{observed}' không hợp lệ khi kiểm kê thực tế.");
        }

        var wasScanned = line.IsScanned;
        line.IsScanned = true;
        line.ScannedAt = DateTime.UtcNow;
        line.ScannedBy = actorId;
        line.ObservedStatus = observed;
        line.Note = string.IsNullOrWhiteSpace(request.Note) ? line.Note : request.Note.Trim();
        line.VarianceType = observed == line.ExpectedStatus
            ? null
            : observed == BookCopyStatus.DAMAGED
                ? InventoryVarianceType.DAMAGED
                : InventoryVarianceType.UNEXPECTED_STATUS;

        if (!wasScanned)
        {
            session.ScannedCount++;
        }

        await dbContext.SaveChangesAsync(cancellationToken);
        return await BuildDetailAsync(countId, 0, cancellationToken);
    }

    public async Task<InventoryCountDetailResponse> CloseAsync(
        Guid countId,
        CloseInventoryCountRequest? request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var session = await dbContext.InventoryCounts.FirstOrDefaultAsync(c => c.Id == countId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiên kiểm kê '{countId}'.");

        if (session.Status != InventoryCountStatus.IN_PROGRESS)
        {
            throw new ConflictException($"Phiên kiểm kê '{session.CountCode}' không ở trạng thái đang kiểm kê.");
        }

        var lines = await dbContext.InventoryCountLines
            .Where(l => l.CountId == countId)
            .ToListAsync(cancellationToken);

        var copyIds = lines.Select(l => l.CopyId).ToList();
        var copiesById = await dbContext.BookCopies
            .Where(c => copyIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, cancellationToken);

        var now = DateTime.UtcNow;
        var varianceCount = 0;
        var createdAdjustments = 0;
        var createAdjustments = request?.CreateAdjustmentRequestsForVariances ?? true;
        var adjustmentAudits = new List<CreateAuditLogEntry>();

        var openAdjustmentCopyIds = createAdjustments && copyIds.Count > 0
            ? (await (from r in dbContext.InventoryAdjustmentRequests.AsNoTracking()
                      join c in dbContext.InventoryChecks.AsNoTracking() on r.InventoryCheckId equals c.Id
                      where copyIds.Contains(c.CopyId) &&
                            (r.Status == InventoryAdjustmentStatus.PENDING_APPROVAL ||
                             r.Status == InventoryAdjustmentStatus.APPROVED)
                      select c.CopyId)
                .Distinct()
                .ToListAsync(cancellationToken)).ToHashSet()
            : new HashSet<Guid>();

        foreach (var line in lines)
        {
            if (!line.IsScanned)
            {
                line.ObservedStatus = BookCopyStatus.LOST;
                line.VarianceType = InventoryVarianceType.MISSING;
            }

            var hasVariance = line.VarianceType.HasValue;
            if (hasVariance)
            {
                varianceCount++;
                if (createAdjustments && !openAdjustmentCopyIds.Contains(line.CopyId))
                {
                    var requestedStatus = line.ObservedStatus ?? BookCopyStatus.LOST;
                    var reason = line.Note ?? $"Chênh lệch kiểm kê ({line.VarianceType}) từ phiên {session.CountCode}";
                    var rawCheckCode = $"{session.CountCode}-{createdAdjustments + 1:D2}";
                    var check = new InventoryCheckModel
                    {
                        Id = Guid.NewGuid(),
                        CheckCode = rawCheckCode[..Math.Min(20, rawCheckCode.Length)],
                        CopyId = line.CopyId,
                        ExpectedStatus = line.ExpectedStatus,
                        ObservedStatus = requestedStatus,
                        IsFound = line.IsScanned,
                        VarianceType = line.VarianceType,
                        Note = line.Note ?? $"Chênh lệch từ phiên kiểm kê {session.CountCode}",
                        CheckedBy = actorId,
                        CheckedAt = now
                    };
                    var adj = new InventoryAdjustmentRequestModel
                    {
                        Id = Guid.NewGuid(),
                        InventoryCheckId = check.Id,
                        RequestedStatus = requestedStatus,
                        Reason = reason,
                        Status = InventoryAdjustmentStatus.PENDING_APPROVAL,
                        RequestedBy = actorId,
                        RequestedAt = now
                    };
                    dbContext.InventoryChecks.Add(check);
                    dbContext.InventoryAdjustmentRequests.Add(adj);
                    openAdjustmentCopyIds.Add(line.CopyId);
                    adjustmentAudits.Add(InventoryAdjustmentAuditHelper.BuildRequestAudit(
                        InventoryAdjustmentAuditHelper.ActionCreate,
                        adj.Id,
                        null,
                        adj,
                        reason,
                        effectiveAuditCtx));
                    createdAdjustments++;
                }
                else if (!createAdjustments &&
                         copiesById.TryGetValue(line.CopyId, out var varianceCopy) &&
                         varianceCopy.Status == BookCopyStatus.INVENTORY_LOCKED)
                {
                    // Release variance copies when no adjustment request will manage their lock lifecycle.
                    varianceCopy.Status = line.PreviousStatus;
                }
            }
            else if (copiesById.TryGetValue(line.CopyId, out var copy) && copy.Status == BookCopyStatus.INVENTORY_LOCKED)
            {
                // Release matched copies immediately back to their previous status.
                copy.Status = line.PreviousStatus;
            }
        }

        session.Status = InventoryCountStatus.CLOSED;
        session.VarianceCount = varianceCount;
        session.ClosedBy = actorId;
        session.ClosedAt = now;
        if (!string.IsNullOrWhiteSpace(request?.Note))
        {
            session.Note = request.Note.Trim();
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        foreach (var entry in adjustmentAudits)
        {
            await auditLogService.CreateAuditLogEntryAsync(entry, cancellationToken);
        }

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "INVENTORY_COUNT_CLOSED",
                AuditEntityType,
                session.Id,
                null,
                new { session.CountCode, session.ExpectedCount, session.ScannedCount, session.VarianceCount, CreatedAdjustmentRequests = createdAdjustments },
                $"Đóng phiên kiểm kê {session.CountCode}: {session.ScannedCount}/{session.ExpectedCount} khớp, {varianceCount} chênh lệch",
                effectiveAuditCtx),
            cancellationToken);

        return await BuildDetailAsync(countId, createdAdjustments, cancellationToken);
    }

    public async Task<InventoryCountDetailResponse> CancelAsync(
        Guid countId,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var session = await dbContext.InventoryCounts.FirstOrDefaultAsync(c => c.Id == countId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiên kiểm kê '{countId}'.");

        if (session.Status != InventoryCountStatus.IN_PROGRESS)
        {
            throw new ConflictException($"Chỉ có thể hủy phiên kiểm kê đang thực hiện (trạng thái hiện tại: {session.Status}).");
        }

        var lines = await dbContext.InventoryCountLines.AsNoTracking()
            .Where(l => l.CountId == countId)
            .ToListAsync(cancellationToken);

        var copyIds = lines.Select(l => l.CopyId).ToList();
        var copiesById = await dbContext.BookCopies
            .Where(c => copyIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, cancellationToken);

        foreach (var line in lines)
        {
            if (copiesById.TryGetValue(line.CopyId, out var copy) && copy.Status == BookCopyStatus.INVENTORY_LOCKED)
            {
                copy.Status = line.PreviousStatus;
            }
        }

        session.Status = InventoryCountStatus.CANCELLED;
        session.ClosedBy = actorId;
        session.ClosedAt = DateTime.UtcNow;

        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "INVENTORY_COUNT_CANCELLED",
                AuditEntityType,
                session.Id,
                null,
                new { session.CountCode, ReleasedCopies = lines.Count },
                $"Hủy phiên kiểm kê {session.CountCode} và giải phóng {lines.Count} bản sách",
                effectiveAuditCtx),
            cancellationToken);

        return await BuildDetailAsync(countId, 0, cancellationToken);
    }

    private async Task<InventoryCountDetailResponse> BuildDetailAsync(
        Guid countId,
        int createdAdjustments,
        CancellationToken cancellationToken)
    {
        var session = await dbContext.InventoryCounts.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == countId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiên kiểm kê '{countId}'.");

        var lines = await dbContext.InventoryCountLines.AsNoTracking()
            .Where(l => l.CountId == countId)
            .OrderBy(l => l.CopyBarcode)
            .ToListAsync(cancellationToken);

        var copyIds = lines.Select(l => l.CopyId).Distinct().ToList();
        var titlesByCopyId = copyIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await (from c in dbContext.BookCopies.AsNoTracking()
                     where copyIds.Contains(c.Id)
                     join e in dbContext.Editions.AsNoTracking() on c.EditionId equals e.Id
                     join t in dbContext.Titles.AsNoTracking() on e.TitleId equals t.Id
                     select new { c.Id, Title = string.IsNullOrWhiteSpace(t.VolumeLabel) ? t.Name : $"{t.Name} - {t.VolumeLabel}" })
                .ToDictionaryAsync(x => x.Id, x => x.Title, cancellationToken);

        var actorIds = new HashSet<Guid> { session.CreatedBy };
        if (session.ClosedBy.HasValue) actorIds.Add(session.ClosedBy.Value);

        var actors = await dbContext.Employees.AsNoTracking()
            .Where(e => actorIds.Contains(e.Id))
            .ToDictionaryAsync(e => e.Id, e => e.FullName, cancellationToken);

        var lineResponses = lines.Select(l => new InventoryCountLineResponse(
            l.Id,
            l.CopyId,
            l.CopyBarcode,
            titlesByCopyId.GetValueOrDefault(l.CopyId, "Bản sách"),
            l.PreviousStatus,
            l.ExpectedStatus,
            l.IsScanned,
            l.ScannedAt,
            l.ScannedBy,
            l.ObservedStatus,
            l.VarianceType,
            l.Note
        )).ToList();

        return new InventoryCountDetailResponse(
            session.Id,
            session.CountCode,
            session.ScopeLabel,
            session.ShelfCode,
            session.CategoryId,
            session.SeriesId,
            session.Status,
            session.ExpectedCount,
            session.ScannedCount,
            session.VarianceCount,
            createdAdjustments,
            session.Note,
            session.CreatedBy,
            actors.GetValueOrDefault(session.CreatedBy, "Nhân viên kho"),
            session.CreatedAt,
            session.ClosedBy,
            session.ClosedBy.HasValue ? actors.GetValueOrDefault(session.ClosedBy.Value) : null,
            session.ClosedAt,
            lineResponses
        );
    }
}
