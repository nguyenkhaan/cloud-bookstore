using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.RentalDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services;

/// <summary>
/// Coordinates rental draft, deposit completion, counter extension, and return settlement workflows
/// while delegating validation, queries, mapping, return pricing, and return/extension execution to focused helpers.
/// </summary>
public sealed class RentalService(
    AppDbContext dbContext,
    AuditLogService auditLogService,
    SystemSettingsService systemSettingsService,
    MembershipService membershipService,
    TimeProvider timeProvider)
{
    public const string AuditEntityType = "RentalSlip";

    public Task<PagedResult<RentalListItemResponse>> GetRentalsAsync(
        RentalQuery query,
        CancellationToken cancellationToken = default)
        => RentalQueryHelper.GetPagedAsync(
            dbContext,
            systemSettingsService,
            query,
            timeProvider.GetUtcNow().UtcDateTime,
            cancellationToken);

    public Task<RentalDetailResponse> GetRentalByIdAsync(
        Guid id,
        short? previewDays = null,
        CancellationToken cancellationToken = default)
        => BuildDetailAsync(id, previewDays, cancellationToken);

    public async Task<RentalDetailResponse> CreateDraftAsync(
        CreateRentalRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await RentalValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var customer = await dbContext.Customers.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == request.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng với ID '{request.CustomerId}'.");

        RentalValidator.ValidateCustomerProfile(customer);
        var tier = await RentalValidator.RequireTierAsync(dbContext, customer.TierId, cancellationToken);
        if (request.RentalDays.HasValue)
        {
            RentalValidator.ValidateRentalDays(request.RentalDays.Value, tier);
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var rentalPolicy = await systemSettingsService.GetRentalPolicyAsync(cancellationToken);
        await RentalValidator.EnsureCustomerEligibleForRentalAsync(
            dbContext,
            new RentalValidator.CustomerEligibilityCheck(customer, tier, AdditionalBooks: 1, now, rentalPolicy.GracePeriodHours),
            cancellationToken);

        var slip = new RentalSlipModel
        {
            Id = Guid.NewGuid(),
            SlipNo = await RentalWorkflowHelper.GenerateSlipNoAsync(dbContext, now, cancellationToken),
            CustomerId = customer.Id,
            TierId = tier.Id,
            RentDate = DateOnly.FromDateTime(now),
            Status = RentalSlipStatus.DRAFT,
            CreatedBy = actorId,
            CreatedAt = now
        };

        dbContext.RentalSlips.Add(slip);
        await RentalValidator.SaveChangesHandlingConflictAsync(
            dbContext,
            "Không thể tạo phiếu thuê nháp do xung đột mã phiếu. Vui lòng thử lại.",
            cancellationToken);

        await WriteAuditAsync(
            "RENTAL_SLIP_CREATE",
            slip.Id,
            beforeData: null,
            afterData: new { slip.SlipNo, slip.CustomerId, slip.TierId, Status = slip.Status.ToString() },
            reason: "Lập phiếu thuê nháp tại quầy",
            new AuditLogContext(actorId, auditContext.IpAddress),
            cancellationToken);

        var rejected = new List<RentalRejectedLineResponse>();
        var barcodes = NormalizeRequestedBarcodes(request.CopyBarcodes);
        if (barcodes.Count > 0)
        {
            var lineDays = request.RentalDays ?? (short)Math.Min(7, (int)tier.MaxRentalDays);
            foreach (var barcode in barcodes)
            {
                try
                {
                    await AddLineToDraftAsync(slip, tier, barcode, lineDays, cancellationToken);
                }
                catch (Exception ex) when (ex is BadRequestException or NotFoundException or ConflictException)
                {
                    rejected.Add(new RentalRejectedLineResponse(barcode, ex.Message));
                }
            }
        }

        var detail = await BuildDetailAsync(slip.Id, request.RentalDays, cancellationToken);
        return detail with { RejectedLines = rejected };
    }

    private static List<string> NormalizeRequestedBarcodes(IReadOnlyList<string>? raw)
    {
        if (raw is null || raw.Count == 0) return [];
        if (raw.Count > CreateRentalRequest.MaxCopyBarcodes)
        {
            throw new BadRequestException(
                $"Mỗi lần lập phiếu giữ tối đa {CreateRentalRequest.MaxCopyBarcodes} bản sách.");
        }

        return raw
            .Select(BookCopyValidator.NormalizeBarcode)
            .Where(b => b is not null)
            .Select(b => b!)
            .Distinct(StringComparer.Ordinal)
            .ToList();
    }

    public async Task<RentalDetailResponse> AddLineAsync(
        Guid slipId,
        AddRentalLineRequest request,
        CancellationToken cancellationToken = default)
    {
        var slip = await RequireSlipAsync(slipId, cancellationToken);
        if (slip.Status != RentalSlipStatus.DRAFT)
        {
            throw new ConflictException(
                $"Chỉ có thể thêm bản sách vào phiếu thuê ở trạng thái DRAFT (hiện tại: {slip.Status}).");
        }

        var tier = await RentalValidator.RequireTierAsync(dbContext, slip.TierId, cancellationToken);
        var barcode = BookCopyValidator.NormalizeBarcode(request.CopyBarcode)
            ?? throw new BadRequestException("Vui lòng nhập hoặc quét CopyBarcode của bản sách.");

        await AddLineToDraftAsync(slip, tier, barcode, request.RentalDays, cancellationToken);
        return await BuildDetailAsync(slip.Id, previewDays: null, cancellationToken);
    }

    /// <summary>
    /// Validates and holds one copy on a DRAFT slip. On a failed save the pending line is detached so a
    /// caller holding several copies in one request can continue with the next copy.
    /// </summary>
    private async Task AddLineToDraftAsync(
        RentalSlipModel slip,
        MembershipTierModel tier,
        string barcode,
        short rentalDays,
        CancellationToken cancellationToken)
    {
        RentalValidator.ValidateRentalDays(rentalDays, tier);
        var slipId = slip.Id;

        var copy = await dbContext.BookCopies.AsNoTracking()
            .FirstOrDefaultAsync(c => c.CopyBarcode.ToUpper() == barcode, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy bản sách với CopyBarcode '{barcode}'.");

        RentalValidator.ValidateCopyEligibleForRental(copy);

        var existingDraftLines = await dbContext.RentalLines.AsNoTracking()
            .Where(l => l.SlipId == slipId && l.Status == RentalLineStatus.PENDING_DEPOSIT)
            .ToListAsync(cancellationToken);

        if (existingDraftLines.Any(l => l.CopyId == copy.Id))
        {
            throw new ConflictException($"Bản sách '{copy.CopyBarcode}' đã có trong phiếu thuê này.");
        }

        await RentalValidator.EnsureCopyNotLockedAsync(dbContext, copy, cancellationToken);

        var heldBookCount = await RentalValidator.CountHeldBooksAsync(dbContext, slip.CustomerId, cancellationToken);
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
            InitialDays = rentalDays,
            TotalDays = rentalDays,
            DueAt = now.AddDays(rentalDays),
            ExtensionCount = 0,
            BaseRentFee = RentalPricingHelper.CalculateDiscountedFee(rentalDays, dailyRate, tier.RentDiscountPct),
            ExtensionFeeTotal = 0L,
            LockedLatePenalty = 0L,
            Status = RentalLineStatus.PENDING_DEPOSIT
        };
        dbContext.RentalLines.Add(line);

        try
        {
            await RentalValidator.SaveChangesHandlingConflictAsync(
                dbContext,
                $"Bản sách '{copy.CopyBarcode}' vừa được khóa bởi một giao dịch khác.",
                cancellationToken);
        }
        catch
        {
            dbContext.Entry(line).State = EntityState.Detached;
            throw;
        }
    }

    public async Task<RentalDetailResponse> RemoveLineAsync(
        Guid slipId,
        Guid lineId,
        CancellationToken cancellationToken = default)
    {
        var slip = await RequireSlipAsync(slipId, cancellationToken);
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

        // A line still waiting for its deposit was never handed over, so it cannot own real extensions or return
        // photos. Old seed/demo data may still carry them; drop them with the line instead of failing on the FK.
        var strayExtensions = await dbContext.RentalExtensions
            .Where(e => e.RentalLineId == line.Id)
            .ToListAsync(cancellationToken);
        var strayImages = await dbContext.RentalLineImages
            .Where(i => i.RentalLineId == line.Id)
            .ToListAsync(cancellationToken);
        dbContext.RentalExtensions.RemoveRange(strayExtensions);
        dbContext.RentalLineImages.RemoveRange(strayImages);
        dbContext.RentalLines.Remove(line);
        await RentalValidator.SaveChangesHandlingConflictAsync(
            dbContext,
            $"Không bỏ được bản sách khỏi phiếu {slip.SlipNo}. Vui lòng tải lại phiếu và thử lại.",
            cancellationToken);
        return await BuildDetailAsync(slip.Id, previewDays: null, cancellationToken);
    }

    public async Task<RentalDetailResponse> CancelDraftAsync(
        Guid slipId,
        CancelRentalRequest? request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await RentalValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var reason = RentalValidator.NormalizeOptionalText(request?.Reason, "Lý do hủy phiếu")
            ?? "Hủy phiếu thuê nháp tại quầy";

        var slip = await RequireSlipAsync(slipId, cancellationToken);
        if (slip.Status is not (RentalSlipStatus.DRAFT or RentalSlipStatus.AWAITING_DEPOSIT))
        {
            throw new ConflictException(
                $"Không thể hủy phiếu thuê ở trạng thái {slip.Status}. Chỉ phiếu DRAFT hoặc AWAITING_DEPOSIT mới được hủy.");
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var previousStatus = slip.Status.ToString();

        await using var transaction = await RentalWorkflowHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);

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

        await WriteAuditAsync(
            "RENTAL_SLIP_CANCEL",
            slip.Id,
            new { Status = previousStatus, ReleasedLines = lines.Count },
            new { Status = slip.Status.ToString(), slip.ClosedAt },
            reason,
            new AuditLogContext(actorId, auditContext.IpAddress),
            cancellationToken);

        return await BuildDetailAsync(slip.Id, previewDays: null, cancellationToken);
    }

    public async Task<RentalDetailResponse> CompleteAsync(
        Guid slipId,
        CompleteRentalRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await RentalValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        if (!Enum.IsDefined(request.PaymentMethod))
        {
            throw new BadRequestException("Phương thức thanh toán cọc không hợp lệ.");
        }

        var idempotencyKey = RentalValidator.RequireIdempotencyKey(request.IdempotencyKey, "thu tiền cọc");
        var bankReference = RentalValidator.NormalizeOptionalText(
            request.BankReference, "Mã tham chiếu chuyển khoản", RentalValidator.MaxBankReferenceLength);
        var identityUpdate = RentalValidator.NormalizeIdentityUpdate(request.NationalId, request.Address);

        var existingPayment = await RentalWorkflowHelper.FindMatchingIdempotentPaymentAsync(
            dbContext,
            new RentalWorkflowHelper.IdempotencyLookup(idempotencyKey, slipId, [PaymentType.RENTAL_DEPOSIT], RequireReturnId: false),
            cancellationToken);
        if (existingPayment != null)
        {
            return await BuildDetailAsync(slipId, previewDays: null, cancellationToken);
        }

        var slip = await RequireSlipAsync(slipId, cancellationToken);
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

        // Tracked only when the counter sends identity with the deposit (PDR-012 §1), so it saves in the same transaction.
        var customerQuery = identityUpdate is null ? dbContext.Customers.AsNoTracking() : dbContext.Customers;
        var customer = await customerQuery
            .FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng của phiếu thuê '{slip.SlipNo}'.");
        if (identityUpdate is { } identity)
        {
            if (identity.NationalId is not null) customer.NationalId = identity.NationalId;
            if (identity.Address is not null) customer.Address = identity.Address;
        }

        RentalValidator.ValidateCustomerProfile(customer);
        var tier = await RentalValidator.RequireTierAsync(dbContext, slip.TierId, cancellationToken);
        if (request.RentalDays.HasValue)
        {
            RentalValidator.ValidateRentalDays(request.RentalDays.Value, tier);
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var rentalPolicy = await systemSettingsService.GetRentalPolicyAsync(cancellationToken);
        await RentalValidator.EnsureCustomerEligibleForRentalAsync(
            dbContext,
            new RentalValidator.CustomerEligibilityCheck(customer, tier, lines.Count, now, rentalPolicy.GracePeriodHours),
            cancellationToken);

        var totalDeposit = lines.Sum(l => l.DepositAmount);
        RentalValidator.ValidateIdentityRequirementForDeposit(customer, totalDeposit);

        if (request.PaymentMethod == PaymentMethod.CASH &&
            request.CashReceived.HasValue &&
            request.CashReceived.Value < totalDeposit)
        {
            throw new BadRequestException(
                $"Tiền khách đưa ({request.CashReceived.Value:N0} VNĐ) nhỏ hơn tổng tiền cọc ({totalDeposit:N0} VNĐ).");
        }

        var copies = await LoadAndValidateCopiesForActivationAsync(lines, cancellationToken);

        await using var transaction = await RentalWorkflowHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);

        var payment = await RentalWorkflowHelper.CreateSucceededPaymentAsync(
            dbContext,
            new RentalWorkflowHelper.PaymentCreationSpec(
                NumberTag: "DEP",
                idempotencyKey,
                PaymentDirection.IN,
                PaymentType.RENTAL_DEPOSIT,
                request.PaymentMethod,
                totalDeposit,
                slip.Id,
                ReturnId: null,
                request.CashReceived,
                bankReference,
                actorId,
                now),
            cancellationToken);

        ActivateSlipLinesAndCopies(slip, lines, copies, request.RentalDays, now);

        await RentalValidator.SaveChangesHandlingConflictAsync(
            dbContext,
            "Xung đột dữ liệu khi hoàn tất thu cọc (IdempotencyKey hoặc trạng thái bản sách đã thay đổi).",
            cancellationToken);

        if (transaction != null)
        {
            await transaction.CommitAsync(cancellationToken);
        }

        await WriteAuditAsync(
            "RENTAL_SLIP_COMPLETE",
            slip.Id,
            new { Status = nameof(RentalSlipStatus.DRAFT) },
            new
            {
                slip.SlipNo,
                Status = slip.Status.ToString(),
                slip.ActivatedAt,
                BookCount = lines.Count,
                TotalDeposit = totalDeposit,
                payment.PaymentNo,
                Method = payment.Method.ToString(),
                payment.CashSessionId
            },
            $"Thu đủ 100% cọc ({totalDeposit:N0} VNĐ) và kích hoạt phiếu thuê {slip.SlipNo}",
            new AuditLogContext(actorId, auditContext.IpAddress),
            cancellationToken);

        return await BuildDetailAsync(slip.Id, previewDays: null, cancellationToken);
    }

    internal async Task FinalizeRentalDepositInCurrentContextAsync(
        Guid slipId,
        PaymentModel settledPayment,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var slip = await RequireSlipAsync(slipId, cancellationToken);
        if (slip.Status is not (RentalSlipStatus.DRAFT or RentalSlipStatus.AWAITING_DEPOSIT))
            throw new ConflictException($"Phiếu thuê '{slip.SlipNo}' không còn ở trạng thái chờ thu cọc.");

        var lines = await dbContext.RentalLines
            .Where(l => l.SlipId == slip.Id && l.Status == RentalLineStatus.PENDING_DEPOSIT)
            .ToListAsync(cancellationToken);
        if (lines.Count == 0)
            throw new ConflictException($"Phiếu thuê '{slip.SlipNo}' không còn dòng chờ cọc.");

        var copies = await LoadAndValidateCopiesForActivationAsync(lines, cancellationToken);
        var now = timeProvider.GetUtcNow().UtcDateTime;
        ActivateSlipLinesAndCopies(slip, lines, copies, null, now);
        await dbContext.SaveChangesAsync(cancellationToken);

        await WriteAuditAsync(
            "RENTAL_SLIP_COMPLETE",
            slip.Id,
            new { Status = nameof(RentalSlipStatus.DRAFT) },
            new
            {
                slip.SlipNo,
                Status = slip.Status.ToString(),
                slip.ActivatedAt,
                BookCount = lines.Count,
                TotalDeposit = settledPayment.Amount,
                settledPayment.PaymentNo,
                Method = settledPayment.Method.ToString(),
                settledPayment.PayOsOrderCode
            },
            $"Thu đủ 100% cọc qua PayOS ({settledPayment.Amount:N0} VNĐ) và kích hoạt phiếu thuê {slip.SlipNo}",
            auditContext,
            cancellationToken);
    }

    public Task<RentalDetailResponse> ExtendAsync(
        Guid slipId,
        ExtendRentalRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
        => RentalReturnWorkflowHelper.ExtendAsync(BuildWorkflowDeps(), slipId, request, auditContext, cancellationToken);

    public Task<ReturnQuoteResponse> QuoteReturnAsync(
        Guid slipId,
        ReturnQuoteRequest request,
        CancellationToken cancellationToken = default)
    {
        var evaluatedAt = request.ReturnedAt?.ToUniversalTime() ?? timeProvider.GetUtcNow().UtcDateTime;
        return RentalReturnEvaluator.EvaluateAsync(
            dbContext,
            systemSettingsService,
            new RentalReturnEvaluator.EvaluationRequestSpec(slipId, request.Items, evaluatedAt),
            cancellationToken);
    }

    public Task<ReturnSettlementResponse> SettleReturnAsync(
        Guid slipId,
        SettleReturnRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
        => RentalReturnWorkflowHelper.SettleReturnAsync(BuildWorkflowDeps(), slipId, request, auditContext, cancellationToken);

    private RentalReturnWorkflowHelper.WorkflowDependencies BuildWorkflowDeps() => new(
        dbContext,
        auditLogService,
        systemSettingsService,
        membershipService,
        timeProvider.GetUtcNow().UtcDateTime);

    private Task<RentalDetailResponse> BuildDetailAsync(
        Guid slipId,
        short? previewDays,
        CancellationToken cancellationToken)
        => RentalQueryHelper.BuildDetailResponseAsync(
            dbContext,
            systemSettingsService,
            new RentalQueryHelper.DetailQuerySpec(slipId, previewDays, timeProvider.GetUtcNow().UtcDateTime),
            cancellationToken);

    private async Task<RentalSlipModel> RequireSlipAsync(Guid slipId, CancellationToken cancellationToken)
        => await dbContext.RentalSlips.FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
           ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");

    private async Task<Dictionary<Guid, BookCopyModel>> LoadAndValidateCopiesForActivationAsync(
        List<RentalLineModel> lines,
        CancellationToken cancellationToken)
    {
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

            RentalValidator.ValidateCopyEligibleForRental(copy);
            if (activeSaleCopyIds.Contains(copy.Id))
            {
                throw new ConflictException(
                    $"Bản sách '{copy.CopyBarcode}' đang nằm trong hóa đơn bán hiệu lực khác.");
            }
        }

        return copies;
    }

    private static void ActivateSlipLinesAndCopies(
        RentalSlipModel slip,
        List<RentalLineModel> lines,
        Dictionary<Guid, BookCopyModel> copies,
        short? overrideRentalDays,
        DateTime nowUtc)
    {
        slip.Status = RentalSlipStatus.ACTIVE;
        slip.ActivatedAt = nowUtc;
        slip.RentDate = DateOnly.FromDateTime(nowUtc);

        foreach (var line in lines)
        {
            if (overrideRentalDays.HasValue)
            {
                line.InitialDays = overrideRentalDays.Value;
                line.TotalDays = overrideRentalDays.Value;
                line.BaseRentFee = RentalPricingHelper.CalculateDiscountedFee(
                    overrideRentalDays.Value, line.DailyRate, line.RentDiscountPct);
            }

            line.Status = RentalLineStatus.RENTING;
            line.DueAt = nowUtc.AddDays(line.InitialDays);
            copies[line.CopyId].Status = BookCopyStatus.RENTED;
        }
    }

    private Task WriteAuditAsync(
        string action,
        Guid entityId,
        object? beforeData,
        object? afterData,
        string reason,
        AuditLogContext auditContext,
        CancellationToken cancellationToken)
        => auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(action, AuditEntityType, entityId, beforeData, afterData, reason, auditContext),
            cancellationToken);
}
