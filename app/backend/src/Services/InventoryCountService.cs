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
        string[]? normalizedBarcodes = null;
        if (request.CopyBarcodes is { Count: > 0 })
        {
            normalizedBarcodes = request.CopyBarcodes.Select(BookCopyValidator.NormalizeBarcode).ToArray()!;
            if (normalizedBarcodes.Length > 1000 ||
                normalizedBarcodes.Any(string.IsNullOrWhiteSpace) ||
                normalizedBarcodes.Distinct().Count() != normalizedBarcodes.Length)
            {
                throw new BadRequestException("Danh sách CopyBarcode phải có 1–1000 mã duy nhất, không rỗng.");
            }
        }

        var hasScope = shelf is not null
            || request.CategoryId.HasValue
            || request.SeriesId.HasValue
            || (request.CopyIds is { Count: > 0 })
            || (normalizedBarcodes is { Length: > 0 });
        if (!hasScope)
        {
            throw new BadRequestException("Vui lòng chọn phạm vi kiểm kê (kệ, thể loại, bộ sách hoặc danh sách bản sách).");
        }

        var isRelational = dbContext.Database.IsRelational();
        await using var tx = isRelational ? await dbContext.Database.BeginTransactionAsync(cancellationToken) : null;

        var query = from c in dbContext.BookCopies.AsNoTracking()
                    join e in dbContext.Editions.AsNoTracking() on c.EditionId equals e.Id
                    join t in dbContext.Titles.AsNoTracking() on e.TitleId equals t.Id
                    select new { Copy = c, Title = t };

        if (request.CopyIds is { Count: > 0 })
        {
            var ids = request.CopyIds.Distinct().ToList();
            query = query.Where(x => ids.Contains(x.Copy.Id));
        }

        if (normalizedBarcodes is { Length: > 0 })
        {
            query = query.Where(x => normalizedBarcodes.Contains(x.Copy.CopyBarcode));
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

        var scopedCopies = isRelational
            ? await dbContext.BookCopies.AsNoTracking()
                .Where(c => scopedCopyIds.Contains(c.Id))
                .ToListAsync(cancellationToken)
            : await dbContext.BookCopies
                .Where(c => scopedCopyIds.Contains(c.Id))
                .ToListAsync(cancellationToken);

        if (normalizedBarcodes is { Length: > 0 } && scopedCopies.Count != normalizedBarcodes.Length)
        {
            throw new BadRequestException("Một hoặc nhiều CopyBarcode không tồn tại hoặc không khớp phạm vi lọc.");
        }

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

        if (normalizedBarcodes is { Length: > 0 } && countableCopies.Count != normalizedBarcodes.Length)
        {
            throw new ConflictException("Chỉ bản sách khả dụng, hư hỏng hoặc chờ nhập mới được đưa vào phiên kiểm kê.");
        }

        var countableIds = countableCopies.Select(c => c.Id).ToArray();
        var openAdjustmentsQuery =
            from adjustment in dbContext.InventoryAdjustmentRequests.AsNoTracking()
            join check in dbContext.InventoryChecks.AsNoTracking() on adjustment.InventoryCheckId equals check.Id
            where countableIds.Contains(check.CopyId) &&
                  (adjustment.Status == InventoryAdjustmentStatus.PENDING_APPROVAL ||
                   adjustment.Status == InventoryAdjustmentStatus.APPROVED)
            select adjustment.Id;

        if (await openAdjustmentsQuery.AnyAsync(cancellationToken))
        {
            throw new ConflictException("Một bản sách trong phạm vi đang có đề nghị điều chỉnh chờ xử lý.");
        }

        var previousStatuses = countableCopies.ToDictionary(c => c.Id, c => c.Status);

        if (isRelational)
        {
            var lockedCount = 0;
            foreach (var status in CountableStatuses)
            {
                var ids = countableCopies.Where(c => c.Status == status).Select(c => c.Id).ToArray();
                if (ids.Length == 0) continue;
                lockedCount += await dbContext.BookCopies
                    .Where(c => ids.Contains(c.Id) && c.Status == status)
                    .ExecuteUpdateAsync(s => s.SetProperty(c => c.Status, BookCopyStatus.INVENTORY_LOCKED), cancellationToken);
            }

            if (lockedCount != countableCopies.Count)
            {
                throw new ConflictException("Bản sách đã đổi trạng thái trong lúc mở kiểm kê. Vui lòng thử lại.");
            }

            if (await openAdjustmentsQuery.AnyAsync(cancellationToken))
            {
                throw new ConflictException("Một bản sách vừa nhận đề nghị điều chỉnh; không thể mở phiên kiểm kê.");
            }
        }
        else
        {
            foreach (var copy in countableCopies)
            {
                // BR-INV-002: Lock every book copy in scope so POS sales/rentals cannot touch it while counting.
                copy.Status = BookCopyStatus.INVENTORY_LOCKED;
            }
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

        var lines = countableCopies.Select(copy => new InventoryCountLineModel
        {
            Id = Guid.NewGuid(),
            CountId = session.Id,
            CopyId = copy.Id,
            CopyBarcode = copy.CopyBarcode,
            PreviousStatus = previousStatuses[copy.Id],
            ExpectedStatus = previousStatuses[copy.Id],
            IsScanned = false
        }).ToList();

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

        if (tx is not null)
        {
            await tx.CommitAsync(cancellationToken);
        }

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

        if (request.ObservedStatus is { } requestedObserved &&
            requestedObserved is not (BookCopyStatus.AVAILABLE or BookCopyStatus.DAMAGED))
        {
            throw new BadRequestException("Trạng thái quét chỉ có thể là AVAILABLE hoặc DAMAGED.");
        }

        var isRelational = dbContext.Database.IsRelational();
        await using var tx = isRelational ? await dbContext.Database.BeginTransactionAsync(cancellationToken) : null;

        var session = await LockSessionForUpdateAsync(countId, isRelational, cancellationToken);

        if (session.Status != InventoryCountStatus.IN_PROGRESS)
        {
            throw new ConflictException($"Phiên kiểm kê '{session.CountCode}' đã kết thúc ({session.Status}).");
        }

        var line = await dbContext.InventoryCountLines
            .FirstOrDefaultAsync(l => l.CountId == countId && l.CopyBarcode == barcode, cancellationToken)
            ?? throw new BadRequestException($"Bản sách '{barcode}' không thuộc phạm vi của phiên kiểm kê '{session.CountCode}'.");

        if (line.IsScanned)
        {
            throw new ConflictException($"Bản sách '{barcode}' đã được quét trong phiên kiểm kê này.");
        }

        var observed = request.ObservedStatus ?? line.ExpectedStatus;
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
        session.ScannedCount++;

        await dbContext.SaveChangesAsync(cancellationToken);

        if (tx is not null)
        {
            await tx.CommitAsync(cancellationToken);
        }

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

        var isRelational = dbContext.Database.IsRelational();
        await using var tx = isRelational ? await dbContext.Database.BeginTransactionAsync(cancellationToken) : null;

        var session = await LockSessionForUpdateAsync(countId, isRelational, cancellationToken);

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
        var createdAdjustments = new List<InventoryAdjustmentRequestModel>();
        var createAdjustments = request?.CreateAdjustmentRequestsForVariances ?? true;

        foreach (var line in lines)
        {
            if (!copiesById.TryGetValue(line.CopyId, out var copy) || copy.Status != BookCopyStatus.INVENTORY_LOCKED)
            {
                throw new ConflictException($"Bản sách '{line.CopyBarcode}' đã bị thay đổi ngoài phiên kiểm kê.");
            }

            if (!line.IsScanned)
            {
                line.ObservedStatus = BookCopyStatus.LOST;
                line.VarianceType = InventoryVarianceType.MISSING;
            }

            var hasVariance = line.VarianceType.HasValue;
            if (hasVariance)
            {
                varianceCount++;
                if (createAdjustments)
                {
                    await InventoryAdjustmentWorkflowHelper.EnsureNoOpenRequestForCopyAsync(
                        dbContext, copy.Id, copy.CopyBarcode, cancellationToken);

                    var rawCode = $"{session.CountCode}-{createdAdjustments.Count + 1:D2}";
                    var check = new InventoryCheckModel
                    {
                        Id = Guid.NewGuid(),
                        CheckCode = rawCode[..Math.Min(20, rawCode.Length)],
                        CopyId = line.CopyId,
                        ExpectedStatus = line.ExpectedStatus,
                        ObservedStatus = line.ObservedStatus,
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
                        RequestedStatus = line.ObservedStatus ?? BookCopyStatus.LOST,
                        Reason = line.Note ?? $"Chênh lệch kiểm kê ({line.VarianceType}) từ phiên {session.CountCode}",
                        Status = InventoryAdjustmentStatus.PENDING_APPROVAL,
                        RequestedBy = actorId,
                        RequestedAt = now
                    };
                    dbContext.InventoryChecks.Add(check);
                    dbContext.InventoryAdjustmentRequests.Add(adj);
                    createdAdjustments.Add(adj);
                }
                else
                {
                    // No adjustment request created -> release lock immediately so copy is not stuck in INVENTORY_LOCKED.
                    copy.Status = line.PreviousStatus;
                }
            }
            else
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

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "INVENTORY_COUNT_CLOSED",
                AuditEntityType,
                session.Id,
                null,
                new { session.CountCode, session.ExpectedCount, session.ScannedCount, session.VarianceCount, CreatedAdjustmentRequests = createdAdjustments.Count },
                $"Đóng phiên kiểm kê {session.CountCode}: {session.ScannedCount}/{session.ExpectedCount} khớp, {varianceCount} chênh lệch",
                effectiveAuditCtx),
            cancellationToken);

        foreach (var adjustment in createdAdjustments)
        {
            await auditLogService.CreateAuditLogEntryAsync(
                InventoryAdjustmentAuditHelper.BuildRequestAudit(
                    InventoryAdjustmentAuditHelper.ActionCreate,
                    adjustment.Id,
                    null,
                    adjustment,
                    adjustment.Reason,
                    effectiveAuditCtx),
                cancellationToken);
        }

        if (tx is not null)
        {
            await tx.CommitAsync(cancellationToken);
        }

        return await BuildDetailAsync(countId, createdAdjustments.Count, cancellationToken);
    }

    public async Task<InventoryCountDetailResponse> CancelAsync(
        Guid countId,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var isRelational = dbContext.Database.IsRelational();
        await using var tx = isRelational ? await dbContext.Database.BeginTransactionAsync(cancellationToken) : null;

        var session = await LockSessionForUpdateAsync(countId, isRelational, cancellationToken);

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
            if (!copiesById.TryGetValue(line.CopyId, out var copy) || copy.Status != BookCopyStatus.INVENTORY_LOCKED)
            {
                throw new ConflictException($"Bản sách '{line.CopyBarcode}' đã bị thay đổi ngoài phiên kiểm kê.");
            }

            copy.Status = line.PreviousStatus;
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

        if (tx is not null)
        {
            await tx.CommitAsync(cancellationToken);
        }

        return await BuildDetailAsync(countId, 0, cancellationToken);
    }

    private async Task<InventoryCountModel> LockSessionForUpdateAsync(
        Guid countId,
        bool isRelational,
        CancellationToken cancellationToken)
    {
        var session = isRelational
            ? await dbContext.InventoryCounts
                .FromSqlInterpolated($"SELECT * FROM inventory_counts WHERE \"Id\" = {countId} FOR UPDATE")
                .FirstOrDefaultAsync(cancellationToken)
            : await dbContext.InventoryCounts
                .FirstOrDefaultAsync(c => c.Id == countId, cancellationToken);

        return session ?? throw new NotFoundException($"Không tìm thấy phiên kiểm kê '{countId}'.");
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
