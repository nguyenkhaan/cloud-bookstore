using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.BookCopyDto;
using backend.src.Dto.Common;
using backend.src.Dto.InventoryAdjustmentDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace backend.src.Services;

/// <summary>
/// Coordinates inventory adjustment lifecycle transitions while delegating queries, validation, workflow, and audit persistence to helpers.
/// </summary>
public class InventoryAdjustmentService(
    AppDbContext dbContext,
    AuditLogService auditLogService,
    ILogger<InventoryAdjustmentService> logger,
    TimeProvider timeProvider)
{
    public const string AuditEntityType = InventoryAdjustmentAuditHelper.AuditEntityType;
    public const string BookCopyAuditEntityType = InventoryAdjustmentAuditHelper.BookCopyAuditEntityType;
    public const string ActionCreate = InventoryAdjustmentAuditHelper.ActionCreate;
    public const string ActionApprove = InventoryAdjustmentAuditHelper.ActionApprove;
    public const string ActionReject = InventoryAdjustmentAuditHelper.ActionReject;
    public const string ActionApply = InventoryAdjustmentAuditHelper.ActionApply;
    public const string ActionCancel = InventoryAdjustmentAuditHelper.ActionCancel;
    public const string ActionRetentionDelete = InventoryAdjustmentAuditHelper.ActionRetentionDelete;
    public const string BookCopyStatusAction = InventoryAdjustmentAuditHelper.BookCopyStatusAction;
    public const string RetentionSettingKey = InventoryAdjustmentQueryHelper.RetentionSettingKey;

    public Task<PagedResult<InventoryAdjustmentRequestResponse>> GetRequestsAsync(
        InventoryAdjustmentQuery query,
        CancellationToken cancellationToken = default)
        => InventoryAdjustmentQueryHelper.GetPagedAsync(dbContext, query, cancellationToken);

    public Task<InventoryAdjustmentStatsResponse> GetStatsAsync(CancellationToken cancellationToken = default)
        => InventoryAdjustmentQueryHelper.GetStatsAsync(dbContext, cancellationToken);

    public Task<InventoryAdjustmentRequestDetailResponse> GetByIdAsync(
        Guid id,
        CancellationToken cancellationToken = default)
        => InventoryAdjustmentQueryHelper.GetDetailAsync(dbContext, id, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);

    public async Task<InventoryAdjustmentRequestDetailResponse> CreateAsync(
        CreateInventoryAdjustmentRequestDto dto,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = InventoryAdjustmentValidator.RequireActorId(auditContext);
        var requestedStatus = dto.RequestedStatus
            ?? throw new BadRequestException("Trạng thái đề xuất (RequestedStatus) không được để trống.");
        var reason = InventoryAdjustmentValidator.RequireText(dto.Reason, "Lý do điều chỉnh");
        var checkNote = InventoryAdjustmentValidator.OptionalText(dto.CheckNote, "Ghi chú kiểm kê");
        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);
        var (existingCheck, copy) = await InventoryAdjustmentWorkflowHelper.ResolveTargetAsync(dbContext, dto, cancellationToken);
        if (dbContext.Database.IsRelational())
        {
            await SaleInvoiceHelper.LockBookCopiesByIdsAsync(dbContext, [copy.Id], cancellationToken);
            await dbContext.Entry(copy).ReloadAsync(cancellationToken);
        }
        if (copy.Status == BookCopyStatus.INVENTORY_LOCKED)
        {
            throw new ConflictException("Bản sách đang khóa kiểm kê hoặc xuất kho; không thể tạo đề nghị điều chỉnh thủ công.");
        }
        await InventoryAdjustmentValidator.EnsureCopyEligibleForStatusAsync(dbContext, copy, requestedStatus, cancellationToken);
        await InventoryAdjustmentWorkflowHelper.EnsureNoOpenRequestForCopyAsync(dbContext, copy.Id, copy.CopyBarcode, cancellationToken);

        var check = await InventoryAdjustmentWorkflowHelper.EnsureOrCreateCheckAsync(
            dbContext, existingCheck, copy, dto, requestedStatus, reason, checkNote, actorId, now, cancellationToken);

        var request = new InventoryAdjustmentRequestModel
        {
            Id = Guid.NewGuid(),
            InventoryCheckId = check.Id,
            RequestedStatus = requestedStatus,
            Reason = reason,
            Status = InventoryAdjustmentStatus.PENDING_APPROVAL,
            RequestedBy = actorId,
            RequestedAt = now
        };
        dbContext.InventoryAdjustmentRequests.Add(request);

        try
        {
            await InventoryAdjustmentAuditHelper.SaveWithAuditsAsync(
                dbContext,
                auditLogService,
                [InventoryAdjustmentAuditHelper.BuildRequestAudit(ActionCreate, request.Id, null, request, reason, auditContext)],
                cancellationToken);
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            throw new ConflictException("Mã kiểm kê hoặc yêu cầu điều chỉnh bị trùng lặp. Vui lòng thử lại.");
        }

        if (transaction is not null) await transaction.CommitAsync(cancellationToken);

        logger.LogInformation(
            "Created inventory adjustment request {RequestId} for copy {CopyBarcode} -> {RequestedStatus}",
            request.Id, copy.CopyBarcode, requestedStatus);

        return await GetByIdAsync(request.Id, cancellationToken);
    }

    public async Task<InventoryAdjustmentRequestDetailResponse> UpdateStatusAsync(
        Guid id,
        UpdateInventoryAdjustmentStatusDto dto,
        bool isAdmin,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = InventoryAdjustmentValidator.RequireActorId(auditContext);
        var target = dto.Status
            ?? throw new BadRequestException("Trạng thái xử lý (Status) không được để trống.");

        if (target == InventoryAdjustmentStatus.CANCELLED)
        {
            return await CancelAsync(id, new CancelInventoryAdjustmentRequestDto(dto.Reason), isAdmin, auditContext, cancellationToken);
        }

        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);
        var request = await GetRequestForUpdateAsync(id, cancellationToken);

        InventoryAdjustmentValidator.EnsureAdminCanProcess(request, isAdmin, actorId);
        InventoryAdjustmentValidator.EnsureStatusTransitionAllowed(request.Status, target);

        var before = InventoryAdjustmentAuditHelper.ToAuditSnapshot(request);
        var audits = await InventoryAdjustmentWorkflowHelper.ApplyStatusTransitionAsync(
            dbContext,
            request,
            target,
            dto.Reason,
            actorId,
            timeProvider.GetUtcNow().UtcDateTime,
            before,
            auditContext,
            cancellationToken);

        if (target == InventoryAdjustmentStatus.REJECTED)
        {
            var unlockAudit = await RestoreLockedCopyIfApplicableAsync(request.InventoryCheckId, auditContext, cancellationToken);
            if (unlockAudit is not null) audits.Add(unlockAudit);
        }

        await InventoryAdjustmentAuditHelper.SaveWithAuditsAsync(dbContext, auditLogService, audits, cancellationToken);

        if (transaction is not null) await transaction.CommitAsync(cancellationToken);

        logger.LogInformation(
            "Updated inventory adjustment request {RequestId} -> {Status} by {ActorId}",
            request.Id, request.Status, actorId);

        return await GetByIdAsync(request.Id, cancellationToken);
    }

    public async Task<InventoryAdjustmentRequestDetailResponse> CancelAsync(
        Guid id,
        CancelInventoryAdjustmentRequestDto? dto,
        bool isAdmin,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = InventoryAdjustmentValidator.RequireActorId(auditContext);
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);
        var request = await GetRequestForUpdateAsync(id, cancellationToken);

        InventoryAdjustmentValidator.EnsureCanCancel(request, isAdmin, actorId);

        var reason = InventoryAdjustmentValidator.RequireText(dto?.Reason, "Lý do hủy yêu cầu");
        var before = InventoryAdjustmentAuditHelper.ToAuditSnapshot(request);
        request.Status = InventoryAdjustmentStatus.CANCELLED;
        request.RejectionReason = reason;

        var audits = new List<CreateAuditLogEntry>
        {
            InventoryAdjustmentAuditHelper.BuildRequestAudit(ActionCancel, request.Id, before, request, reason, auditContext)
        };
        var unlockAudit = await RestoreLockedCopyIfApplicableAsync(request.InventoryCheckId, auditContext, cancellationToken);
        if (unlockAudit is not null) audits.Add(unlockAudit);

        await InventoryAdjustmentAuditHelper.SaveWithAuditsAsync(
            dbContext,
            auditLogService,
            audits,
            cancellationToken);

        if (transaction is not null) await transaction.CommitAsync(cancellationToken);

        logger.LogInformation("Cancelled inventory adjustment request {RequestId} by {ActorId}", request.Id, actorId);
        return await GetByIdAsync(request.Id, cancellationToken);
    }

    private async Task<InventoryAdjustmentRequestModel> GetRequestForUpdateAsync(Guid id, CancellationToken cancellationToken)
    {
        var request = dbContext.Database.IsRelational()
            ? await dbContext.InventoryAdjustmentRequests
                .FromSqlInterpolated($"SELECT * FROM inventory_adjustment_requests WHERE \"Id\" = {id} FOR UPDATE")
                .FirstOrDefaultAsync(cancellationToken)
            : await dbContext.InventoryAdjustmentRequests.FirstOrDefaultAsync(r => r.Id == id, cancellationToken);
        return request ?? throw new NotFoundException($"Yêu cầu điều chỉnh kho với ID '{id}' không tồn tại.");
    }

    private async Task<CreateAuditLogEntry?> RestoreLockedCopyIfApplicableAsync(
        Guid checkId,
        AuditLogContext auditContext,
        CancellationToken cancellationToken)
    {
        var check = await dbContext.InventoryChecks
            .FirstOrDefaultAsync(x => x.Id == checkId, cancellationToken);
        if (check is null || check.ExpectedStatus == BookCopyStatus.INVENTORY_LOCKED)
        {
            return null;
        }

        var copy = (await SaleInvoiceHelper.LockBookCopiesByIdsAsync(dbContext, [check.CopyId], cancellationToken)).FirstOrDefault();
        if (copy is null || copy.Status != BookCopyStatus.INVENTORY_LOCKED)
        {
            return null;
        }

        var hasActiveCount = await (
            from line in dbContext.InventoryCountLines.AsNoTracking()
            join count in dbContext.InventoryCounts.AsNoTracking() on line.CountId equals count.Id
            where line.CopyId == copy.Id && count.Status == InventoryCountStatus.IN_PROGRESS
            select line.Id).AnyAsync(cancellationToken);
        if (hasActiveCount)
        {
            return null;
        }

        var hasActiveStockOut = await (
            from line in dbContext.StockOutLines.AsNoTracking()
            join slip in dbContext.StockOuts.AsNoTracking() on line.StockOutId equals slip.Id
            where line.CopyId == copy.Id &&
                  (slip.Status == ApprovalStatus.DRAFT ||
                   slip.Status == ApprovalStatus.PENDING_APPROVAL ||
                   slip.Status == ApprovalStatus.APPROVED)
            select line.Id).AnyAsync(cancellationToken);
        if (hasActiveStockOut)
        {
            return null;
        }

        var before = copy.ToAuditSnapshot();
        copy.Status = check.ExpectedStatus;
        return InventoryAdjustmentAuditHelper.BuildCopyStatusAudit(
            copy,
            before,
            check.CheckCode,
            "Đề nghị bị từ chối hoặc hủy; giải phóng khóa kiểm kê.",
            auditContext);
    }

    public async Task DeleteByRetentionAsync(
        Guid id,
        bool isAdmin,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = InventoryAdjustmentValidator.RequireActorId(auditContext);
        if (!isAdmin)
        {
            throw new ForbiddenException("Chỉ ADMIN mới có quyền dọn dữ liệu yêu cầu điều chỉnh quá hạn retention.");
        }

        var request = await dbContext.InventoryAdjustmentRequests
            .FirstOrDefaultAsync(r => r.Id == id, cancellationToken)
            ?? throw new NotFoundException($"Yêu cầu điều chỉnh kho với ID '{id}' không tồn tại.");

        var retentionDays = await InventoryAdjustmentQueryHelper.GetRetentionDaysAsync(dbContext, cancellationToken);
        InventoryAdjustmentValidator.EnsureRetentionSatisfied(request, retentionDays, timeProvider.GetUtcNow().UtcDateTime);

        var before = InventoryAdjustmentAuditHelper.ToAuditSnapshot(request);
        dbContext.InventoryAdjustmentRequests.Remove(request);

        await InventoryAdjustmentAuditHelper.SaveWithAuditsAsync(
            dbContext,
            auditLogService,
            [
                InventoryAdjustmentAuditHelper.BuildRequestAudit(
                    ActionRetentionDelete,
                    id,
                    before,
                    null,
                    $"Xóa bản ghi yêu cầu điều chỉnh đã hết thời hạn lưu trữ ({retentionDays} ngày).",
                    auditContext)
            ],
            cancellationToken);

        logger.LogInformation(
            "Deleted expired inventory adjustment request {RequestId} under retention policy ({Days} days) by {ActorId}",
            id, retentionDays, actorId);
    }
}
