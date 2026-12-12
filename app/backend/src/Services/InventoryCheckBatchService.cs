using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.InventoryCheckDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services;

public class InventoryCheckBatchService(AppDbContext db, AuditLogService audit)
{
    public async Task<InventoryCheckBatchResponse> CreateAsync(CreateInventoryCheckRequest request,
        AuditLogContext context, CancellationToken ct = default)
    {
        var actor = InventoryAdjustmentValidator.RequireActorId(context);
        var barcodes = request.CopyBarcodes?.Select(BookCopyValidator.NormalizeBarcode).ToArray();
        if (barcodes is null || barcodes.Length == 0 || barcodes.Length > 1000 ||
            barcodes.Any(string.IsNullOrWhiteSpace) || barcodes.Distinct().Count() != barcodes.Length)
            throw new BadRequestException("Danh sách CopyBarcode phải có 1–1000 mã duy nhất, không rỗng.");

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var copies = await db.BookCopies.AsNoTracking()
            .Where(c => barcodes.Contains(c.CopyBarcode)).ToListAsync(ct);
        if (copies.Count != barcodes.Length)
            throw new BadRequestException("Một hoặc nhiều CopyBarcode không tồn tại.");
        if (copies.Any(c => c.Status is not (BookCopyStatus.AVAILABLE or BookCopyStatus.DAMAGED)))
            throw new ConflictException("Chỉ bản sách khả dụng hoặc hư hỏng mới được đưa vào đợt kiểm kê.");

        // Conditional update makes overlapping batches contend on the same copy rows.
        var allIds = copies.Select(c => c.Id).ToArray();
        var openAdjustments = from adjustment in db.InventoryAdjustmentRequests.AsNoTracking()
            join check in db.InventoryChecks.AsNoTracking() on adjustment.InventoryCheckId equals check.Id
            where allIds.Contains(check.CopyId) &&
                (adjustment.Status == InventoryAdjustmentStatus.PENDING_APPROVAL ||
                 adjustment.Status == InventoryAdjustmentStatus.APPROVED)
            select adjustment.Id;
        if (await openAdjustments.AnyAsync(ct))
            throw new ConflictException("Một bản sách đang có đề nghị điều chỉnh chờ xử lý.");
        var locked = 0;
        foreach (var status in new[] { BookCopyStatus.AVAILABLE, BookCopyStatus.DAMAGED })
        {
            var ids = copies.Where(c => c.Status == status).Select(c => c.Id).ToArray();
            if (ids.Length == 0) continue;
            locked += await db.BookCopies.Where(c => ids.Contains(c.Id) && c.Status == status)
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.Status, BookCopyStatus.INVENTORY_LOCKED), ct);
        }
        if (locked != copies.Count)
            throw new ConflictException("Bản sách đã đổi trạng thái trong lúc mở kiểm kê. Hãy thử lại.");
        if (await openAdjustments.AnyAsync(ct))
            throw new ConflictException("Một bản sách vừa nhận đề nghị điều chỉnh; không thể mở kiểm kê.");

        var batch = new InventoryCheckBatchModel { CreatedBy = actor };
        db.InventoryCheckBatches.Add(batch);
        foreach (var copy in copies)
            db.InventoryChecks.Add(new InventoryCheckModel
            {
                BatchId = batch.Id, CheckCode = $"CK-{batch.Id.ToString("N")[..16].ToUpperInvariant()}",
                CopyId = copy.Id, ExpectedStatus = copy.Status, CheckedBy = actor
            });
        await db.SaveChangesAsync(ct);
        await audit.CreateAuditLogEntryAsync(new CreateAuditLogEntry("INVENTORY_CHECK_OPEN", "INVENTORY_CHECK_BATCH",
            batch.Id, null, new { batch.Id, CopyIds = copies.Select(c => c.Id).ToArray() },
            "Mở đợt kiểm kê", context), ct);
        await tx.CommitAsync(ct);
        return await GetAsync(batch.Id, ct);
    }

    public async Task<InventoryCheckBatchResponse> GetAsync(Guid id, CancellationToken ct = default)
    {
        var batch = await db.InventoryCheckBatches.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct)
            ?? throw new NotFoundException("Đợt kiểm kê không tồn tại.");
        var rows = await (from check in db.InventoryChecks.AsNoTracking()
                          join copy in db.BookCopies.AsNoTracking() on check.CopyId equals copy.Id
                          where check.BatchId == id
                          orderby copy.CopyBarcode
                          select new { check, copy.CopyBarcode }).ToListAsync(ct);
        var checkIds = rows.Select(x => x.check.Id).ToArray();
        var requests = await db.InventoryAdjustmentRequests.AsNoTracking()
            .Where(x => checkIds.Contains(x.InventoryCheckId))
            .Select(x => new { x.InventoryCheckId, x.Id }).ToListAsync(ct);
        var copies = rows.Select(x => new InventoryCheckCopyResponse(x.check.Id, x.CopyBarcode,
            x.check.ExpectedStatus, x.check.ObservedStatus, x.check.IsFound, x.check.VarianceType,
            requests.FirstOrDefault(r => r.InventoryCheckId == x.check.Id)?.Id)).ToArray();
        return new(batch.Id, batch.Status, batch.CreatedAt, batch.ClosedAt,
            copies.Length, copies.Count(x => x.IsFound), copies);
    }

    public async Task<InventoryCheckBatchResponse> ScanAsync(Guid id, ScanInventoryCheckRequest request,
        AuditLogContext context, CancellationToken ct = default)
    {
        var actor = InventoryAdjustmentValidator.RequireActorId(context);
        var barcode = BookCopyValidator.NormalizeBarcode(request.CopyBarcode)
            ?? throw new BadRequestException("CopyBarcode không được để trống.");
        if (request.ObservedStatus is { } observed && observed is not (BookCopyStatus.AVAILABLE or BookCopyStatus.DAMAGED))
            throw new BadRequestException("Trạng thái quét chỉ có thể là AVAILABLE hoặc DAMAGED.");
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var batch = await db.InventoryCheckBatches
            .FromSqlInterpolated($"SELECT * FROM inventory_check_batches WHERE \"Id\" = {id} FOR UPDATE")
            .FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Đợt kiểm kê không tồn tại.");
        if (batch.Status != "OPEN") throw new ConflictException("Đợt kiểm kê đã đóng.");
        var row = await (from check in db.InventoryChecks
                         join copy in db.BookCopies on check.CopyId equals copy.Id
                         where check.BatchId == id && copy.CopyBarcode == barcode
                         select check).FirstOrDefaultAsync(ct)
            ?? throw new BadRequestException("CopyBarcode nằm ngoài phạm vi kiểm kê.");
        if (row.IsFound) throw new ConflictException("CopyBarcode đã được quét trong đợt này.");
        row.IsFound = true;
        row.ObservedStatus = request.ObservedStatus ?? row.ExpectedStatus;
        row.VarianceType = row.ObservedStatus == row.ExpectedStatus ? InventoryVarianceType.NONE :
            row.ObservedStatus == BookCopyStatus.DAMAGED ? InventoryVarianceType.DAMAGED : InventoryVarianceType.UNEXPECTED_STATUS;
        row.CheckedBy = actor;
        row.CheckedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        await audit.CreateAuditLogEntryAsync(new CreateAuditLogEntry("INVENTORY_CHECK_SCAN", "INVENTORY_CHECK_BATCH",
            id, null, new { row.CopyId, row.ObservedStatus }, "Quét kiểm kê", context), ct);
        await tx.CommitAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<InventoryCheckBatchResponse> CompleteAsync(Guid id, AuditLogContext context, CancellationToken ct = default)
    {
        var actor = InventoryAdjustmentValidator.RequireActorId(context);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var batch = await db.InventoryCheckBatches
            .FromSqlInterpolated($"SELECT * FROM inventory_check_batches WHERE \"Id\" = {id} FOR UPDATE")
            .FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Đợt kiểm kê không tồn tại.");
        if (batch.Status != "OPEN") throw new ConflictException("Đợt kiểm kê đã đóng.");
        var rows = await db.InventoryChecks.Where(x => x.BatchId == id).ToListAsync(ct);
        var requests = new List<InventoryAdjustmentRequestModel>();
        foreach (var row in rows)
        {
            var copy = await db.BookCopies.FirstAsync(x => x.Id == row.CopyId, ct);
            if (copy.Status != BookCopyStatus.INVENTORY_LOCKED)
                throw new ConflictException("Bản sách đã bị thay đổi ngoài đợt kiểm kê.");
            var target = !row.IsFound ? BookCopyStatus.LOST : row.ObservedStatus!.Value;
            if (target == row.ExpectedStatus)
            {
                copy.Status = row.ExpectedStatus;
                continue;
            }
            row.VarianceType = !row.IsFound ? InventoryVarianceType.MISSING : row.VarianceType;
            await InventoryAdjustmentWorkflowHelper.EnsureNoOpenRequestForCopyAsync(db, copy.Id, copy.CopyBarcode, ct);
            var adjustment = new InventoryAdjustmentRequestModel
            {
                InventoryCheckId = row.Id, RequestedStatus = target,
                Reason = $"Chênh lệch kiểm kê đợt {id}", RequestedBy = actor
            };
            db.InventoryAdjustmentRequests.Add(adjustment);
            requests.Add(adjustment);
        }
        batch.Status = "COMPLETED";
        batch.ClosedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        await audit.CreateAuditLogEntryAsync(new CreateAuditLogEntry("INVENTORY_CHECK_COMPLETE", "INVENTORY_CHECK_BATCH",
            id, null, new { batch.Status, batch.ClosedAt }, "Hoàn tất đối chiếu kiểm kê", context), ct);
        foreach (var adjustment in requests)
            await audit.CreateAuditLogEntryAsync(InventoryAdjustmentAuditHelper.BuildRequestAudit(
                InventoryAdjustmentAuditHelper.ActionCreate, adjustment.Id, null, adjustment,
                adjustment.Reason, context), ct);
        await tx.CommitAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<InventoryCheckBatchResponse> CancelAsync(Guid id, AuditLogContext context, CancellationToken ct = default)
    {
        InventoryAdjustmentValidator.RequireActorId(context);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var batch = await db.InventoryCheckBatches
            .FromSqlInterpolated($"SELECT * FROM inventory_check_batches WHERE \"Id\" = {id} FOR UPDATE")
            .FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Đợt kiểm kê không tồn tại.");
        if (batch.Status != "OPEN") throw new ConflictException("Chỉ có thể hủy đợt kiểm kê đang mở.");
        var rows = await db.InventoryChecks.Where(x => x.BatchId == id).ToListAsync(ct);
        foreach (var row in rows)
        {
            var copy = await db.BookCopies.FirstAsync(x => x.Id == row.CopyId, ct);
            if (copy.Status != BookCopyStatus.INVENTORY_LOCKED)
                throw new ConflictException("Bản sách đã bị thay đổi ngoài đợt kiểm kê.");
            copy.Status = row.ExpectedStatus;
        }
        batch.Status = "CANCELLED";
        batch.ClosedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        await audit.CreateAuditLogEntryAsync(new CreateAuditLogEntry("INVENTORY_CHECK_CANCEL", "INVENTORY_CHECK_BATCH",
            id, null, new { batch.Status, batch.ClosedAt }, "Hủy đợt kiểm kê", context), ct);
        await tx.CommitAsync(ct);
        return await GetAsync(id, ct);
    }
}
