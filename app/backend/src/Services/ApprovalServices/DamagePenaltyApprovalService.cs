using backend.src.Data;
using backend.src.Dto.ApprovalDto;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Exceptions;
using backend.src.Infrastructure;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services.ApprovalServices;

public class DamagePenaltyApprovalService(
    AppDbContext dbContext,
    AuditLogService auditLogService,
    TimeProvider timeProvider,
    ICloudinaryService? cloudinaryService = null)
{
    public const string AuditEntityType = "DAMAGE_PENALTY_APPROVAL";

    public async Task<PagedResult<DamagePenaltyApprovalItemResponse>> GetPagedAsync(
        ApprovalQuery query,
        CancellationToken cancellationToken = default)
    {
        var page = Math.Max(1, query.Page);
        var pageSize = Math.Clamp(query.PageSize, 1, 100);

        var baseQuery = dbContext.RentalLines
            .AsNoTracking()
            .Where(r => r.DamageNeedsApproval);

        if (query.Status.HasValue)
        {
            if (query.Status == ApprovalStatus.PENDING_APPROVAL)
            {
                baseQuery = baseQuery.Where(r => r.DamageApprovedBy == null && r.DamageApprovalReason == null);
            }
            else if (query.Status == ApprovalStatus.APPROVED)
            {
                baseQuery = baseQuery.Where(r => r.DamageApprovedBy != null);
            }
            else if (query.Status == ApprovalStatus.REJECTED)
            {
                baseQuery = baseQuery.Where(r => r.DamageApprovedBy == null && r.DamageApprovalReason != null);
            }
        }

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var term = query.Search.Trim().ToLower();
            var matchingCustomerIds = await dbContext.Customers
                .AsNoTracking()
                .Where(c => c.FullName.ToLower().Contains(term) || c.Phone.ToLower().Contains(term))
                .Select(c => c.Id)
                .ToListAsync(cancellationToken);

            var matchingSlipIds = await dbContext.RentalSlips
                .AsNoTracking()
                .Where(s => s.SlipNo.ToLower().Contains(term) || matchingCustomerIds.Contains(s.CustomerId))
                .Select(s => s.Id)
                .ToListAsync(cancellationToken);

            var matchingCopyIds = await dbContext.BookCopies
                .AsNoTracking()
                .Join(dbContext.Editions.AsNoTracking(), c => c.EditionId, e => e.Id, (c, e) => new { c.Id, c.CopyBarcode, e.TitleId })
                .Join(dbContext.Titles.AsNoTracking(), x => x.TitleId, t => t.Id, (x, t) => new { x.Id, x.CopyBarcode, TitleName = t.Name })
                .Where(x => x.CopyBarcode.ToLower().Contains(term) || x.TitleName.ToLower().Contains(term))
                .Select(x => x.Id)
                .ToListAsync(cancellationToken);

            baseQuery = baseQuery.Where(r =>
                matchingSlipIds.Contains(r.SlipId) ||
                matchingCopyIds.Contains(r.CopyId) ||
                (r.DamageNote != null && r.DamageNote.ToLower().Contains(term)));
        }

        var totalCount = await baseQuery.CountAsync(cancellationToken);

        var lines = await baseQuery
            .OrderByDescending(r => r.DueAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        var lineIds = lines.Select(l => l.Id).ToList();
        var slipIds = lines.Select(l => l.SlipId).Distinct().ToList();
        var copyIds = lines.Select(l => l.CopyId).Distinct().ToList();
        var approverIds = lines.Where(l => l.DamageApprovedBy.HasValue).Select(l => l.DamageApprovedBy!.Value).Distinct().ToList();

        var slips = await dbContext.RentalSlips
            .AsNoTracking()
            .Where(s => slipIds.Contains(s.Id))
            .ToDictionaryAsync(s => s.Id, cancellationToken);

        var requests = await GetLatestRequestsAsync(lineIds, cancellationToken);
        var creatorIds = requests.Values.Where(a => a.ActorId.HasValue).Select(a => a.ActorId!.Value).Distinct().ToList();
        var allEmployeeIds = approverIds.Concat(creatorIds).Distinct().ToList();

        var customerIds = slips.Values.Select(s => s.CustomerId).Distinct().ToList();
        var customers = await dbContext.Customers
            .AsNoTracking()
            .Include(c => c.MembershipTier)
            .Where(c => customerIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, cancellationToken);

        var copies = await dbContext.BookCopies
            .AsNoTracking()
            .Where(c => copyIds.Contains(c.Id))
            .Join(dbContext.Editions, c => c.EditionId, e => e.Id, (c, e) => new { Copy = c, e.TitleId })
            .Join(dbContext.Titles, x => x.TitleId, t => t.Id, (x, t) => new { x.Copy.Id, x.Copy.CopyBarcode, TitleName = t.Name })
            .ToDictionaryAsync(x => x.Id, cancellationToken);

        var employees = allEmployeeIds.Count == 0
            ? new Dictionary<Guid, EmployeeModel>()
            : await dbContext.Employees
                .AsNoTracking()
                .Where(e => allEmployeeIds.Contains(e.Id))
                .ToDictionaryAsync(e => e.Id, cancellationToken);

        var approvedAtByLineId = lineIds.Count == 0
            ? new Dictionary<Guid, DateTime>()
            : await dbContext.AuditLogs
                .AsNoTracking()
                .Where(a => a.EntityType == AuditEntityType &&
                            a.Action == "DAMAGE_PENALTY_APPROVED" &&
                            lineIds.Contains(a.EntityId))
                .GroupBy(a => a.EntityId)
                .Select(g => new { EntityId = g.Key, ApprovedAt = g.Max(x => x.OccurredAt) })
                .ToDictionaryAsync(x => x.EntityId, x => x.ApprovedAt, cancellationToken);

        var items = lines.Select(l =>
        {
            slips.TryGetValue(l.SlipId, out var slip);
            CustomerModel? customer = null;
            if (slip != null) customers.TryGetValue(slip.CustomerId, out customer);
            copies.TryGetValue(l.CopyId, out var copy);
            requests.TryGetValue(l.Id, out var request);
            employees.TryGetValue(request?.ActorId ?? Guid.Empty, out var creator);
            employees.TryGetValue(l.DamageApprovedBy ?? Guid.Empty, out var approver);
            DateTime? approvedAt = l.DamageApprovedBy != null && approvedAtByLineId.TryGetValue(l.Id, out var dt) ? dt : null;

            var approvalStatus = l.DamageApprovedBy != null ? ApprovalStatus.APPROVED
                : (l.DamageApprovalReason != null ? ApprovalStatus.REJECTED : ApprovalStatus.PENDING_APPROVAL);

            var penaltyPct = l.BookPriceSnapshot > 0
                ? Math.Round((decimal)l.ChargedDamagePenalty / l.BookPriceSnapshot * 100, 1)
                : 0m;

            return new DamagePenaltyApprovalItemResponse(
                l.Id,
                l.SlipId,
                slip?.SlipNo ?? "RENT-SLIP",
                l.CopyId,
                copy?.CopyBarcode ?? "BC-0000",
                copy?.TitleName ?? "Tác phẩm",
                customer?.FullName,
                customer?.Phone,
                customer?.MembershipTier?.Name.ToString() ?? "Thường",
                l.BookPriceSnapshot,
                l.DamageNote ?? "Hư hỏng ngoài quy định",
                penaltyPct,
                l.ChargedDamagePenalty,
                Math.Max(0, l.BookPriceSnapshot - l.ChargedDamagePenalty),
                approvalStatus,
                request?.ActorId ?? Guid.Empty,
                creator?.FullName ?? "Không xác định",
                request?.OccurredAt ?? slip?.CreatedAt ?? l.DueAt,
                l.DamageApprovedBy,
                approver?.FullName,
                approvedAt,
                l.DamageApprovalReason
            );
        }).ToList();

        return new PagedResult<DamagePenaltyApprovalItemResponse>(items, totalCount, page, pageSize);
    }

    public async Task<DamagePenaltyApprovalDetailResponse> GetByIdAsync(
        Guid id,
        CancellationToken cancellationToken = default)
    {
        var line = await dbContext.RentalLines
            .AsNoTracking()
            .FirstOrDefaultAsync(l => l.Id == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu trả sách yêu cầu phạt: {id}");

        var slip = await dbContext.RentalSlips
            .AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == line.SlipId, cancellationToken);

        CustomerModel? customer = null;
        if (slip != null)
        {
            customer = await dbContext.Customers
                .AsNoTracking()
                .Include(c => c.MembershipTier)
                .FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken);
        }

        var copy = await dbContext.BookCopies
            .AsNoTracking()
            .Where(c => c.Id == line.CopyId)
            .Join(dbContext.Editions, c => c.EditionId, e => e.Id, (c, e) => new { Copy = c, e.TitleId })
            .Join(dbContext.Titles, x => x.TitleId, t => t.Id, (x, t) => new { x.Copy.CopyBarcode, TitleName = t.Name })
            .FirstOrDefaultAsync(cancellationToken);

        var request = (await GetLatestRequestsAsync([id], cancellationToken)).GetValueOrDefault(id);
        EmployeeModel? creator = null;
        if (request?.ActorId is Guid requestedBy)
        {
            creator = await dbContext.Employees.AsNoTracking().FirstOrDefaultAsync(e => e.Id == requestedBy, cancellationToken);
        }

        EmployeeModel? approver = null;
        if (line.DamageApprovedBy.HasValue)
        {
            approver = await dbContext.Employees.AsNoTracking().FirstOrDefaultAsync(e => e.Id == line.DamageApprovedBy.Value, cancellationToken);
        }

        var rawImages = await dbContext.RentalLineImages
            .AsNoTracking()
            .Where(img => img.RentalLineId == id)
            .Select(img => img.PublicImageId)
            .ToListAsync(cancellationToken);

        var images = rawImages
            .Select(img => ResolveImageUrl(img, UploadOwnerType.RENTAL_LINE_IMAGE))
            .Where(url => !string.IsNullOrWhiteSpace(url))
            .Select(url => url!)
            .ToList();

        var rawAudits = await auditLogService.SearchAsync(
            new AuditLogQuery(null, null, AuditEntityType, id, null, null, Limit: 20),
            cancellationToken);

        var actorIds = rawAudits.Where(a => a.ActorId.HasValue).Select(a => a.ActorId!.Value).Distinct().ToList();
        var auditActors = await dbContext.Employees
            .AsNoTracking()
            .Where(e => actorIds.Contains(e.Id))
            .ToDictionaryAsync(e => e.Id, e => e.FullName, cancellationToken);

        var audits = rawAudits.Select(a => new ApprovalAuditItem(
            a.Id,
            a.OccurredAt,
            a.ActorId,
            a.ActorId.HasValue && auditActors.TryGetValue(a.ActorId.Value, out var name) ? name : null,
            a.Action,
            a.BeforeData,
            a.AfterData,
            a.Reason
        )).ToList();

        var approvalStatus = line.DamageApprovedBy != null ? ApprovalStatus.APPROVED
            : (line.DamageApprovalReason != null ? ApprovalStatus.REJECTED : ApprovalStatus.PENDING_APPROVAL);

        var penaltyPct = line.BookPriceSnapshot > 0
            ? Math.Round((decimal)line.ChargedDamagePenalty / line.BookPriceSnapshot * 100, 1)
            : 0m;

        var approvedAt = line.DamageApprovedBy != null
            ? audits.FirstOrDefault(a => a.Action == "DAMAGE_PENALTY_APPROVED")?.OccurredAt
            : null;

        return new DamagePenaltyApprovalDetailResponse(
            line.Id,
            line.SlipId,
            slip?.SlipNo ?? "RENT-SLIP",
            line.CopyId,
            copy?.CopyBarcode ?? "BC-0000",
            copy?.TitleName ?? "Tác phẩm",
            customer?.FullName,
            customer?.Phone,
            customer?.MembershipTier?.Name.ToString() ?? "Thường",
            line.BookPriceSnapshot,
            line.DamageNote ?? "Hư hỏng ngoài quy định",
            penaltyPct,
            line.ChargedDamagePenalty,
            Math.Max(0, line.BookPriceSnapshot - line.ChargedDamagePenalty),
            approvalStatus,
            request?.ActorId ?? Guid.Empty,
            creator?.FullName ?? "Không xác định",
            request?.OccurredAt ?? slip?.CreatedAt ?? line.DueAt,
            line.DamageApprovedBy,
            approver?.FullName,
            approvedAt,
            line.DamageApprovalReason,
            images,
            audits
        );
    }

    public async Task<DamagePenaltyApprovalDetailResponse> UpdateStatusAsync(
        Guid id,
        UpdateApprovalStatusRequestDto dto,
        bool isAdmin,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        if (!isAdmin)
        {
            throw new ForbiddenException("Chỉ Quản trị viên (Admin) mới có quyền phê duyệt mức phạt hư hỏng.");
        }

        var actorId = auditContext.ActorId
            ?? throw new ForbiddenException("Không xác định được danh tính người phê duyệt.");

        var line = await dbContext.RentalLines
            .FirstOrDefaultAsync(l => l.Id == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy bản ghi thuê sách: {id}");

        if (!line.DamageNeedsApproval)
        {
            throw new ConflictException("Dòng thuê sách này không có yêu cầu phê duyệt phạt hư hỏng.");
        }

        if (line.DamageApprovedBy != null || line.DamageApprovalReason != null)
        {
            throw new ConflictException("Yêu cầu phê duyệt mức phạt hư hỏng này đã được xử lý trước đó.");
        }

        var request = (await GetLatestRequestsAsync([id], cancellationToken)).GetValueOrDefault(id);
        if (request?.ActorId is not Guid requestedBy)
        {
            throw new ConflictException("Không xác định được người gửi yêu cầu phạt. Vui lòng gửi lại yêu cầu trước khi phê duyệt.");
        }
        if (requestedBy == actorId)
        {
            throw new ForbiddenException("Người tạo yêu cầu không được tự phê duyệt mức phạt hư hỏng của chính mình.");
        }

        if (dto.Status != ApprovalStatus.APPROVED && dto.Status != ApprovalStatus.REJECTED)
        {
            throw new BadRequestException("Trạng thái xử lý phải là APPROVED hoặc REJECTED.");
        }

        if (dto.Status == ApprovalStatus.REJECTED && string.IsNullOrWhiteSpace(dto.Reason))
        {
            throw new BadRequestException("Bắt buộc phải nhập lý do khi từ chối mức phạt đề xuất.");
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;

        if (dto.Status == ApprovalStatus.APPROVED)
        {
            line.DamageApprovedBy = actorId;
            line.DamageApprovalReason = dto.Reason ?? "Đồng ý mức phạt đề xuất";
        }
        else
        {
            line.DamageApprovedBy = null;
            line.DamageApprovalReason = dto.Reason;
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(new CreateAuditLogEntry(
            dto.Status == ApprovalStatus.APPROVED ? "DAMAGE_PENALTY_APPROVED" : "DAMAGE_PENALTY_REJECTED",
            AuditEntityType,
            line.Id,
            null,
            new { line.ChargedDamagePenalty, line.DamageApprovedBy, line.DamageApprovalReason },
            dto.Reason ?? (dto.Status == ApprovalStatus.APPROVED ? "Phê duyệt mức phạt" : "Từ chối mức phạt"),
            auditContext
        ), cancellationToken);

        return await GetByIdAsync(id, cancellationToken);
    }

    public async Task<DamagePenaltyApprovalDetailResponse> CreateAsync(
        CreateDamagePenaltyApprovalRequestDto dto,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = auditContext.ActorId
            ?? throw new ForbiddenException("Không xác định được danh tính người tạo yêu cầu.");

        var line = await dbContext.RentalLines
            .FirstOrDefaultAsync(l => l.Id == dto.RentalLineId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy dòng thuê sách: {dto.RentalLineId}");

        if (dto.PenaltyAmount < 0)
        {
            throw new BadRequestException("Mức phạt hư hỏng không được âm.");
        }

        if (line.BookPriceSnapshot > 0 && dto.PenaltyAmount > line.BookPriceSnapshot)
        {
            throw new BadRequestException("Mức phạt hư hỏng không được vượt quá giá trị bản sách.");
        }

        if (line.DamageNeedsApproval && line.DamageApprovedBy != null)
        {
            throw new ConflictException("Mức phạt hư hỏng của dòng thuê này đã được phê duyệt, không thể ghi đè.");
        }

        line.DamageNeedsApproval = true;
        line.DamageNote = dto.DamageDescription;
        line.ChargedDamagePenalty = dto.PenaltyAmount;
        line.DamageApprovedBy = null;
        line.DamageApprovalReason = null;

        var now = timeProvider.GetUtcNow().UtcDateTime;

        if (dto.ImageUrls != null)
        {
            foreach (var imgUrl in dto.ImageUrls)
            {
                dbContext.RentalLineImages.Add(new RentalLineImageModel
                {
                    Id = Guid.NewGuid(),
                    RentalLineId = line.Id,
                    PublicImageId = imgUrl,
                    CreatedAt = now
                });
            }
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(new CreateAuditLogEntry(
            "DAMAGE_PENALTY_APPROVAL_CREATE",
            AuditEntityType,
            line.Id,
            null,
            new { line.DamageNote, line.ChargedDamagePenalty },
            dto.Reason,
            auditContext
        ), cancellationToken);

        return await GetByIdAsync(line.Id, cancellationToken);
    }

    // shortcut: legacy rows without creation audits show rental time; resubmit before approval.
    private async Task<Dictionary<Guid, AuditLogModel>> GetLatestRequestsAsync(
        List<Guid> lineIds, CancellationToken cancellationToken)
    {
        var requests = await dbContext.AuditLogs.AsNoTracking()
            .Where(a => a.EntityType == AuditEntityType &&
                        a.Action == "DAMAGE_PENALTY_APPROVAL_CREATE" && lineIds.Contains(a.EntityId))
            .OrderByDescending(a => a.OccurredAt)
            .ToListAsync(cancellationToken);

        return requests.GroupBy(a => a.EntityId).ToDictionary(g => g.Key, g => g.First());
    }

    private string? ResolveImageUrl(string? publicImageId, UploadOwnerType ownerType)
    {
        if (string.IsNullOrWhiteSpace(publicImageId)) return null;
        if (publicImageId.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
            publicImageId.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            return publicImageId;
        }
        return cloudinaryService is null
            ? publicImageId
            : cloudinaryService.BuildImageUrlOrNull(publicImageId, ownerType);
    }
}
