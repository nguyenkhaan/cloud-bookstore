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
