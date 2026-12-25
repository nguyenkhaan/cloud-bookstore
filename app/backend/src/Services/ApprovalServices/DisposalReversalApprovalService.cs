using backend.src.Data;
using backend.src.Dto.ApprovalDto;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.SaleDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services.ApprovalServices;

public class DisposalReversalApprovalService(
    AppDbContext dbContext,
    AuditLogService auditLogService,
    StockOutService? stockOutService = null,
    SaleService? saleService = null,
    CustomerBuybackService? customerBuybackService = null,
    PaymentService? paymentService = null)
{
    public const string AuditEntityType = "DISPOSAL_REVERSAL_APPROVAL";

    public async Task<PagedResult<DisposalReversalApprovalItemResponse>> GetPagedAsync(
        ApprovalQuery query,
        CancellationToken cancellationToken = default)
    {
        var page = Math.Max(1, query.Page);
        var pageSize = Math.Clamp(query.PageSize, 1, 100);

        var baseQuery = dbContext.ApprovalRequests.AsNoTracking();

        if (query.Status.HasValue)
        {
            baseQuery = baseQuery.Where(r => r.Status == query.Status.Value);
        }

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var term = query.Search.Trim().ToLower();
            var matchingEmployeeIds = await dbContext.Employees
                .AsNoTracking()
                .Where(e => e.FullName.ToLower().Contains(term))
                .Select(e => e.Id)
                .ToListAsync(cancellationToken);

            baseQuery = baseQuery.Where(r =>
                r.ReferenceCode.ToLower().Contains(term) ||
                r.TitleName.ToLower().Contains(term) ||
                r.Reason.ToLower().Contains(term) ||
                matchingEmployeeIds.Contains(r.RequestedBy));
        }

        var totalCount = await baseQuery.CountAsync(cancellationToken);
        var rows = await baseQuery
            .OrderByDescending(r => r.RequestedAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        var actorIds = new HashSet<Guid>();
        foreach (var row in rows)
        {
            actorIds.Add(row.RequestedBy);
            if (row.DecidedBy.HasValue) actorIds.Add(row.DecidedBy.Value);
        }

        var actors = actorIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await dbContext.Employees.AsNoTracking()
                .Where(e => actorIds.Contains(e.Id))
                .ToDictionaryAsync(e => e.Id, e => e.FullName, cancellationToken);

        var items = rows.Select(r => new DisposalReversalApprovalItemResponse(
            r.Id,
            r.RequestType,
            r.ReferenceCode,
            r.TitleName,
            r.Amount,
            r.Reason,
            r.Status,
            r.RequestedBy,
            actors.GetValueOrDefault(r.RequestedBy, "Nhân viên"),
            r.RequestedAt,
            r.DecidedBy,
            r.DecidedBy.HasValue ? actors.GetValueOrDefault(r.DecidedBy.Value) : null,
            r.DecidedAt,
            r.Status == ApprovalStatus.REJECTED ? r.DecisionReason : null
        )).ToList();

        return new PagedResult<DisposalReversalApprovalItemResponse>(items, totalCount, page, pageSize);
    }

    public async Task<DisposalReversalApprovalDetailResponse> GetByIdAsync(
        Guid id,
        CancellationToken cancellationToken = default)
    {
        var req = await dbContext.ApprovalRequests.AsNoTracking()
            .FirstOrDefaultAsync(r => r.Id == id || r.SourceEntityId == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy yêu cầu: {id}");

        var logs = await dbContext.AuditLogs.AsNoTracking()
            .Where(a => a.EntityType == AuditEntityType && (a.EntityId == req.Id || a.EntityId == req.SourceEntityId))
            .OrderByDescending(a => a.OccurredAt)
            .ToListAsync(cancellationToken);

        var actorIds = new HashSet<Guid> { req.RequestedBy };
        if (req.DecidedBy.HasValue) actorIds.Add(req.DecidedBy.Value);
        foreach (var log in logs)
        {
            if (log.ActorId.HasValue) actorIds.Add(log.ActorId.Value);
        }

        var actors = await dbContext.Employees.AsNoTracking()
            .Where(e => actorIds.Contains(e.Id))
            .ToDictionaryAsync(e => e.Id, e => e.FullName, cancellationToken);

        var auditItems = logs.Select(l => new ApprovalAuditItem(
            l.Id,
            l.OccurredAt,
            l.ActorId,
            l.ActorId.HasValue ? actors.GetValueOrDefault(l.ActorId.Value) : null,
            l.Action,
            l.BeforeData,
            l.AfterData,
            l.Reason
        )).ToList();

        return new DisposalReversalApprovalDetailResponse(
            req.Id,
            req.RequestType,
            req.ReferenceCode,
            req.TitleName,
            req.Amount,
            req.Reason,
            req.Status,
            req.RequestedBy,
            actors.GetValueOrDefault(req.RequestedBy, "Nhân viên"),
            req.RequestedAt,
            req.DecidedBy,
            req.DecidedBy.HasValue ? actors.GetValueOrDefault(req.DecidedBy.Value) : null,
            req.DecidedAt,
            req.DecisionReason,
            req.Details,
            auditItems
        );
    }

    public async Task<DisposalReversalApprovalDetailResponse> UpdateStatusAsync(
        Guid id,
        UpdateApprovalStatusRequestDto dto,
        bool isAdmin,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        if (!isAdmin)
        {
            throw new ForbiddenException("Chỉ Quản trị viên (Admin) mới có quyền phê duyệt hủy hóa đơn hoặc xuất hủy sách.");
        }

        var actorId = auditContext.ActorId
            ?? throw new ForbiddenException("Không xác định được danh tính người phê duyệt.");

        var req = await dbContext.ApprovalRequests
            .FirstOrDefaultAsync(r => r.Id == id || r.SourceEntityId == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy yêu cầu: {id}");

        if (req.RequestedBy == actorId)
        {
            throw new ForbiddenException("Người lập yêu cầu không được tự phê duyệt yêu cầu của chính mình.");
        }

        if (dto.Status != ApprovalStatus.APPROVED && dto.Status != ApprovalStatus.REJECTED)
        {
            throw new BadRequestException("Trạng thái xử lý phải là APPROVED hoặc REJECTED.");
        }

        if (dto.Status == ApprovalStatus.REJECTED && string.IsNullOrWhiteSpace(dto.Reason))
        {
            throw new BadRequestException("Bắt buộc phải nhập lý do khi từ chối yêu cầu.");
        }

        if (req.SourceEntityType == StockOutHelper.SourceEntityType)
        {
            var svc = stockOutService ?? new StockOutService(dbContext, auditLogService);
            if (dto.Status == ApprovalStatus.APPROVED)
            {
                await svc.ApproveStockOutAsync(req.SourceEntityId, isAdmin, dto.Reason, auditContext, cancellationToken);
            }
            else
            {
                await svc.RejectStockOutAsync(req.SourceEntityId, isAdmin, dto.Reason, auditContext, cancellationToken);
            }

            return await GetByIdAsync(req.Id, cancellationToken);
        }

        if (req.Status != ApprovalStatus.PENDING_APPROVAL)
        {
            throw new ConflictException($"Yêu cầu '{req.ReferenceCode}' đã được xử lý trước đó ({req.Status}).");
        }

        if (dto.Status == ApprovalStatus.APPROVED)
        {
            if (req.SourceEntityType == SaleService.SaleReversalSourceEntityType)
            {
                if (saleService is null)
                {
                    throw new InvalidOperationException("Không thể thực thi hủy hóa đơn bán vì dịch vụ SaleService chưa được cấu hình.");
                }
                var refundMethod = ParseRefundMethod(req.Details);
                await saleService.ExecuteReversalAsync(
                    req.SourceEntityId,
                    refundMethod,
                    actorId,
                    dto.Reason ?? req.Reason,
                    auditContext,
                    cancellationToken);
            }
            else if (req.SourceEntityType == CustomerBuybackService.BuybackReversalSourceEntityType)
            {
                if (customerBuybackService is null)
                {
                    throw new InvalidOperationException("Không thể thực thi đảo phiếu thu mua vì dịch vụ CustomerBuybackService chưa được cấu hình.");
                }
                await customerBuybackService.ExecuteReversalAsync(
                    req.SourceEntityId,
                    actorId,
                    dto.Reason ?? req.Reason,
                    auditContext,
                    cancellationToken);
            }
            else if (req.SourceEntityType == PaymentService.PaymentReversalSourceEntityType)
            {
                if (paymentService is null)
                {
                    throw new InvalidOperationException("Không thể thực thi đảo thanh toán vì dịch vụ PaymentService chưa được cấu hình.");
                }
                await paymentService.ExecuteReversalAsync(
                    req.SourceEntityId,
                    actorId,
                    dto.Reason ?? req.Reason,
                    cancellationToken);
            }
        }

        var previousStatus = req.Status;
        var now = DateTime.UtcNow;
        req.Status = dto.Status;
        req.DecidedBy = actorId;
        req.DecidedAt = now;
        req.DecisionReason = dto.Reason?.Trim();

        await dbContext.SaveChangesAsync(cancellationToken);

        var action = dto.Status == ApprovalStatus.APPROVED ? "REVERSAL_APPROVED" : "REVERSAL_REJECTED";
        await auditLogService.CreateAuditLogEntryAsync(new CreateAuditLogEntry(
            action,
            AuditEntityType,
            req.Id,
            new { Status = previousStatus.ToString() },
            new { Status = dto.Status.ToString(), ApprovedBy = actorId, Reason = req.DecisionReason },
            dto.Reason ?? (dto.Status == ApprovalStatus.APPROVED ? "Chấp thuận phê duyệt" : "Từ chối yêu cầu"),
            auditContext
        ), cancellationToken);

        return await GetByIdAsync(req.Id, cancellationToken);
    }

    public async Task<DisposalReversalApprovalDetailResponse> CreateAsync(
        CreateDisposalReversalApprovalRequestDto dto,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = auditContext.ActorId
            ?? throw new ForbiddenException("Không xác định được danh tính người lập yêu cầu.");

        if (dto.RequestType == "HỦY_HÓA_ĐƠN_BÁN")
        {
            if (dto.ReferenceId is not Guid invoiceId || invoiceId == Guid.Empty)
            {
                throw new BadRequestException("Cần chọn hóa đơn bán gốc để yêu cầu đảo hóa đơn.");
            }

            var svc = saleService ?? throw new InvalidOperationException("Dịch vụ SaleService chưa được cấu hình.");
            var approval = await svc.RequestReversalAsync(
                invoiceId,
                new RequestSaleReversalRequest(dto.Reason, ParseRefundMethod(dto.Details)),
                auditContext,
                cancellationToken);
            return await GetByIdAsync(approval.Id, cancellationToken);
        }

        var entryId = Guid.NewGuid();
        var now = DateTime.UtcNow;
        var titleName = "Xuất hủy sách tổn thất";

        var sourceEntityId = dto.ReferenceId ?? entryId;

        var req = new ApprovalRequestModel
        {
            Id = entryId,
            RequestType = dto.RequestType,
            SourceEntityType = "DisposalReversal",
            SourceEntityId = sourceEntityId,
            ReferenceCode = dto.ReferenceCode,
            TitleName = titleName,
            Amount = dto.Amount,
            Reason = dto.Reason,
            Details = dto.Details,
            Status = ApprovalStatus.PENDING_APPROVAL,
            RequestedBy = actorId,
            RequestedAt = now
        };

        dbContext.ApprovalRequests.Add(req);
        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(new CreateAuditLogEntry(
            "REVERSAL_CREATED",
            AuditEntityType,
            entryId,
            null,
            new { req.RequestType, req.ReferenceCode, req.TitleName, req.Amount, req.Details },
            dto.Reason,
            auditContext
        ), cancellationToken);

        return await GetByIdAsync(entryId, cancellationToken);
    }

    private static PaymentMethod ParseRefundMethod(string? details)
    {
        if (!string.IsNullOrWhiteSpace(details) &&
            details.Contains("BANK_TRANSFER", StringComparison.OrdinalIgnoreCase))
        {
            return PaymentMethod.BANK_TRANSFER;
        }

        return PaymentMethod.CASH;
    }
}
