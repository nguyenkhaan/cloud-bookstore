using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.RentalDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace backend.src.Services;

public sealed class RentalService(
    AppDbContext dbContext,
    AuditLogService auditLogService,
    SystemSettingsService systemSettingsService,
    MembershipService membershipService,
    TimeProvider timeProvider)
{
    public const string AuditEntityType = "RentalSlip";

    public async Task<RentalDetailResponse> CreateDraftAsync(
        CreateRentalRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await ResolveActorIdAsync(auditContext, cancellationToken);
        var customer = await dbContext.Customers
            .AsNoTracking()
            .Include(c => c.MembershipTier)
            .FirstOrDefaultAsync(c => c.Id == request.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng với ID '{request.CustomerId}'.");

        ValidateCustomerProfile(customer);
        var tier = await RequireTierAsync(customer.TierId, cancellationToken);

        if (request.RentalDays.HasValue)
        {
            ValidateRentalDays(request.RentalDays.Value, tier);
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        await EnsureCustomerEligibleForRentalAsync(customer, tier, additionalBooks: 1, now, cancellationToken);

        var slipNo = await GenerateSlipNoAsync(now, cancellationToken);
        var slip = new RentalSlipModel
        {
            Id = Guid.NewGuid(),
            SlipNo = slipNo,
            CustomerId = customer.Id,
            TierId = tier.Id,
            RentDate = DateOnly.FromDateTime(now),
            Status = RentalSlipStatus.DRAFT,
            CreatedBy = actorId,
            CreatedAt = now
        };

        dbContext.RentalSlips.Add(slip);
        await SaveChangesHandlingConflictAsync(
            "Không thể tạo phiếu thuê nháp do xung đột mã phiếu. Vui lòng thử lại.",
            cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "RENTAL_SLIP_CREATE",
                AuditEntityType,
                slip.Id,
                null,
                new
                {
                    slip.SlipNo,
                    slip.CustomerId,
                    slip.TierId,
                    Status = slip.Status.ToString()
                },
                "Lập phiếu thuê nháp tại quầy",
                new AuditLogContext(actorId, auditContext.IpAddress)),
            cancellationToken);

        return await BuildDetailResponseAsync(slip.Id, request.RentalDays, cancellationToken);
    }

    public async Task<PagedResult<RentalListItemResponse>> GetRentalsAsync(
        RentalQuery query,
        CancellationToken cancellationToken = default)
    {
        var page = Math.Max(1, query.Page);
        var pageSize = Math.Clamp(query.PageSize, 1, 100);
        var now = timeProvider.GetUtcNow().UtcDateTime;

        var slipsQuery = dbContext.RentalSlips.AsNoTracking().AsQueryable();

        if (query.Status.HasValue)
        {
            slipsQuery = slipsQuery.Where(s => s.Status == query.Status.Value);
        }

        if (query.CustomerId.HasValue)
        {
            slipsQuery = slipsQuery.Where(s => s.CustomerId == query.CustomerId.Value);
        }

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var term = query.Search.Trim().ToLower();
            var normalizedBarcode = BookCopyValidator.NormalizeBarcode(query.Search);

            var matchingCustomerIds = await dbContext.Customers.AsNoTracking()
                .Where(c => c.FullName.ToLower().Contains(term) || c.Phone.ToLower().Contains(term))
                .Select(c => c.Id)
                .ToListAsync(cancellationToken);

            var matchingSlipIdsByCopy = normalizedBarcode == null
                ? new List<Guid>()
                : await (from line in dbContext.RentalLines.AsNoTracking()
                         join copy in dbContext.BookCopies.AsNoTracking() on line.CopyId equals copy.Id
                         where copy.CopyBarcode.ToUpper().Contains(normalizedBarcode)
                         select line.SlipId)
                    .Distinct()
                    .ToListAsync(cancellationToken);

            slipsQuery = slipsQuery.Where(s =>
                s.SlipNo.ToLower().Contains(term) ||
                matchingCustomerIds.Contains(s.CustomerId) ||
                matchingSlipIdsByCopy.Contains(s.Id));
        }

        if (query.OverdueOnly == true)
        {
            var overdueSlipIds = await dbContext.RentalLines.AsNoTracking()
                .Where(l => l.Status == RentalLineStatus.RENTING && l.DueAt < now)
                .Select(l => l.SlipId)
                .Distinct()
                .ToListAsync(cancellationToken);

            slipsQuery = slipsQuery.Where(s => s.Status == RentalSlipStatus.ACTIVE && overdueSlipIds.Contains(s.Id));
        }

        var totalCount = await slipsQuery.CountAsync(cancellationToken);
        var slips = await slipsQuery
            .OrderByDescending(s => s.CreatedAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        if (slips.Count == 0)
        {
            return new PagedResult<RentalListItemResponse>([], totalCount, page, pageSize);
        }

        var slipIds = slips.Select(s => s.Id).ToArray();
        var customerIds = slips.Select(s => s.CustomerId).Distinct().ToArray();
        var tierIds = slips.Select(s => s.TierId).Distinct().ToArray();

        var customers = await dbContext.Customers.AsNoTracking()
            .Where(c => customerIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, cancellationToken);

        var tiers = await dbContext.MembershipTiers.AsNoTracking()
            .Where(t => tierIds.Contains(t.Id))
            .ToDictionaryAsync(t => t.Id, cancellationToken);

        var linesBySlip = (await dbContext.RentalLines.AsNoTracking()
                .Where(l => slipIds.Contains(l.SlipId))
                .ToListAsync(cancellationToken))
            .GroupBy(l => l.SlipId)
            .ToDictionary(g => g.Key, g => g.ToList());

        var policy = await systemSettingsService.GetRentalPolicyAsync(cancellationToken);

        var items = slips.Select(slip =>
        {
            customers.TryGetValue(slip.CustomerId, out var customer);
            tiers.TryGetValue(slip.TierId, out var tier);
            var slipLines = linesBySlip.GetValueOrDefault(slip.Id) ?? [];
            var effectiveLines = slip.Status == RentalSlipStatus.CANCELLED
                ? slipLines
                : slipLines.Where(l => l.Status != RentalLineStatus.CANCELLED).ToList();

            var earliestDue = effectiveLines.Count > 0 ? effectiveLines.Min(l => l.DueAt) : (DateTime?)null;
            var latestDue = effectiveLines.Count > 0 ? effectiveLines.Max(l => l.DueAt) : (DateTime?)null;
            var isOverdue = slip.Status == RentalSlipStatus.ACTIVE &&
                            effectiveLines.Any(l => l.Status == RentalLineStatus.RENTING && l.DueAt < now);
            var maxExtUsed = effectiveLines.Count > 0 ? effectiveLines.Max(l => l.ExtensionCount) : (short)0;

            return new RentalListItemResponse(
                slip.Id,
                slip.SlipNo,
                slip.Status,
                slip.CustomerId,
                customer?.FullName ?? string.Empty,
                customer?.Phone ?? string.Empty,
                tier?.Name ?? MembershipTierName.REGULAR,
                slip.RentDate,
                slip.CreatedAt,
                slip.ActivatedAt,
                slip.ClosedAt,
                effectiveLines.Count,
                effectiveLines.Sum(l => l.DepositAmount),
                earliestDue,
                latestDue,
                isOverdue,
                maxExtUsed,
                policy.MaxExtensions);
        }).ToList();

        return new PagedResult<RentalListItemResponse>(items, totalCount, page, pageSize);
    }

    public Task<RentalDetailResponse> GetRentalByIdAsync(
        Guid id,
        short? previewDays = null,
        CancellationToken cancellationToken = default)
        => BuildDetailResponseAsync(id, previewDays, cancellationToken);

    public async Task<RentalDetailResponse> AddLineAsync(
        Guid slipId,
        AddRentalLineRequest request,
        CancellationToken cancellationToken = default)
    {
        var slip = await dbContext.RentalSlips
            .FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");

        if (slip.Status != RentalSlipStatus.DRAFT)
        {
            throw new ConflictException(
                $"Chỉ có thể thêm bản sách vào phiếu thuê ở trạng thái DRAFT (hiện tại: {slip.Status}).");
        }

        var tier = await RequireTierAsync(slip.TierId, cancellationToken);
        ValidateRentalDays(request.RentalDays, tier);

        var barcode = BookCopyValidator.NormalizeBarcode(request.CopyBarcode)
            ?? throw new BadRequestException("Vui lòng nhập hoặc quét CopyBarcode của bản sách.");

        var copy = await dbContext.BookCopies.AsNoTracking()
            .FirstOrDefaultAsync(c => c.CopyBarcode.ToUpper() == barcode, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy bản sách với CopyBarcode '{barcode}'.");

        ValidateCopyEligibleForRental(copy);

        var existingDraftLines = await dbContext.RentalLines.AsNoTracking()
            .Where(l => l.SlipId == slipId && l.Status == RentalLineStatus.PENDING_DEPOSIT)
            .ToListAsync(cancellationToken);

        if (existingDraftLines.Any(l => l.CopyId == copy.Id))
        {
            throw new ConflictException($"Bản sách '{copy.CopyBarcode}' đã có trong phiếu thuê này.");
        }

        var isLockedByRental = await dbContext.RentalLines.AsNoTracking()
            .AnyAsync(
                l => l.CopyId == copy.Id &&
                     (l.Status == RentalLineStatus.PENDING_DEPOSIT || l.Status == RentalLineStatus.RENTING),
                cancellationToken);
        if (isLockedByRental)
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' đang được khóa trong một phiếu thuê hiệu lực khác.");
        }

        var isLockedBySale = await dbContext.SaleInvoiceLines.AsNoTracking()
            .AnyAsync(
                l => l.CopyId == copy.Id && l.Status == SaleInvoiceLineStatus.ACTIVE,
                cancellationToken);
        if (isLockedBySale)
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' đang nằm trong một hóa đơn bán hiệu lực khác.");
        }

        var heldBookCount = await CountHeldBooksAsync(slip.CustomerId, cancellationToken);
        if (heldBookCount + existingDraftLines.Count + 1 > tier.MaxBooks)
        {
            throw new ConflictException(
                $"Khách hàng vượt hạn mức tối đa {tier.MaxBooks} bản sách của hạng {tier.Name} " +
                $"(đang giữ {heldBookCount}, phiếu nháp hiện có {existingDraftLines.Count}).");
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var sellingPrice = copy.SellingPrice!.Value;
        var dailyRate = copy.RentalRate!.Value;

        var line = new RentalLineModel
        {
            Id = Guid.NewGuid(),
            SlipId = slip.Id,
            CopyId = copy.Id,
            DailyRate = dailyRate,
            BookPriceSnapshot = sellingPrice,
            DepositAmount = sellingPrice,
            RentDiscountPct = tier.RentDiscountPct,
            InitialDays = request.RentalDays,
            TotalDays = request.RentalDays,
            DueAt = now.AddDays(request.RentalDays),
            ExtensionCount = 0,
            BaseRentFee = RentalPricingHelper.CalculateDiscountedFee(request.RentalDays, dailyRate, tier.RentDiscountPct),
            ExtensionFeeTotal = 0L,
            LockedLatePenalty = 0L,
            Status = RentalLineStatus.PENDING_DEPOSIT
        };

        dbContext.RentalLines.Add(line);
        await SaveChangesHandlingConflictAsync(
            $"Bản sách '{copy.CopyBarcode}' vừa được khóa bởi một giao dịch khác.",
            cancellationToken);

        return await BuildDetailResponseAsync(slip.Id, null, cancellationToken);
    }

    public async Task<RentalDetailResponse> RemoveLineAsync(
        Guid slipId,
        Guid lineId,
        CancellationToken cancellationToken = default)
    {
        var slip = await dbContext.RentalSlips
            .FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");

        if (slip.Status != RentalSlipStatus.DRAFT)
        {
            throw new ConflictException(
                $"Chỉ có thể bỏ bản sách khỏi phiếu thuê ở trạng thái DRAFT (hiện tại: {slip.Status}).");
        }

        var line = await dbContext.RentalLines
            .FirstOrDefaultAsync(l => l.Id == lineId && l.SlipId == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy dòng sách '{lineId}' trong phiếu thuê '{slip.SlipNo}'.");

        if (line.Status != RentalLineStatus.PENDING_DEPOSIT)
        {
            throw new ConflictException(
                $"Chỉ có thể bỏ dòng sách ở trạng thái PENDING_DEPOSIT (hiện tại: {line.Status}).");
        }

        dbContext.RentalLines.Remove(line);
        await dbContext.SaveChangesAsync(cancellationToken);

        return await BuildDetailResponseAsync(slip.Id, null, cancellationToken);
    }

    public async Task<RentalDetailResponse> CancelDraftAsync(
        Guid slipId,
        CancelRentalRequest? request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await ResolveActorIdAsync(auditContext, cancellationToken);
        var reason = string.IsNullOrWhiteSpace(request?.Reason)
            ? "Hủy phiếu thuê nháp tại quầy"
            : request.Reason.Trim();
        if (reason.Length > 500)
        {
            throw new BadRequestException("Lý do hủy phiếu không được vượt quá 500 ký tự.");
        }

        var slip = await dbContext.RentalSlips
            .FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");

        if (slip.Status is not (RentalSlipStatus.DRAFT or RentalSlipStatus.AWAITING_DEPOSIT))
        {
            throw new ConflictException(
                $"Không thể hủy phiếu thuê ở trạng thái {slip.Status}. Chỉ phiếu DRAFT hoặc AWAITING_DEPOSIT mới được hủy.");
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var previousStatus = slip.Status.ToString();

        await using var transaction = dbContext.Database.IsRelational()
            ? await dbContext.Database.BeginTransactionAsync(cancellationToken)
            : null;

        var lines = await dbContext.RentalLines
            .Where(l => l.SlipId == slip.Id && l.Status == RentalLineStatus.PENDING_DEPOSIT)
            .ToListAsync(cancellationToken);

        foreach (var line in lines)
        {
            line.Status = RentalLineStatus.CANCELLED;
        }

        slip.Status = RentalSlipStatus.CANCELLED;
        slip.ClosedAt = now;

        await dbContext.SaveChangesAsync(cancellationToken);

        if (transaction != null)
        {
            await transaction.CommitAsync(cancellationToken);
        }

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "RENTAL_SLIP_CANCEL",
                AuditEntityType,
                slip.Id,
                new { Status = previousStatus, ReleasedLines = lines.Count },
                new { Status = slip.Status.ToString(), slip.ClosedAt },
                reason,
                new AuditLogContext(actorId, auditContext.IpAddress)),
            cancellationToken);

        return await BuildDetailResponseAsync(slip.Id, null, cancellationToken);
    }

    public async Task<RentalDetailResponse> CompleteAsync(
        Guid slipId,
        CompleteRentalRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await ResolveActorIdAsync(auditContext, cancellationToken);

        if (!Enum.IsDefined(request.PaymentMethod))
        {
            throw new BadRequestException("Phương thức thanh toán cọc không hợp lệ.");
        }

        var idempotencyKey = request.IdempotencyKey?.Trim();
        if (string.IsNullOrWhiteSpace(idempotencyKey))
        {
            throw new BadRequestException("Thiếu IdempotencyKey cho giao dịch thu tiền cọc.");
        }

        if (idempotencyKey.Length > 80)
        {
            throw new BadRequestException("IdempotencyKey không được vượt quá 80 ký tự.");
        }

        var bankReference = string.IsNullOrWhiteSpace(request.BankReference)
            ? null
            : request.BankReference.Trim();
        if (bankReference is { Length: > 80 })
        {
            throw new BadRequestException("Mã tham chiếu chuyển khoản không được vượt quá 80 ký tự.");
        }

        var existingPayment = await dbContext.Payments.AsNoTracking()
            .FirstOrDefaultAsync(p => p.IdempotencyKey == idempotencyKey, cancellationToken);
        if (existingPayment != null)
        {
            if (existingPayment.RentalSlipId == slipId &&
                existingPayment.PaymentType == PaymentType.RENTAL_DEPOSIT &&
                existingPayment.Status == PaymentStatus.SUCCEEDED)
            {
                return await BuildDetailResponseAsync(slipId, null, cancellationToken);
            }

            throw new ConflictException("IdempotencyKey đã được sử dụng cho một giao dịch thanh toán khác.");
        }

        var slip = await dbContext.RentalSlips
            .FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");

        if (slip.Status is not (RentalSlipStatus.DRAFT or RentalSlipStatus.AWAITING_DEPOSIT))
        {
            throw new ConflictException(
                $"Phiếu thuê '{slip.SlipNo}' đang ở trạng thái {slip.Status}, không thể hoàn tất thu cọc.");
        }

        var lines = await dbContext.RentalLines
            .Where(l => l.SlipId == slip.Id && l.Status == RentalLineStatus.PENDING_DEPOSIT)
            .ToListAsync(cancellationToken);

        if (lines.Count == 0)
        {
            throw new BadRequestException("Phiếu thuê phải có ít nhất một bản sách trước khi thu cọc.");
        }

        var customer = await dbContext.Customers.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng của phiếu thuê '{slip.SlipNo}'.");

        ValidateCustomerProfile(customer);
        var tier = await RequireTierAsync(slip.TierId, cancellationToken);

        if (request.RentalDays.HasValue)
        {
            ValidateRentalDays(request.RentalDays.Value, tier);
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        await EnsureCustomerEligibleForRentalAsync(customer, tier, lines.Count, now, cancellationToken);

        var totalDeposit = lines.Sum(l => l.DepositAmount);
        if (totalDeposit > RentalPricingHelper.IdentityVerificationThresholdVnd)
        {
            var missingFields = new List<string>();
            if (string.IsNullOrWhiteSpace(customer.NationalId))
            {
                missingFields.Add("CCCD/CMND (NationalId)");
            }

            if (string.IsNullOrWhiteSpace(customer.Address))
            {
                missingFields.Add("địa chỉ hiện tại (Address)");
            }

            if (missingFields.Count > 0)
            {
                throw new BadRequestException(
                    $"Tổng giá trị sách vượt {RentalPricingHelper.IdentityVerificationThresholdVnd:N0} VNĐ, " +
                    $"yêu cầu cập nhật đầy đủ {string.Join(" và ", missingFields)} cho khách hàng trước khi giao sách.");
            }
        }

        if (request.PaymentMethod == PaymentMethod.CASH &&
            request.CashReceived.HasValue &&
            request.CashReceived.Value < totalDeposit)
        {
            throw new BadRequestException(
                $"Tiền khách đưa ({request.CashReceived.Value:N0} VNĐ) nhỏ hơn tổng tiền cọc ({totalDeposit:N0} VNĐ).");
        }

        var copyIds = lines.Select(l => l.CopyId).ToArray();
        var copies = await dbContext.BookCopies
            .Where(c => copyIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, cancellationToken);

        var activeSaleCopyIds = await dbContext.SaleInvoiceLines.AsNoTracking()
            .Where(l => copyIds.Contains(l.CopyId) && l.Status == SaleInvoiceLineStatus.ACTIVE)
            .Select(l => l.CopyId)
            .ToHashSetAsync(cancellationToken);

        foreach (var line in lines)
        {
            if (!copies.TryGetValue(line.CopyId, out var copy))
            {
                throw new NotFoundException($"Không tìm thấy bản sách '{line.CopyId}' trong kho.");
            }

            ValidateCopyEligibleForRental(copy);
            if (activeSaleCopyIds.Contains(copy.Id))
            {
                throw new ConflictException(
                    $"Bản sách '{copy.CopyBarcode}' đang nằm trong hóa đơn bán hiệu lực khác.");
            }
        }

        await using var transaction = dbContext.Database.IsRelational()
            ? await dbContext.Database.BeginTransactionAsync(cancellationToken)
            : null;

        Guid? openCashSessionId = null;
        if (request.PaymentMethod == PaymentMethod.CASH)
        {
            openCashSessionId = await dbContext.CashSessions.AsNoTracking()
                .Where(s => s.Status == CashSessionStatus.OPEN)
                .OrderByDescending(s => s.OpenedAt)
                .Select(s => (Guid?)s.Id)
                .FirstOrDefaultAsync(cancellationToken);
        }

        var paymentNo = await GeneratePaymentNoAsync("DEP", cancellationToken);
        var payment = new PaymentModel
        {
            Id = Guid.NewGuid(),
            PaymentNo = paymentNo,
            IdempotencyKey = idempotencyKey,
            Direction = PaymentDirection.IN,
            PaymentType = PaymentType.RENTAL_DEPOSIT,
            Method = request.PaymentMethod,
            Amount = totalDeposit,
            Status = PaymentStatus.SUCCEEDED,
            CashSessionId = openCashSessionId,
            RentalSlipId = slip.Id,
            CashReceived = request.PaymentMethod == PaymentMethod.CASH
                ? (request.CashReceived ?? totalDeposit)
                : null,
            BankReference = request.PaymentMethod == PaymentMethod.BANK_TRANSFER ? bankReference : null,
            CreatedBy = actorId,
            CreatedAt = now,
            PaidAt = now
        };

        dbContext.Payments.Add(payment);

        slip.Status = RentalSlipStatus.ACTIVE;
        slip.ActivatedAt = now;
        slip.RentDate = DateOnly.FromDateTime(now);

        foreach (var line in lines)
        {
            if (request.RentalDays.HasValue)
            {
                line.InitialDays = request.RentalDays.Value;
                line.TotalDays = request.RentalDays.Value;
                line.BaseRentFee = RentalPricingHelper.CalculateDiscountedFee(
                    request.RentalDays.Value,
                    line.DailyRate,
                    line.RentDiscountPct);
            }

            line.Status = RentalLineStatus.RENTING;
            line.DueAt = now.AddDays(line.InitialDays);
            copies[line.CopyId].Status = BookCopyStatus.RENTED;
        }

        await SaveChangesHandlingConflictAsync(
            "Xung đột dữ liệu khi hoàn tất thu cọc (IdempotencyKey hoặc trạng thái bản sách đã thay đổi).",
            cancellationToken);

        if (transaction != null)
        {
            await transaction.CommitAsync(cancellationToken);
        }

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "RENTAL_SLIP_COMPLETE",
                AuditEntityType,
                slip.Id,
                new { Status = nameof(RentalSlipStatus.DRAFT) },
                new
                {
                    slip.SlipNo,
                    Status = slip.Status.ToString(),
                    slip.ActivatedAt,
                    BookCount = lines.Count,
                    TotalDeposit = totalDeposit,
                    PaymentNo = payment.PaymentNo,
                    Method = payment.Method.ToString(),
                    payment.CashSessionId
                },
                $"Thu đủ 100% cọc ({totalDeposit:N0} VNĐ) và kích hoạt phiếu thuê {slip.SlipNo}",
                new AuditLogContext(actorId, auditContext.IpAddress)),
            cancellationToken);

        return await BuildDetailResponseAsync(slip.Id, null, cancellationToken);
    }

    public async Task<RentalDetailResponse> ExtendAsync(
        Guid slipId,
        ExtendRentalRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await ResolveActorIdAsync(auditContext, cancellationToken);
        var note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim();
        if (note is { Length: > 500 })
        {
            throw new BadRequestException("Ghi chú gia hạn không được vượt quá 500 ký tự.");
        }

        var slip = await dbContext.RentalSlips
            .FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");

        if (slip.Status != RentalSlipStatus.ACTIVE)
        {
            throw new ConflictException(
                $"Chỉ có thể gia hạn phiếu thuê đang ở trạng thái ACTIVE (hiện tại: {slip.Status}).");
        }

        var customer = await dbContext.Customers.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng của phiếu thuê '{slip.SlipNo}'.");

        if (customer.IsFlagged)
        {
            var suffix = string.IsNullOrWhiteSpace(customer.FlagReason) ? string.Empty : $" ({customer.FlagReason.Trim()})";
            throw new ConflictException($"Khách hàng đang bị chặn thuê sách{suffix}, không thể gia hạn.");
        }

        var unpaidAmount = await CalculateUnpaidObligationAsync(customer.Id, cancellationToken);
        if (unpaidAmount > 0)
        {
            throw new ConflictException(
                $"Khách hàng đang có nghĩa vụ chưa thanh toán ({unpaidAmount:N0} VNĐ), không thể gia hạn.");
        }

        var lines = await dbContext.RentalLines
            .Where(l => l.SlipId == slip.Id && l.Status == RentalLineStatus.RENTING)
            .OrderBy(l => l.Id)
            .ToListAsync(cancellationToken);

        if (lines.Count == 0)
        {
            throw new ConflictException($"Phiếu thuê '{slip.SlipNo}' không còn bản sách nào đang cho thuê để gia hạn.");
        }

        var policy = await systemSettingsService.GetRentalPolicyAsync(cancellationToken);
        if (request.DaysAdded <= 0 || request.DaysAdded > policy.ExtensionDaysPerTime)
        {
            throw new BadRequestException(
                $"Số ngày gia hạn mỗi lần phải từ 1 đến {policy.ExtensionDaysPerTime} ngày.");
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        if (lines.Any(l => l.DueAt < now))
        {
            throw new ConflictException("Phiếu đã quá hạn, không được gia hạn.");
        }

        if (lines.Any(l => l.ExtensionCount >= policy.MaxExtensions))
        {
            throw new ConflictException($"Phiếu đã đạt tối đa {policy.MaxExtensions} lần gia hạn.");
        }

        await using var transaction = dbContext.Database.IsRelational()
            ? await dbContext.Database.BeginTransactionAsync(cancellationToken)
            : null;

        var auditSnapshots = new List<object>();

        foreach (var line in lines)
        {
            var oldDueAt = line.DueAt;
            var newDueAt = oldDueAt.AddDays(request.DaysAdded);
            var extensionFee = RentalPricingHelper.CalculateDiscountedFee(
                request.DaysAdded,
                line.DailyRate,
                line.RentDiscountPct);
            var nextSeq = (short)(line.ExtensionCount + 1);

            dbContext.RentalExtensions.Add(new RentalExtensionModel
            {
                Id = Guid.NewGuid(),
                RentalLineId = line.Id,
                Seq = nextSeq,
                ExtendedAt = now,
                DaysAdded = request.DaysAdded,
                ExtensionFee = extensionFee,
                LatePenaltyLocked = 0L,
                OldDueAt = oldDueAt,
                NewDueAt = newDueAt,
                PerformedBy = actorId
            });

            line.ExtensionCount = nextSeq;
            line.TotalDays = (short)(line.TotalDays + request.DaysAdded);
            line.DueAt = newDueAt;
            line.ExtensionFeeTotal += extensionFee;

            auditSnapshots.Add(new
            {
                line.Id,
                line.CopyId,
                Seq = nextSeq,
                OldDueAt = oldDueAt,
                NewDueAt = newDueAt,
                DaysAdded = request.DaysAdded,
                ExtensionFee = extensionFee
            });
        }

        await SaveChangesHandlingConflictAsync(
            "Không thể gia hạn do xung đột lượt gia hạn đồng thời. Vui lòng tải lại phiếu và thử lại.",
            cancellationToken);

        if (transaction != null)
        {
            await transaction.CommitAsync(cancellationToken);
        }

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "RENTAL_SLIP_EXTEND",
                AuditEntityType,
                slip.Id,
                null,
                new
                {
                    slip.SlipNo,
                    request.DaysAdded,
                    Lines = auditSnapshots
                },
                note ?? $"Gia hạn phiếu thuê {slip.SlipNo} thêm {request.DaysAdded} ngày tại quầy",
                new AuditLogContext(actorId, auditContext.IpAddress)),
            cancellationToken);

        return await BuildDetailResponseAsync(slip.Id, null, cancellationToken);
    }

    public async Task<ReturnQuoteResponse> QuoteReturnAsync(
        Guid slipId,
        ReturnQuoteRequest request,
        CancellationToken cancellationToken = default)
    {
        var evaluatedAt = request.ReturnedAt?.ToUniversalTime() ?? timeProvider.GetUtcNow().UtcDateTime;
        var evaluation = await EvaluateReturnAsync(slipId, request.Items, evaluatedAt, cancellationToken);
        return evaluation.Quote;
    }

    public async Task<ReturnSettlementResponse> SettleReturnAsync(
        Guid slipId,
        SettleReturnRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await ResolveActorIdAsync(auditContext, cancellationToken);

        var idempotencyKey = request.IdempotencyKey?.Trim();
        if (string.IsNullOrWhiteSpace(idempotencyKey))
        {
            throw new BadRequestException("Thiếu IdempotencyKey cho giao dịch quyết toán trả sách.");
        }

        if (idempotencyKey.Length > 80)
        {
            throw new BadRequestException("IdempotencyKey không được vượt quá 80 ký tự.");
        }

        var bankReference = string.IsNullOrWhiteSpace(request.BankReference)
            ? null
            : request.BankReference.Trim();
        if (bankReference is { Length: > 80 })
        {
            throw new BadRequestException("Mã tham chiếu chuyển khoản không được vượt quá 80 ký tự.");
        }

        var existingPayment = await dbContext.Payments.AsNoTracking()
            .FirstOrDefaultAsync(p => p.IdempotencyKey == idempotencyKey, cancellationToken);
        if (existingPayment != null)
        {
            if (existingPayment.RentalSlipId == slipId &&
                existingPayment.PaymentType is PaymentType.DEPOSIT_REFUND or PaymentType.RETURN_CHARGE &&
                existingPayment.Status == PaymentStatus.SUCCEEDED &&
                existingPayment.ReturnId.HasValue)
            {
                return await BuildSettledReturnResponseAsync(
                    slipId,
                    existingPayment.ReturnId.Value,
                    existingPayment,
                    cancellationToken);
            }

            throw new ConflictException("IdempotencyKey đã được sử dụng cho một giao dịch thanh toán khác.");
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var evaluation = await EvaluateReturnAsync(slipId, request.Items, now, cancellationToken);
        var quote = evaluation.Quote;

        if (!quote.CanSettle)
        {
            throw new ConflictException(string.Join(" ", quote.BlockingReasons));
        }

        var requiresPaymentRecord = quote.RefundAmount > 0 || quote.AdditionalAmountDue > 0;
        if (requiresPaymentRecord)
        {
            if (request.SettlementMethod is null || !Enum.IsDefined(request.SettlementMethod.Value))
            {
                throw new BadRequestException("Vui lòng chọn phương thức thanh toán/hoàn cọc hợp lệ (CASH hoặc BANK_TRANSFER).");
            }

            if (quote.AdditionalAmountDue > 0 &&
                request.SettlementMethod == PaymentMethod.CASH &&
                request.CashReceived.HasValue &&
                request.CashReceived.Value < quote.AdditionalAmountDue)
            {
                throw new BadRequestException(
                    $"Tiền khách đưa ({request.CashReceived.Value:N0} VNĐ) nhỏ hơn số tiền cần thu bổ sung ({quote.AdditionalAmountDue:N0} VNĐ).");
            }
        }

        var existingReturn = await dbContext.Returns.AsNoTracking()
            .FirstOrDefaultAsync(r => r.SlipId == slipId, cancellationToken);
        if (existingReturn != null)
        {
            throw new ConflictException($"Phiếu thuê '{quote.SlipNo}' đã có lượt trả '{existingReturn.ReturnNo}'.");
        }

        await using var transaction = dbContext.Database.IsRelational()
            ? await dbContext.Database.BeginTransactionAsync(cancellationToken)
            : null;

        var slip = await dbContext.RentalSlips
            .FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");

        if (slip.Status != RentalSlipStatus.ACTIVE)
        {
            throw new ConflictException($"Phiếu thuê '{slip.SlipNo}' đang ở trạng thái {slip.Status}, không thể quyết toán trả sách.");
        }

        var customer = await dbContext.Customers
            .FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng của phiếu thuê '{slip.SlipNo}'.");

        var previousTier = await RequireTierAsync(customer.TierId, cancellationToken);

        var lines = await dbContext.RentalLines
            .Where(l => l.SlipId == slip.Id && l.Status == RentalLineStatus.RENTING)
            .ToDictionaryAsync(l => l.Id, cancellationToken);

        var copyIds = lines.Values.Select(l => l.CopyId).ToArray();
        var copies = await dbContext.BookCopies
            .Where(c => copyIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, cancellationToken);

        var returnNo = await GenerateReturnNoAsync(now, cancellationToken);
        var bookReturn = new ReturnModel
        {
            Id = Guid.NewGuid(),
            ReturnNo = returnNo,
            SlipId = slip.Id,
            Status = ReturnStatus.SETTLED,
            ReturnedAt = now,
            SettledAt = now,
            CreatedBy = actorId
        };
        dbContext.Returns.Add(bookReturn);

        foreach (var lineQuote in quote.Lines)
        {
            if (!lines.TryGetValue(lineQuote.RentalLineId, out var line))
            {
                throw new ConflictException($"Dòng thuê '{lineQuote.CopyBarcode}' không còn ở trạng thái RENTING.");
            }

            line.ReturnId = bookReturn.Id;
            line.CopyCondition = lineQuote.Condition;
            line.DamageLevelId = null;
            line.DamageNote = lineQuote.DamageNote;
            line.LateDays = lineQuote.LateDays;
            line.ChargedRentFee = lineQuote.ChargedRentFee;
            line.ChargedExtensionFee = lineQuote.ChargedExtensionFee;
            line.ChargedLatePenalty = lineQuote.ChargedLatePenalty;
            line.ChargedDamagePenalty = lineQuote.ChargedDamagePenalty;
            line.LostRetainedAmount = lineQuote.LostRetainedAmount;
            line.RefundAmount = Math.Max(0L, lineQuote.LineNetSettlement);
            line.AdditionalAmountDue = Math.Max(0L, -lineQuote.LineNetSettlement);
            line.AdditionalAmountPaid = line.AdditionalAmountDue;
            line.Status = lineQuote.Condition == CopyCondition.LOST
                ? RentalLineStatus.LOST
                : RentalLineStatus.RETURNED;

            if (copies.TryGetValue(line.CopyId, out var copy))
            {
                copy.Status = lineQuote.CopyStatusAfter;
            }
        }

        PaymentModel? payment = null;
        if (requiresPaymentRecord)
        {
            var method = request.SettlementMethod!.Value;
            Guid? openCashSessionId = null;
            if (method == PaymentMethod.CASH)
            {
                openCashSessionId = await dbContext.CashSessions.AsNoTracking()
                    .Where(s => s.Status == CashSessionStatus.OPEN)
                    .OrderByDescending(s => s.OpenedAt)
                    .Select(s => (Guid?)s.Id)
                    .FirstOrDefaultAsync(cancellationToken);
            }

            var isRefund = quote.RefundAmount > 0;
            var amount = isRefund ? quote.RefundAmount : quote.AdditionalAmountDue;
            var paymentNo = await GeneratePaymentNoAsync(isRefund ? "REF" : "CHG", cancellationToken);

            payment = new PaymentModel
            {
                Id = Guid.NewGuid(),
                PaymentNo = paymentNo,
                IdempotencyKey = idempotencyKey,
                Direction = isRefund ? PaymentDirection.OUT : PaymentDirection.IN,
                PaymentType = isRefund ? PaymentType.DEPOSIT_REFUND : PaymentType.RETURN_CHARGE,
                Method = method,
                Amount = amount,
                Status = PaymentStatus.SUCCEEDED,
                CashSessionId = openCashSessionId,
                RentalSlipId = slip.Id,
                ReturnId = bookReturn.Id,
                CashReceived = !isRefund && method == PaymentMethod.CASH
                    ? (request.CashReceived ?? amount)
                    : null,
                BankReference = method == PaymentMethod.BANK_TRANSFER ? bankReference : null,
                CreatedBy = actorId,
                CreatedAt = now,
                PaidAt = now
            };
            dbContext.Payments.Add(payment);
        }

        slip.Status = RentalSlipStatus.RETURNED;
        slip.ClosedAt = now;

        customer.EligibleSpend += quote.EligibleSpendGain;
        var resolvedTier = await membershipService.ResolveTierAsync(customer.EligibleSpend, cancellationToken);
        var tierChanged = customer.TierId != resolvedTier.Id;
        if (tierChanged)
        {
            customer.TierId = resolvedTier.Id;
        }

        await SaveChangesHandlingConflictAsync(
            "Xung đột dữ liệu khi quyết toán trả sách (phiếu đã được trả hoặc trùng IdempotencyKey).",
            cancellationToken);

        if (transaction != null)
        {
            await transaction.CommitAsync(cancellationToken);
        }

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "RENTAL_SLIP_RETURN_SETTLED",
                AuditEntityType,
                slip.Id,
                new { Status = nameof(RentalSlipStatus.ACTIVE), PreviousTier = previousTier.Name.ToString() },
                new
                {
                    slip.SlipNo,
                    bookReturn.ReturnNo,
                    Status = slip.Status.ToString(),
                    quote.TotalDeposit,
                    quote.TotalObligation,
                    quote.RefundAmount,
                    quote.AdditionalAmountDue,
                    quote.EligibleSpendGain,
                    NewEligibleSpend = customer.EligibleSpend,
                    NewTier = resolvedTier.Name.ToString(),
                    PaymentNo = payment?.PaymentNo,
                    PaymentType = payment?.PaymentType.ToString()
                },
                $"Quyết toán và đóng phiếu thuê {slip.SlipNo} ({bookReturn.ReturnNo})",
                new AuditLogContext(actorId, auditContext.IpAddress)),
            cancellationToken);

        return new ReturnSettlementResponse(
            bookReturn.Id,
            bookReturn.ReturnNo,
            slip.Id,
            slip.SlipNo,
            bookReturn.Status,
            bookReturn.ReturnedAt,
            bookReturn.SettledAt!.Value,
            quote,
            payment is null ? null : MapPayment(payment),
            customer.EligibleSpend,
            previousTier.Name,
            resolvedTier.Name,
            tierChanged);
    }

    private async Task<ReturnEvaluationResult> EvaluateReturnAsync(
        Guid slipId,
        IReadOnlyList<ReturnLineEvaluationRequest>? items,
        DateTime evaluatedAtUtc,
        CancellationToken cancellationToken)
    {
        if (items is null || items.Count == 0)
        {
            throw new BadRequestException("Danh sách bản sách kiểm định khi trả không được để trống.");
        }

        var slip = await dbContext.RentalSlips.AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");

        if (slip.Status != RentalSlipStatus.ACTIVE)
        {
            throw new ConflictException(
                $"Chỉ có thể kiểm định/trả sách cho phiếu thuê ở trạng thái ACTIVE (hiện tại: {slip.Status}).");
        }

        var customer = await dbContext.Customers.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng của phiếu thuê '{slip.SlipNo}'.");

        var tier = await RequireTierAsync(slip.TierId, cancellationToken);
        var rentingLines = await dbContext.RentalLines.AsNoTracking()
            .Where(l => l.SlipId == slip.Id && l.Status == RentalLineStatus.RENTING)
            .OrderBy(l => l.Id)
            .ToListAsync(cancellationToken);

        if (rentingLines.Count == 0)
        {
            throw new ConflictException($"Phiếu thuê '{slip.SlipNo}' không có bản sách nào đang cho thuê.");
        }

        var copyIds = rentingLines.Select(l => l.CopyId).Distinct().ToArray();
        var copyMeta = await (from copy in dbContext.BookCopies.AsNoTracking()
                              join edition in dbContext.Editions.AsNoTracking() on copy.EditionId equals edition.Id
                              join title in dbContext.Titles.AsNoTracking() on edition.TitleId equals title.Id
                              where copyIds.Contains(copy.Id)
                              select new CopyDisplayRow(
                                  copy.Id,
                                  copy.CopyBarcode,
                                  title.Name,
                                  title.VolumeLabel,
                                  copy.ConditionGrade))
            .ToDictionaryAsync(x => x.Id, cancellationToken);

        var lineByBarcode = rentingLines.ToDictionary(
            l => copyMeta[l.CopyId].CopyBarcode.ToUpperInvariant(),
            l => l,
            StringComparer.OrdinalIgnoreCase);

        var itemsByBarcode = new Dictionary<string, ReturnLineEvaluationRequest>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in items)
        {
            var normalized = BookCopyValidator.NormalizeBarcode(item.CopyBarcode)
                ?? throw new BadRequestException("Mỗi dòng kiểm định phải có CopyBarcode hợp lệ.");

            if (!itemsByBarcode.TryAdd(normalized, item))
            {
                throw new BadRequestException($"CopyBarcode '{normalized}' bị quét trùng trong danh sách trả.");
            }

            if (!lineByBarcode.ContainsKey(normalized))
            {
                throw new BadRequestException($"CopyBarcode '{normalized}' không thuộc phiếu thuê '{slip.SlipNo}'.");
            }

            if (!Enum.IsDefined(item.Condition))
            {
                throw new BadRequestException($"Tình trạng trả của bản sách '{normalized}' không hợp lệ.");
            }

            if (item.DamageNote is { Length: > 500 })
            {
                throw new BadRequestException($"Ghi chú hư hỏng cho bản '{normalized}' không được vượt quá 500 ký tự.");
            }
        }

        var missingBarcodes = lineByBarcode.Keys
            .Where(code => !itemsByBarcode.ContainsKey(code))
            .OrderBy(code => code)
            .ToList();
        if (missingBarcodes.Count > 0)
        {
            throw new BadRequestException(
                $"Chưa quét đủ toàn bộ bản sách của phiếu (MVP không hỗ trợ trả từng phần). " +
                $"Còn thiếu: {string.Join(", ", missingBarcodes)}.");
        }

        var policy = await systemSettingsService.GetRentalPolicyAsync(cancellationToken);
        var standardDamagePolicies = policy.DamagePenalties
            .Where(p => p.PenaltyPct > 0m &&
                        p.PenaltyPct < 100m &&
                        !p.ConditionName.Contains("mất sách", StringComparison.OrdinalIgnoreCase))
            .ToList();

        var activatedAt = slip.ActivatedAt ?? slip.CreatedAt;
        var lineQuotes = new List<ReturnLineQuoteItemResponse>(rentingLines.Count);
        var blockingReasons = new List<string>();

        foreach (var line in rentingLines)
        {
            var meta = copyMeta[line.CopyId];
            var item = itemsByBarcode[meta.CopyBarcode.ToUpperInvariant()];

            if (item.Condition == CopyCondition.LOST)
            {
                var lostRetained = line.DepositAmount;
                lineQuotes.Add(new ReturnLineQuoteItemResponse(
                    line.Id,
                    line.CopyId,
                    meta.CopyBarcode,
                    meta.TitleName,
                    meta.VolumeLabel,
                    line.DepositAmount,
                    line.BookPriceSnapshot,
                    line.DailyRate,
                    line.RentDiscountPct,
                    line.InitialDays,
                    line.TotalDays,
                    ActualDaysHeld: 0,
                    CopyCondition.LOST,
                    BookCopyStatus.LOST,
                    LateDays: 0,
                    ChargedRentFee: 0L,
                    ChargedExtensionFee: 0L,
                    ChargedLatePenalty: 0L,
                    ChargedDamagePenalty: 0L,
                    LostRetainedAmount: lostRetained,
                    LineTotalObligation: lostRetained,
                    LineNetSettlement: line.DepositAmount - lostRetained,
                    DamageConditionName: null,
                    DamageNote: string.IsNullOrWhiteSpace(item.DamageNote) ? "Mất sách" : item.DamageNote.Trim(),
                    IsCustomDamage: false,
                    RequiresApproval: false,
                    DamageApprovalStatus: null,
                    DamageApprovalReason: null));
                continue;
            }

            var actualDays = RentalPricingHelper.CalculateHeldDays(activatedAt, evaluatedAtUtc);
            var inTermDays = Math.Min(actualDays, line.TotalDays);
            var baseDays = Math.Min(inTermDays, line.InitialDays);
            var extDays = Math.Max(0, inTermDays - line.InitialDays);

            var chargedRentFee = RentalPricingHelper.CalculateDiscountedFee(baseDays, line.DailyRate, line.RentDiscountPct);
            var chargedExtFee = RentalPricingHelper.CalculateDiscountedFee(extDays, line.DailyRate, line.RentDiscountPct);
            var lateDays = RentalPricingHelper.CalculateLateDays(line.DueAt, evaluatedAtUtc, policy.GracePeriodHours);
            var chargedLatePenalty = RentalPricingHelper.CalculateLatePenalty(
                lateDays,
                line.DailyRate,
                line.BookPriceSnapshot,
                policy.LatePenaltyRatePct);

            long chargedDamagePenalty = 0L;
            string? resolvedDamageName = null;
            string? resolvedDamageNote = string.IsNullOrWhiteSpace(item.DamageNote) ? null : item.DamageNote.Trim();
            var isCustomDamage = false;
            var requiresApproval = false;
            ApprovalStatus? approvalStatus = null;
            string? approvalReason = null;

            if (item.Condition == CopyCondition.DAMAGED)
            {
                var useCustomFlow = item.IsCustomDamage ||
                                    (string.IsNullOrWhiteSpace(item.DamageConditionName) && line.DamageNeedsApproval);

                if (useCustomFlow)
                {
                    isCustomDamage = true;
                    approvalReason = line.DamageApprovalReason;
                    approvalStatus = !line.DamageNeedsApproval
                        ? null
                        : line.DamageApprovedBy.HasValue
                            ? ApprovalStatus.APPROVED
                            : !string.IsNullOrWhiteSpace(line.DamageApprovalReason)
                                ? ApprovalStatus.REJECTED
                                : ApprovalStatus.PENDING_APPROVAL;

                    if (approvalStatus == ApprovalStatus.APPROVED)
                    {
                        chargedDamagePenalty = line.ChargedDamagePenalty;
                        resolvedDamageNote ??= line.DamageNote;
                        requiresApproval = false;
                    }
                    else
                    {
                        requiresApproval = true;
                        if (item.CustomDamagePenaltyAmount is < 0)
                        {
                            throw new BadRequestException($"Mức phạt hư hỏng đề xuất cho bản '{meta.CopyBarcode}' không được âm.");
                        }

                        if (item.CustomDamagePenaltyAmount.HasValue && item.CustomDamagePenaltyAmount.Value > line.BookPriceSnapshot)
                        {
                            throw new BadRequestException(
                                $"Mức phạt hư hỏng đề xuất cho bản '{meta.CopyBarcode}' không được vượt giá bán thực tế ({line.BookPriceSnapshot:N0} VNĐ).");
                        }

                        chargedDamagePenalty = line.DamageNeedsApproval
                            ? line.ChargedDamagePenalty
                            : (item.CustomDamagePenaltyAmount ?? 0L);
                        resolvedDamageNote ??= line.DamageNote;

                        blockingReasons.Add(approvalStatus switch
                        {
                            ApprovalStatus.PENDING_APPROVAL =>
                                $"Bản sách '{meta.CopyBarcode}' có hư hỏng ngoại lệ đang chờ Admin phê duyệt.",
                            ApprovalStatus.REJECTED =>
                                $"Mức phạt hư hỏng ngoại lệ của bản '{meta.CopyBarcode}' đã bị Admin từ chối ({approvalReason}). Cần cập nhật lại trước khi quyết toán.",
                            _ =>
                                $"Bản sách '{meta.CopyBarcode}' được đánh dấu hư hỏng ngoại lệ nhưng chưa gửi/được Admin phê duyệt."
                        });
                    }
                }
                else
                {
                    var requestedName = item.DamageConditionName?.Trim();
                    var matched = string.IsNullOrWhiteSpace(requestedName)
                        ? null
                        : standardDamagePolicies.FirstOrDefault(p =>
                            string.Equals(p.ConditionName.Trim(), requestedName, StringComparison.OrdinalIgnoreCase));

                    if (matched is null)
                    {
                        var allowedNames = string.Join(", ", standardDamagePolicies.Select(p => $"'{p.ConditionName}'"));
                        throw new BadRequestException(
                            $"Mức hư hỏng chuẩn của bản '{meta.CopyBarcode}' không hợp lệ. " +
                            $"Chọn một trong: {allowedNames}, hoặc bật hư hỏng ngoại lệ để gửi Admin duyệt.");
                    }

                    resolvedDamageName = matched.ConditionName;
                    chargedDamagePenalty = RentalPricingHelper.RoundVnd(line.BookPriceSnapshot * matched.PenaltyPct / 100m);
                    resolvedDamageNote = string.IsNullOrWhiteSpace(resolvedDamageNote)
                        ? matched.ConditionName
                        : $"{matched.ConditionName} — {resolvedDamageNote}";
                }
            }

            var lineObligation = chargedRentFee + chargedExtFee + chargedLatePenalty + chargedDamagePenalty;
            var copyStatusAfter = item.Condition == CopyCondition.NORMAL
                ? BookCopyStatus.AVAILABLE
                : BookCopyStatus.DAMAGED;

            lineQuotes.Add(new ReturnLineQuoteItemResponse(
                line.Id,
                line.CopyId,
                meta.CopyBarcode,
                meta.TitleName,
                meta.VolumeLabel,
                line.DepositAmount,
                line.BookPriceSnapshot,
                line.DailyRate,
                line.RentDiscountPct,
                line.InitialDays,
                line.TotalDays,
                actualDays,
                item.Condition,
                copyStatusAfter,
                lateDays,
                chargedRentFee,
                chargedExtFee,
                chargedLatePenalty,
                chargedDamagePenalty,
                LostRetainedAmount: 0L,
                LineTotalObligation: lineObligation,
                LineNetSettlement: line.DepositAmount - lineObligation,
                DamageConditionName: resolvedDamageName,
                DamageNote: resolvedDamageNote,
                IsCustomDamage: isCustomDamage,
                RequiresApproval: requiresApproval,
                DamageApprovalStatus: approvalStatus,
                DamageApprovalReason: approvalReason));
        }

        var totalDeposit = lineQuotes.Sum(l => l.DepositAmount);
        var totalRentFee = lineQuotes.Sum(l => l.ChargedRentFee);
        var totalExtensionFee = lineQuotes.Sum(l => l.ChargedExtensionFee);
        var totalLatePenalty = lineQuotes.Sum(l => l.ChargedLatePenalty);
        var totalDamagePenalty = lineQuotes.Sum(l => l.ChargedDamagePenalty);
        var totalLostRetained = lineQuotes.Sum(l => l.LostRetainedAmount);
        var totalObligation = lineQuotes.Sum(l => l.LineTotalObligation);
        var netSettlement = totalDeposit - totalObligation;

        var quote = new ReturnQuoteResponse(
            slip.Id,
            slip.SlipNo,
            customer.Id,
            customer.FullName,
            tier.Name,
            activatedAt,
            evaluatedAtUtc,
            totalDeposit,
            totalRentFee,
            totalExtensionFee,
            totalLatePenalty,
            totalDamagePenalty,
            totalLostRetained,
            totalObligation,
            netSettlement,
            RefundAmount: Math.Max(0L, netSettlement),
            AdditionalAmountDue: Math.Max(0L, -netSettlement),
            EligibleSpendGain: totalRentFee + totalExtensionFee,
            CanSettle: blockingReasons.Count == 0,
            BlockingReasons: blockingReasons,
            Lines: lineQuotes);

        return new ReturnEvaluationResult(quote);
    }

    private async Task<ReturnSettlementResponse> BuildSettledReturnResponseAsync(
        Guid slipId,
        Guid returnId,
        PaymentModel payment,
        CancellationToken cancellationToken)
    {
        var slip = await dbContext.RentalSlips.AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");
        var bookReturn = await dbContext.Returns.AsNoTracking()
            .FirstOrDefaultAsync(r => r.Id == returnId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy chứng từ trả sách với ID '{returnId}'.");
        var customer = await dbContext.Customers.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng của phiếu thuê '{slip.SlipNo}'.");
        var previousTier = await RequireTierAsync(slip.TierId, cancellationToken);
        var currentTier = await RequireTierAsync(customer.TierId, cancellationToken);

        var lines = await dbContext.RentalLines.AsNoTracking()
            .Where(l => l.ReturnId == bookReturn.Id)
            .OrderBy(l => l.Id)
            .ToListAsync(cancellationToken);

        var copyIds = lines.Select(l => l.CopyId).Distinct().ToArray();
        var copyMeta = await (from copy in dbContext.BookCopies.AsNoTracking()
                              join edition in dbContext.Editions.AsNoTracking() on copy.EditionId equals edition.Id
                              join title in dbContext.Titles.AsNoTracking() on edition.TitleId equals title.Id
                              where copyIds.Contains(copy.Id)
                              select new CopyDisplayRow(
                                  copy.Id,
                                  copy.CopyBarcode,
                                  title.Name,
                                  title.VolumeLabel,
                                  copy.ConditionGrade))
            .ToDictionaryAsync(x => x.Id, cancellationToken);

        var activatedAt = slip.ActivatedAt ?? slip.CreatedAt;
        var evaluatedAt = bookReturn.SettledAt ?? bookReturn.ReturnedAt;

        var lineQuotes = lines.Select(line =>
        {
            var meta = copyMeta[line.CopyId];
            var condition = line.CopyCondition ?? (line.Status == RentalLineStatus.LOST ? CopyCondition.LOST : CopyCondition.NORMAL);
            var obligation = line.ChargedRentFee + line.ChargedExtensionFee + line.ChargedLatePenalty +
                             line.ChargedDamagePenalty + line.LostRetainedAmount;
            var statusAfter = condition switch
            {
                CopyCondition.LOST => BookCopyStatus.LOST,
                CopyCondition.DAMAGED => BookCopyStatus.DAMAGED,
                _ => BookCopyStatus.AVAILABLE
            };
            var actualDays = condition == CopyCondition.LOST
                ? (short)0
                : RentalPricingHelper.CalculateHeldDays(activatedAt, evaluatedAt);

            return new ReturnLineQuoteItemResponse(
                line.Id,
                line.CopyId,
                meta.CopyBarcode,
                meta.TitleName,
                meta.VolumeLabel,
                line.DepositAmount,
                line.BookPriceSnapshot,
                line.DailyRate,
                line.RentDiscountPct,
                line.InitialDays,
                line.TotalDays,
                actualDays,
                condition,
                statusAfter,
                line.LateDays,
                line.ChargedRentFee,
                line.ChargedExtensionFee,
                line.ChargedLatePenalty,
                line.ChargedDamagePenalty,
                line.LostRetainedAmount,
                obligation,
                line.DepositAmount - obligation,
                DamageConditionName: null,
                DamageNote: line.DamageNote,
                IsCustomDamage: line.DamageNeedsApproval,
                RequiresApproval: false,
                DamageApprovalStatus: line.DamageNeedsApproval && line.DamageApprovedBy.HasValue ? ApprovalStatus.APPROVED : null,
                DamageApprovalReason: line.DamageApprovalReason);
        }).ToList();

        var totalDeposit = lineQuotes.Sum(l => l.DepositAmount);
        var totalRent = lineQuotes.Sum(l => l.ChargedRentFee);
        var totalExt = lineQuotes.Sum(l => l.ChargedExtensionFee);
        var totalLate = lineQuotes.Sum(l => l.ChargedLatePenalty);
        var totalDamage = lineQuotes.Sum(l => l.ChargedDamagePenalty);
        var totalLost = lineQuotes.Sum(l => l.LostRetainedAmount);
        var totalObligation = lineQuotes.Sum(l => l.LineTotalObligation);
        var netSettlement = totalDeposit - totalObligation;

        var quote = new ReturnQuoteResponse(
            slip.Id,
            slip.SlipNo,
            customer.Id,
            customer.FullName,
            previousTier.Name,
            activatedAt,
            evaluatedAt,
            totalDeposit,
            totalRent,
            totalExt,
            totalLate,
            totalDamage,
            totalLost,
            totalObligation,
            netSettlement,
            Math.Max(0L, netSettlement),
            Math.Max(0L, -netSettlement),
            totalRent + totalExt,
            CanSettle: true,
            BlockingReasons: [],
            Lines: lineQuotes);

        return new ReturnSettlementResponse(
            bookReturn.Id,
            bookReturn.ReturnNo,
            slip.Id,
            slip.SlipNo,
            bookReturn.Status,
            bookReturn.ReturnedAt,
            bookReturn.SettledAt ?? bookReturn.ReturnedAt,
            quote,
            MapPayment(payment),
            customer.EligibleSpend,
            previousTier.Name,
            currentTier.Name,
            previousTier.Id != currentTier.Id);
    }

    private static RentalPaymentItemResponse MapPayment(PaymentModel p) => new(
        p.Id,
        p.PaymentNo,
        p.IdempotencyKey,
        p.Direction,
        p.PaymentType,
        p.Method,
        p.Amount,
        p.Status,
        p.CashSessionId,
        p.CashReceived,
        p.BankReference,
        p.CreatedAt,
        p.PaidAt);

    private async Task<string> GenerateReturnNoAsync(DateTime nowUtc, CancellationToken cancellationToken)
    {
        var prefix = $"RET-{nowUtc:yyyyMMdd}-";
        var existingCount = await dbContext.Returns.AsNoTracking()
            .CountAsync(r => r.ReturnNo.StartsWith(prefix), cancellationToken);

        for (var offset = 1; offset <= 100; offset++)
        {
            var candidate = $"{prefix}{existingCount + offset:D4}";
            var exists = await dbContext.Returns.AsNoTracking()
                .AnyAsync(r => r.ReturnNo == candidate, cancellationToken);
            if (!exists)
            {
                return candidate;
            }
        }

        return $"RET-{Guid.NewGuid():N}"[..20].ToUpperInvariant();
    }

    private Task<long> CalculateUnpaidObligationAsync(Guid customerId, CancellationToken cancellationToken)
        => (from line in dbContext.RentalLines.AsNoTracking()
            join slip in dbContext.RentalSlips.AsNoTracking() on line.SlipId equals slip.Id
            join ret in dbContext.Returns.AsNoTracking() on line.ReturnId equals ret.Id into returnGroup
            from ret in returnGroup.DefaultIfEmpty()
            where slip.CustomerId == customerId &&
                  line.AdditionalAmountDue > line.AdditionalAmountPaid &&
                  (ret == null || ret.Status != ReturnStatus.CANCELLED)
            select line.AdditionalAmountDue - line.AdditionalAmountPaid)
            .SumAsync(cancellationToken);

    private sealed record ReturnEvaluationResult(ReturnQuoteResponse Quote);

    private async Task<RentalDetailResponse> BuildDetailResponseAsync(
        Guid slipId,
        short? previewDays,
        CancellationToken cancellationToken)
    {
        if (previewDays.HasValue && previewDays.Value <= 0)
        {
            throw new BadRequestException("Số ngày xem trước (previewDays) phải lớn hơn 0.");
        }

        var slip = await dbContext.RentalSlips.AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");

        var customer = await dbContext.Customers.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng của phiếu thuê '{slip.SlipNo}'.");

        var tier = await RequireTierAsync(slip.TierId, cancellationToken);
        var now = timeProvider.GetUtcNow().UtcDateTime;

        var lines = await dbContext.RentalLines.AsNoTracking()
            .Where(l => l.SlipId == slip.Id)
            .OrderBy(l => l.Id)
            .ToListAsync(cancellationToken);

        var copyIds = lines.Select(l => l.CopyId).Distinct().ToArray();
        var copyMeta = copyIds.Length == 0
            ? new Dictionary<Guid, CopyDisplayRow>()
            : await (from copy in dbContext.BookCopies.AsNoTracking()
                     join edition in dbContext.Editions.AsNoTracking() on copy.EditionId equals edition.Id
                     join title in dbContext.Titles.AsNoTracking() on edition.TitleId equals title.Id
                     where copyIds.Contains(copy.Id)
                     select new CopyDisplayRow(
                         copy.Id,
                         copy.CopyBarcode,
                         title.Name,
                         title.VolumeLabel,
                         copy.ConditionGrade))
                .ToDictionaryAsync(x => x.Id, cancellationToken);

        var lineIds = lines.Select(l => l.Id).ToArray();
        var extensions = lineIds.Length == 0
            ? new List<RentalExtensionModel>()
            : await dbContext.RentalExtensions.AsNoTracking()
                .Where(e => lineIds.Contains(e.RentalLineId))
                .OrderBy(e => e.ExtendedAt)
                .ThenBy(e => e.Seq)
                .ToListAsync(cancellationToken);

        var employeeIds = new HashSet<Guid> { slip.CreatedBy };
        foreach (var ext in extensions)
        {
            employeeIds.Add(ext.PerformedBy);
        }

        var employeeNames = await dbContext.Employees.AsNoTracking()
            .Where(e => employeeIds.Contains(e.Id))
            .ToDictionaryAsync(e => e.Id, e => e.FullName, cancellationToken);

        var returnId = await dbContext.Returns.AsNoTracking()
            .Where(r => r.SlipId == slip.Id)
            .Select(r => (Guid?)r.Id)
            .FirstOrDefaultAsync(cancellationToken);

        var payments = await dbContext.Payments.AsNoTracking()
            .Where(p => p.RentalSlipId == slip.Id || (returnId.HasValue && p.ReturnId == returnId.Value))
            .OrderBy(p => p.CreatedAt)
            .ToListAsync(cancellationToken);

        var heldBookCount = await CountHeldBooksAsync(customer.Id, cancellationToken);
        var policy = await systemSettingsService.GetRentalPolicyAsync(cancellationToken);

        var lineById = lines.ToDictionary(l => l.Id);
        var effectiveLines = slip.Status == RentalSlipStatus.CANCELLED
            ? lines
            : lines.Where(l => l.Status != RentalLineStatus.CANCELLED).ToList();

        var lineResponses = effectiveLines.Select(line =>
        {
            copyMeta.TryGetValue(line.CopyId, out var meta);
            ApprovalStatus? damageApprovalStatus = !line.DamageNeedsApproval
                ? null
                : line.DamageApprovedBy.HasValue
                    ? ApprovalStatus.APPROVED
                    : !string.IsNullOrWhiteSpace(line.DamageApprovalReason)
                        ? ApprovalStatus.REJECTED
                        : ApprovalStatus.PENDING_APPROVAL;

            return new RentalLineItemResponse(
                line.Id,
                line.CopyId,
                meta?.CopyBarcode ?? string.Empty,
                meta?.TitleName ?? string.Empty,
                meta?.VolumeLabel,
                meta?.ConditionGrade ?? ConditionGrade.A,
                line.DailyRate,
                line.BookPriceSnapshot,
                line.DepositAmount,
                line.RentDiscountPct,
                line.InitialDays,
                line.TotalDays,
                line.DueAt,
                slip.Status == RentalSlipStatus.ACTIVE && line.Status == RentalLineStatus.RENTING && line.DueAt < now,
                line.ExtensionCount,
                line.BaseRentFee,
                line.ExtensionFeeTotal,
                line.Status,
                line.CopyCondition,
                line.DamageNote,
                line.DamageNeedsApproval,
                damageApprovalStatus,
                line.ChargedDamagePenalty,
                line.DamageApprovedBy,
                line.DamageApprovalReason);
        }).ToList();

        var extensionResponses = extensions.Select(ext =>
        {
            var copyBarcode = lineById.TryGetValue(ext.RentalLineId, out var line) &&
                              copyMeta.TryGetValue(line.CopyId, out var meta)
                ? meta.CopyBarcode
                : string.Empty;

            return new RentalExtensionItemResponse(
                ext.Id,
                ext.RentalLineId,
                copyBarcode,
                ext.Seq,
                ext.ExtendedAt,
                ext.DaysAdded,
                ext.ExtensionFee,
                ext.OldDueAt,
                ext.NewDueAt,
                ext.PerformedBy,
                employeeNames.GetValueOrDefault(ext.PerformedBy, string.Empty));
        }).ToList();

        var paymentResponses = payments.Select(p => new RentalPaymentItemResponse(
            p.Id,
            p.PaymentNo,
            p.IdempotencyKey,
            p.Direction,
            p.PaymentType,
            p.Method,
            p.Amount,
            p.Status,
            p.CashSessionId,
            p.CashReceived,
            p.BankReference,
            p.CreatedAt,
            p.PaidAt)).ToList();

        var totalDeposit = effectiveLines.Sum(l => l.DepositAmount);
        var estimatedRentFee = effectiveLines.Sum(l => l.BaseRentFee);
        var estimatedExtensionFee = effectiveLines.Sum(l => l.ExtensionFeeTotal);
        long? previewFee = previewDays.HasValue
            ? effectiveLines.Sum(l => RentalPricingHelper.CalculateDiscountedFee(previewDays.Value, l.DailyRate, l.RentDiscountPct))
            : null;

        var hasRequiredIdentity = !string.IsNullOrWhiteSpace(customer.NationalId) &&
                                  !string.IsNullOrWhiteSpace(customer.Address);

        var draftHeldCount = slip.Status is RentalSlipStatus.DRAFT or RentalSlipStatus.AWAITING_DEPOSIT
            ? effectiveLines.Count
            : 0;

        return new RentalDetailResponse(
            slip.Id,
            slip.SlipNo,
            slip.Status,
            slip.RentDate,
            slip.CreatedAt,
            slip.ActivatedAt,
            slip.ClosedAt,
            slip.CreatedBy,
            employeeNames.GetValueOrDefault(slip.CreatedBy, string.Empty),
            new RentalCustomerSummaryResponse(
                customer.Id,
                customer.FullName,
                customer.Phone,
                customer.NationalId,
                customer.Address,
                customer.IsFlagged,
                customer.FlagReason,
                customer.EligibleSpend),
            new RentalTierSnapshotResponse(
                tier.Id,
                tier.Name,
                tier.MaxBooks,
                tier.MaxRentalDays,
                tier.RentDiscountPct,
                heldBookCount,
                Math.Max(0, tier.MaxBooks - heldBookCount - draftHeldCount)),
            lineResponses,
            extensionResponses,
            paymentResponses,
            totalDeposit,
            totalDeposit > RentalPricingHelper.IdentityVerificationThresholdVnd,
            hasRequiredIdentity,
            estimatedRentFee,
            estimatedExtensionFee,
            previewDays,
            previewFee,
            lineResponses.Any(l => l.IsOverdue),
            new RentalPolicySnapshotResponse(
                policy.DepositRatePct,
                policy.MaxExtensions,
                policy.ExtensionDaysPerTime,
                policy.GracePeriodHours,
                policy.LatePenaltyRatePct,
                policy.DamagePenalties));
    }

    private async Task EnsureCustomerEligibleForRentalAsync(
        CustomerModel customer,
        MembershipTierModel tier,
        int additionalBooks,
        DateTime now,
        CancellationToken cancellationToken)
    {
        if (customer.IsFlagged)
        {
            var reasonSuffix = string.IsNullOrWhiteSpace(customer.FlagReason)
                ? string.Empty
                : $" ({customer.FlagReason.Trim()})";
            throw new ConflictException($"Khách hàng đang bị chặn thuê sách{reasonSuffix}.");
        }

        var hasOverdueSlip = await (
            from line in dbContext.RentalLines.AsNoTracking()
            join slip in dbContext.RentalSlips.AsNoTracking() on line.SlipId equals slip.Id
            where slip.CustomerId == customer.Id &&
                  slip.Status == RentalSlipStatus.ACTIVE &&
                  line.Status == RentalLineStatus.RENTING &&
                  line.DueAt < now
            select line.Id)
            .AnyAsync(cancellationToken);

        if (hasOverdueSlip)
        {
            throw new ConflictException("Khách hàng đang có phiếu thuê quá hạn, không thể lập phiếu thuê mới.");
        }

        var unpaidAmount = await (
            from line in dbContext.RentalLines.AsNoTracking()
            join slip in dbContext.RentalSlips.AsNoTracking() on line.SlipId equals slip.Id
            join ret in dbContext.Returns.AsNoTracking() on line.ReturnId equals ret.Id into returnGroup
            from ret in returnGroup.DefaultIfEmpty()
            where slip.CustomerId == customer.Id &&
                  line.AdditionalAmountDue > line.AdditionalAmountPaid &&
                  (ret == null || ret.Status != ReturnStatus.CANCELLED)
            select line.AdditionalAmountDue - line.AdditionalAmountPaid)
            .SumAsync(cancellationToken);

        if (unpaidAmount > 0)
        {
            throw new ConflictException(
                $"Khách hàng còn nghĩa vụ tài chính chưa thanh toán ({unpaidAmount:N0} VNĐ), không thể thuê mới.");
        }

        var heldBookCount = await CountHeldBooksAsync(customer.Id, cancellationToken);
        if (heldBookCount + additionalBooks > tier.MaxBooks)
        {
            throw new ConflictException(
                $"Khách hàng đang giữ {heldBookCount}/{tier.MaxBooks} bản sách theo hạn mức hạng {tier.Name}, không thể thuê thêm.");
        }
    }

    private Task<int> CountHeldBooksAsync(Guid customerId, CancellationToken cancellationToken)
        => (from line in dbContext.RentalLines.AsNoTracking()
            join slip in dbContext.RentalSlips.AsNoTracking() on line.SlipId equals slip.Id
            where slip.CustomerId == customerId &&
                  slip.Status == RentalSlipStatus.ACTIVE &&
                  line.Status == RentalLineStatus.RENTING
            select line.Id)
            .CountAsync(cancellationToken);

    private async Task<MembershipTierModel> RequireTierAsync(Guid tierId, CancellationToken cancellationToken)
        => await dbContext.MembershipTiers.AsNoTracking()
               .FirstOrDefaultAsync(t => t.Id == tierId, cancellationToken)
           ?? throw new InvalidOperationException($"Không tìm thấy cấu hình hạng thành viên '{tierId}'.");

    private static void ValidateCustomerProfile(CustomerModel customer)
    {
        if (string.IsNullOrWhiteSpace(customer.FullName) || string.IsNullOrWhiteSpace(customer.Phone))
        {
            throw new BadRequestException("Khách hàng thuê sách phải có đầy đủ họ tên và số điện thoại.");
        }
    }

    private static void ValidateRentalDays(short rentalDays, MembershipTierModel tier)
    {
        if (rentalDays <= 0 || rentalDays > tier.MaxRentalDays)
        {
            throw new BadRequestException(
                $"Số ngày thuê phải từ 1 đến {tier.MaxRentalDays} ngày theo hạn mức hạng {tier.Name}.");
        }
    }

    private static void ValidateCopyEligibleForRental(BookCopyModel copy)
    {
        if (copy.Status != BookCopyStatus.AVAILABLE)
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' đang ở trạng thái {copy.Status}, không thể đưa vào phiếu thuê.");
        }

        if (copy.Availability is not (BookChannelAvailability.BOTH or BookChannelAvailability.RENTAL_ONLY))
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' không được phép cho thuê (kênh hiện tại: {copy.Availability}).");
        }

        if (copy.SellingPrice is not > 0)
        {
            throw new BadRequestException(
                $"Bản sách '{copy.CopyBarcode}' chưa có giá bán thực tế hợp lệ để tính cọc 100%.");
        }

        if (copy.RentalRate is not > 0)
        {
            throw new BadRequestException(
                $"Bản sách '{copy.CopyBarcode}' chưa có đơn giá thuê hợp lệ (RentalRate phải > 0).");
        }
    }

    private async Task<Guid> ResolveActorIdAsync(AuditLogContext auditContext, CancellationToken cancellationToken)
    {
        if (auditContext.ActorId is not Guid actorId || actorId == Guid.Empty)
        {
            throw new ForbiddenException("Không xác định được danh tính nhân viên thực hiện giao dịch.");
        }

        var exists = await dbContext.Employees.AsNoTracking()
            .AnyAsync(e => e.Id == actorId, cancellationToken);
        if (!exists)
        {
            throw new ForbiddenException("Tài khoản nhân viên thực hiện giao dịch không tồn tại.");
        }

        return actorId;
    }

    private async Task<string> GenerateSlipNoAsync(DateTime nowUtc, CancellationToken cancellationToken)
    {
        var prefix = $"RENT-{nowUtc:yyyyMMdd}-";
        var existingCount = await dbContext.RentalSlips.AsNoTracking()
            .CountAsync(s => s.SlipNo.StartsWith(prefix), cancellationToken);

        for (var offset = 1; offset <= 100; offset++)
        {
            var candidate = $"{prefix}{existingCount + offset:D4}";
            var exists = await dbContext.RentalSlips.AsNoTracking()
                .AnyAsync(s => s.SlipNo == candidate, cancellationToken);
            if (!exists)
            {
                return candidate;
            }
        }

        return $"RENT-{Guid.NewGuid():N}"[..20].ToUpperInvariant();
    }

    private async Task<string> GeneratePaymentNoAsync(string tag, CancellationToken cancellationToken)
    {
        var prefix = $"PAY-{tag}-";
        var count = await dbContext.Payments.AsNoTracking().CountAsync(cancellationToken);

        for (var offset = 1; offset <= 100; offset++)
        {
            var candidate = $"{prefix}{count + offset:D6}";
            if (candidate.Length > 20)
            {
                candidate = candidate[..20];
            }

            var exists = await dbContext.Payments.AsNoTracking()
                .AnyAsync(p => p.PaymentNo == candidate, cancellationToken);
            if (!exists)
            {
                return candidate;
            }
        }

        return $"PAY-{Guid.NewGuid():N}"[..20].ToUpperInvariant();
    }

    private async Task SaveChangesHandlingConflictAsync(string conflictMessage, CancellationToken cancellationToken)
    {
        try
        {
            await dbContext.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException
                                           {
                                               SqlState: PostgresErrorCodes.UniqueViolation
                                           })
        {
            throw new ConflictException(conflictMessage);
        }
    }

    private sealed record CopyDisplayRow(
        Guid Id,
        string CopyBarcode,
        string TitleName,
        string? VolumeLabel,
        ConditionGrade ConditionGrade);
}
