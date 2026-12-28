using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.StockOutDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services;

public class StockOutService(
    AppDbContext dbContext,
    AuditLogService auditLogService)
{
    public Task<PagedResult<StockOutDetailResponse>> GetStockOutsAsync(
        StockOutQuery query,
        CancellationToken cancellationToken = default)
        => StockOutHelper.GetPagedAsync(dbContext, query, cancellationToken);

    public Task<StockOutDetailResponse> GetStockOutByIdAsync(
        Guid id,
        CancellationToken cancellationToken = default)
        => StockOutHelper.GetByIdAsync(dbContext, id, cancellationToken);

    public async Task<StockOutDetailResponse> CreateStockOutAsync(
        CreateStockOutRequest request,
        bool isAdmin,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockOutHelper.RequireActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var (normalizedType, typeLabel, targetStatus) = StockOutHelper.ResolveStockOutType(request.StockOutType);
        var reason = StockOutHelper.ValidateReason(request.Reason);
        var evidenceFileName = StockOutHelper.ValidateOptionalText(request.EvidenceFileName, "Đường dẫn / tên tệp bằng chứng", 255);
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);
        var resolvedCopies = await StockOutHelper.ValidateAndLoadCopiesAsync(dbContext, request.Lines, cancellationToken);

        var now = DateTime.UtcNow;
        var existingCount = await dbContext.StockOuts.AsNoTracking().CountAsync(cancellationToken);
        var slipId = Guid.NewGuid();
        var slipCode = $"OUT-{now:yyyyMMdd}-{(existingCount + 1):D3}";
        while (await dbContext.StockOuts.AsNoTracking().AnyAsync(s => s.Code == slipCode, cancellationToken))
        {
            existingCount++;
            slipCode = $"OUT-{now:yyyyMMdd}-{(existingCount + 1):D3}";
        }

        var totalCost = resolvedCopies.Sum(x => x.Copy.CostPrice > 0 ? x.Copy.CostPrice : (x.Copy.SellingPrice ?? 0L));
        var initialStatus = isAdmin ? ApprovalStatus.APPROVED : ApprovalStatus.PENDING_APPROVAL;

        var slip = new StockOutModel
        {
            Id = slipId,
            Code = slipCode,
            StockOutType = normalizedType,
            StockOutTypeLabel = typeLabel,
            TargetStatus = targetStatus,
            Status = initialStatus,
            Reason = reason,
            EvidenceFileName = evidenceFileName,
            TotalCost = totalCost,
            CreatedBy = actorId,
            CreatedAt = now,
            ApprovedBy = isAdmin ? actorId : null,
            ApprovedAt = isAdmin ? now : null
        };

        var lineEntities = new List<StockOutLineModel>(resolvedCopies.Count);
        foreach (var (copy, titleName, lineReason) in resolvedCopies)
        {
            var previousStatus = copy.Status;
            // B7: Lock copy while stock-out is pending approval / approved so POS cannot sell or rent it.
            copy.Status = BookCopyStatus.INVENTORY_LOCKED;

            lineEntities.Add(new StockOutLineModel
            {
                Id = Guid.NewGuid(),
                StockOutId = slipId,
                CopyId = copy.Id,
                CopyBarcode = copy.CopyBarcode,
                TitleName = titleName,
                ConditionGrade = copy.ConditionGrade,
                ConditionNote = copy.ConditionNote,
                CostPrice = copy.CostPrice > 0 ? copy.CostPrice : (copy.SellingPrice ?? 0L),
                PreviousStatus = previousStatus,
                TargetStatus = targetStatus,
                LineReason = lineReason
            });
        }

        var summaryTitle = $"{typeLabel} ({lineEntities.Count} bản: {string.Join(", ", lineEntities.Take(2).Select(l => l.CopyBarcode))})";
        var approvalRequest = new ApprovalRequestModel
        {
            Id = slipId,
            RequestType = "XUẤT_HỦY_SÁCH",
            SourceEntityType = StockOutHelper.SourceEntityType,
            SourceEntityId = slipId,
            ReferenceCode = slipCode,
            TitleName = summaryTitle,
            Amount = totalCost,
            Reason = reason,
            Details = slip.EvidenceFileName,
            Status = initialStatus,
            RequestedBy = actorId,
            RequestedAt = now,
            DecidedBy = isAdmin ? actorId : null,
            DecidedAt = isAdmin ? now : null
        };

        dbContext.StockOuts.Add(slip);
        dbContext.StockOutLines.AddRange(lineEntities);
        dbContext.ApprovalRequests.Add(approvalRequest);
        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                StockOutHelper.ActionCreated,
                StockOutHelper.AuditEntityType,
                slipId,
                null,
                new { slip.Code, slip.StockOutType, slip.TotalCost, CopyCount = lineEntities.Count, Status = slip.Status.ToString() },
                reason,
                effectiveAuditCtx),
            cancellationToken);

        if (isAdmin)
        {
            await auditLogService.CreateAuditLogEntryAsync(
                new CreateAuditLogEntry(
                    StockOutHelper.ActionApproved,
                    StockOutHelper.AuditEntityType,
                    slipId,
                    null,
                    new { Status = ApprovalStatus.APPROVED.ToString(), ApprovedBy = actorId },
                    "Quản trị viên lập và phê duyệt phiếu xuất kho",
                    effectiveAuditCtx),
                cancellationToken);
        }

        if (transaction is not null) await transaction.CommitAsync(cancellationToken);
        return await StockOutHelper.GetByIdAsync(dbContext, slipId, cancellationToken);
    }

    public async Task<StockOutDetailResponse> ApproveStockOutAsync(
        Guid id,
        bool isAdmin,
        string? note,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        if (!isAdmin)
        {
            throw new ForbiddenException("Chỉ Quản trị viên (Admin) mới có quyền phê duyệt phiếu xuất kho.");
        }

        var actorId = await StockOutHelper.RequireActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var decisionNote = StockOutHelper.ValidateOptionalText(note, "Ghi chú phê duyệt", 500);

        var slip = await dbContext.StockOuts.FirstOrDefaultAsync(s => s.Id == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu xuất kho với ID '{id}'.");

        if (slip.Status != ApprovalStatus.PENDING_APPROVAL)
        {
            throw new ConflictException($"Phiếu xuất kho '{slip.Code}' đang ở trạng thái {slip.Status}, không thể phê duyệt.");
        }

        if (slip.CreatedBy == actorId)
        {
            throw new ForbiddenException("Người lập phiếu xuất kho không được tự phê duyệt phiếu của chính mình.");
        }

        var now = DateTime.UtcNow;
        slip.Status = ApprovalStatus.APPROVED;
        slip.ApprovedBy = actorId;
        slip.ApprovedAt = now;
        slip.DecisionReason = decisionNote;

        var approval = await dbContext.ApprovalRequests
            .FirstOrDefaultAsync(a => a.SourceEntityType == StockOutHelper.SourceEntityType && a.SourceEntityId == id, cancellationToken);
        if (approval is not null)
        {
            approval.Status = ApprovalStatus.APPROVED;
            approval.DecidedBy = actorId;
            approval.DecidedAt = now;
            approval.DecisionReason = slip.DecisionReason;
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                StockOutHelper.ActionApproved,
                StockOutHelper.AuditEntityType,
                id,
                new { Status = ApprovalStatus.PENDING_APPROVAL.ToString() },
                new { Status = ApprovalStatus.APPROVED.ToString(), ApprovedBy = actorId },
                slip.DecisionReason ?? "Phê duyệt phiếu xuất kho",
                effectiveAuditCtx),
            cancellationToken);

        return await StockOutHelper.GetByIdAsync(dbContext, id, cancellationToken);
    }

    public async Task<StockOutDetailResponse> RejectStockOutAsync(
        Guid id,
        bool isAdmin,
        string? reason,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        if (!isAdmin)
        {
            throw new ForbiddenException("Chỉ Quản trị viên (Admin) mới có quyền từ chối phiếu xuất kho.");
        }

        if (string.IsNullOrWhiteSpace(reason))
        {
            throw new BadRequestException("Bắt buộc phải nhập lý do khi từ chối phiếu xuất kho.");
        }

        var trimmedReason = StockOutHelper.ValidateOptionalText(reason, "Lý do từ chối", 500)!;
        var actorId = await StockOutHelper.RequireActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var slip = await dbContext.StockOuts.FirstOrDefaultAsync(s => s.Id == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu xuất kho với ID '{id}'.");

        if (slip.Status is not (ApprovalStatus.PENDING_APPROVAL or ApprovalStatus.APPROVED))
        {
            throw new ConflictException($"Phiếu xuất kho '{slip.Code}' đang ở trạng thái {slip.Status}, không thể từ chối.");
        }

        var now = DateTime.UtcNow;
        var previousSlipStatus = slip.Status;
        slip.Status = ApprovalStatus.REJECTED;
        slip.ApprovedBy = actorId;
        slip.ApprovedAt = now;
        slip.DecisionReason = trimmedReason;

        await UnlockCopiesAsync(id, cancellationToken);

        var approval = await dbContext.ApprovalRequests
            .FirstOrDefaultAsync(a => a.SourceEntityType == StockOutHelper.SourceEntityType && a.SourceEntityId == id, cancellationToken);
        if (approval is not null)
        {
            approval.Status = ApprovalStatus.REJECTED;
            approval.DecidedBy = actorId;
            approval.DecidedAt = now;
            approval.DecisionReason = slip.DecisionReason;
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                StockOutHelper.ActionRejected,
                StockOutHelper.AuditEntityType,
                id,
                new { Status = previousSlipStatus.ToString() },
                new { Status = ApprovalStatus.REJECTED.ToString(), RejectedBy = actorId, Reason = slip.DecisionReason },
                slip.DecisionReason,
                effectiveAuditCtx),
            cancellationToken);

        return await StockOutHelper.GetByIdAsync(dbContext, id, cancellationToken);
    }

    public async Task<StockOutDetailResponse> CancelStockOutAsync(
        Guid id,
        bool isAdmin,
        string? reason,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockOutHelper.RequireActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var validatedCancelReason = StockOutHelper.ValidateOptionalText(reason, "Lý do hủy phiếu xuất", 500);

        var slip = await dbContext.StockOuts.FirstOrDefaultAsync(s => s.Id == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu xuất kho với ID '{id}'.");

        if (!isAdmin && slip.CreatedBy != actorId)
        {
            throw new ForbiddenException("Chỉ người lập phiếu hoặc Quản trị viên mới có quyền hủy phiếu xuất kho.");
        }

        if (slip.Status is not (ApprovalStatus.PENDING_APPROVAL or ApprovalStatus.APPROVED))
        {
            throw new ConflictException($"Phiếu xuất kho '{slip.Code}' đang ở trạng thái {slip.Status}, không thể hủy.");
        }

        var previousSlipStatus = slip.Status;
        var trimmedReason = validatedCancelReason ?? "Hủy phiếu xuất kho";
        slip.Status = ApprovalStatus.CANCELLED;
        slip.DecisionReason = trimmedReason;

        await UnlockCopiesAsync(id, cancellationToken);

        var approval = await dbContext.ApprovalRequests
            .FirstOrDefaultAsync(a => a.SourceEntityType == StockOutHelper.SourceEntityType && a.SourceEntityId == id, cancellationToken);
        if (approval is not null)
        {
            approval.Status = ApprovalStatus.CANCELLED;
            approval.DecidedBy = actorId;
            approval.DecidedAt = DateTime.UtcNow;
            approval.DecisionReason = trimmedReason;
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                StockOutHelper.ActionCancelled,
                StockOutHelper.AuditEntityType,
                id,
                new { Status = previousSlipStatus.ToString() },
                new { Status = ApprovalStatus.CANCELLED.ToString(), CancelledBy = actorId },
                trimmedReason,
                effectiveAuditCtx),
            cancellationToken);

        return await StockOutHelper.GetByIdAsync(dbContext, id, cancellationToken);
    }

    public async Task<StockOutDetailResponse> ConfirmStockOutAsync(
        Guid id,
        bool isAdmin,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockOutHelper.RequireActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var slip = await dbContext.StockOuts.FirstOrDefaultAsync(s => s.Id == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu xuất kho với ID '{id}'.");

        if (slip.Status == ApprovalStatus.COMPLETED)
        {
            throw new ConflictException($"Phiếu xuất kho '{slip.Code}' đã được xác nhận xuất kho trước đó.");
        }

        if (slip.Status is ApprovalStatus.REJECTED or ApprovalStatus.CANCELLED)
        {
            throw new ConflictException($"Phiếu xuất kho '{slip.Code}' đang ở trạng thái {slip.Status} nên không thể xuất kho.");
        }

        if (slip.Status == ApprovalStatus.PENDING_APPROVAL && !isAdmin)
        {
            throw new ForbiddenException("Phiếu xuất kho đang chờ Quản trị viên phê duyệt trước khi xác nhận xuất kho.");
        }

        var lines = await dbContext.StockOutLines
            .Where(l => l.StockOutId == slip.Id)
            .ToListAsync(cancellationToken);

        var copyIds = lines.Select(l => l.CopyId).ToList();
        var copies = await dbContext.BookCopies
            .Where(c => copyIds.Contains(c.Id))
            .ToListAsync(cancellationToken);

        if (copies.Count != lines.Count)
        {
            throw new ConflictException(
                $"Một hoặc nhiều bản sách trong phiếu xuất '{slip.Code}' không còn tồn tại trong kho.");
        }

        // Validate every copy before mutating any row to prevent partial commits.
        foreach (var copy in copies)
        {
            if (copy.Status != BookCopyStatus.INVENTORY_LOCKED)
            {
                throw new ConflictException(
                    $"Bản sách '{copy.CopyBarcode}' đang ở trạng thái {copy.Status} (yêu cầu INVENTORY_LOCKED) nên không thể xác nhận xuất kho.");
            }

            await BookCopyValidator.EnsureNoActiveReferenceAsync(dbContext, copy.Id, cancellationToken);
        }

        await using var transaction = dbContext.Database.IsRelational()
            ? await dbContext.Database.BeginTransactionAsync(cancellationToken)
            : null;

        var now = DateTime.UtcNow;
        if (slip.Status == ApprovalStatus.PENDING_APPROVAL && isAdmin)
        {
            slip.ApprovedBy = actorId;
            slip.ApprovedAt = now;
        }

        var linesByCopyId = lines.ToDictionary(l => l.CopyId);
        var copyAudits = new List<CreateAuditLogEntry>(copies.Count);

        foreach (var copy in copies)
        {
            linesByCopyId.TryGetValue(copy.Id, out var lineInfo);
            var previousStatus = lineInfo?.PreviousStatus ?? copy.Status;
            copy.Status = slip.TargetStatus;
            if (!string.IsNullOrWhiteSpace(lineInfo?.LineReason))
            {
                copy.ConditionNote = lineInfo.LineReason;
            }

            copyAudits.Add(new CreateAuditLogEntry(
                StockOutHelper.ActionBookCopyStatusChange,
                StockOutHelper.BookCopyAuditEntityType,
                copy.Id,
                new { Status = previousStatus.ToString() },
                new { Status = slip.TargetStatus.ToString(), SlipCode = slip.Code },
                $"Xuất kho theo phiếu {slip.Code}: {slip.Reason}",
                effectiveAuditCtx));
        }

        slip.Status = ApprovalStatus.COMPLETED;
        slip.ConfirmedBy = actorId;
        slip.ConfirmedAt = now;

        var approval = await dbContext.ApprovalRequests
            .FirstOrDefaultAsync(a => a.SourceEntityType == StockOutHelper.SourceEntityType && a.SourceEntityId == id, cancellationToken);
        if (approval is not null && approval.Status is ApprovalStatus.PENDING_APPROVAL or ApprovalStatus.APPROVED)
        {
            approval.Status = ApprovalStatus.COMPLETED;
            approval.DecidedBy ??= actorId;
            approval.DecidedAt ??= now;
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        foreach (var entry in copyAudits)
        {
            await auditLogService.CreateAuditLogEntryAsync(entry, cancellationToken);
        }

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                StockOutHelper.ActionConfirmed,
                StockOutHelper.AuditEntityType,
                id,
                null,
                new
                {
                    Status = ApprovalStatus.COMPLETED.ToString(),
                    ConfirmedBy = actorId,
                    UpdatedCopies = copies.Count,
                    TargetStatus = slip.TargetStatus.ToString()
                },
                $"Đã xác nhận xuất kho {copies.Count} bản sách (chuyển sang {slip.TargetStatus})",
                effectiveAuditCtx),
            cancellationToken);

        if (transaction is not null)
        {
            await transaction.CommitAsync(cancellationToken);
        }

        return await StockOutHelper.GetByIdAsync(dbContext, id, cancellationToken);
    }

    private async Task UnlockCopiesAsync(Guid stockOutId, CancellationToken cancellationToken)
    {
        var lines = await dbContext.StockOutLines.AsNoTracking()
            .Where(l => l.StockOutId == stockOutId)
            .ToListAsync(cancellationToken);

        var copyIds = lines.Select(l => l.CopyId).ToList();
        var copies = await dbContext.BookCopies
            .Where(c => copyIds.Contains(c.Id))
            .ToListAsync(cancellationToken);

        var prevByCopyId = lines.ToDictionary(l => l.CopyId, l => l.PreviousStatus);
        foreach (var copy in copies)
        {
            if (copy.Status == BookCopyStatus.INVENTORY_LOCKED &&
                prevByCopyId.TryGetValue(copy.Id, out var prevStatus))
            {
                copy.Status = prevStatus;
            }
        }
    }
}
