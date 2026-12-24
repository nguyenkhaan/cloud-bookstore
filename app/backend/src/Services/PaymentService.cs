using System.Security.Claims;
using System.IdentityModel.Tokens.Jwt;
using System.Diagnostics.CodeAnalysis;
using backend.src.Configurations;
using backend.src.Data;
using backend.src.Dto.ApprovalDto;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.PaymentDto;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Infrastructure.PayOs;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services;

public sealed class PaymentService(AppDbContext db, SystemSettingsService settings, TimeProvider clock,
    IHttpContextAccessor httpContext, SaleService sales, AuditLogService auditLogs, IPayOsClient payOsClient,
    IConfiguration configuration, RentalService? rentals = null)
{
    public const string PaymentReversalSourceEntityType = "Payment";
    public const string PaymentReversalRequestType = "ĐẢO_THANH_TOÁN";
    private const string PayOsProvider = "payos";
    private const long MaxSafeOrderCode = 9_007_199_254_740_991;

    public async Task<(PaymentDetailResponse Payment, bool Created)> CreatePaymentAsync(CreatePaymentRequest request, CancellationToken ct)
    {
        if (!Enum.IsDefined(request.Method) || !Enum.IsDefined(request.Direction) || !Enum.IsDefined(request.PaymentType))
            throw new BadRequestException("Loại giao dịch hoặc phương thức thanh toán không hợp lệ.");
        var key = request.IdempotencyKey?.Trim();
        if (string.IsNullOrWhiteSpace(key) || key.Length > 80) throw new BadRequestException("IdempotencyKey không hợp lệ.");
        var sourceIds = new[] { request.SaleInvoiceId, request.RentalSlipId, request.ReturnId, request.StockReceiptId, request.WorkRecordId };
        if (sourceIds.Count(id => id.HasValue) != 1 || request.PaymentType switch
            {
                PaymentType.SALE => !request.SaleInvoiceId.HasValue,
                PaymentType.RENTAL_DEPOSIT => !request.RentalSlipId.HasValue,
                PaymentType.RETURN_CHARGE or PaymentType.DEPOSIT_REFUND => !request.ReturnId.HasValue,
                PaymentType.BUYBACK => !request.StockReceiptId.HasValue,
                PaymentType.PAYROLL => !request.WorkRecordId.HasValue,
                _ => true
            }) throw new BadRequestException("Phải cung cấp đúng một chứng từ nguồn phù hợp với PaymentType.");

        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        await LockEventKeyAsync($"payment:{key}", ct);
        var existing = await db.Payments.FirstOrDefaultAsync(payment => payment.IdempotencyKey == key, ct);
        if (existing is not null)
        {
            var same = existing.Direction == request.Direction && existing.Method == request.Method &&
                       existing.PaymentType == request.PaymentType && (!request.Amount.HasValue || existing.Amount == request.Amount) &&
                       existing.SaleInvoiceId == request.SaleInvoiceId && existing.RentalSlipId == request.RentalSlipId &&
                       existing.ReturnId == request.ReturnId && existing.StockReceiptId == request.StockReceiptId &&
                       existing.WorkRecordId == request.WorkRecordId;
            if (!same) throw new ConflictException("IdempotencyKey đã được sử dụng cho một yêu cầu thanh toán khác.");
            return (await BuildDetailAsync(existing, ct), false);
        }

        if (request.Direction == PaymentDirection.OUT)
        {
            if (request.Method != PaymentMethod.CASH) throw new BadRequestException("Chi tiền chỉ hỗ trợ tiền mặt.");
            var payout = await CreateCashPayoutAsync(request, key, ct);
            if (transaction is not null) await transaction.CommitAsync(ct);
            return payout;
        }

        if (request.PaymentType == PaymentType.RENTAL_DEPOSIT)
        {
            if (request.Method != PaymentMethod.BANK_TRANSFER || request.Direction != PaymentDirection.IN)
                throw new BadRequestException("Thanh toán cọc thuê sách qua Payments API chỉ hỗ trợ chuyển khoản PayOS tiền vào.");

            var slip = await db.RentalSlips.FirstOrDefaultAsync(s => s.Id == request.RentalSlipId!.Value, ct)
                ?? throw new NotFoundException("Không tìm thấy phiếu thuê.");
            if (slip.Status is not (RentalSlipStatus.DRAFT or RentalSlipStatus.AWAITING_DEPOSIT))
                throw new ConflictException("Chỉ có thể khởi tạo thanh toán cọc cho phiếu thuê nháp hoặc chờ cọc.");

            var pendingLines = await db.RentalLines.AsNoTracking()
                .Where(l => l.SlipId == slip.Id && l.Status == RentalLineStatus.PENDING_DEPOSIT)
                .ToListAsync(ct);
            if (pendingLines.Count == 0)
                throw new BadRequestException("Phiếu thuê chưa có bản sách nào để thu cọc.");

            var totalDeposit = pendingLines.Sum(l => l.DepositAmount);
            if (request.Amount.HasValue && request.Amount != totalDeposit)
                throw new BadRequestException("Số tiền thanh toán phải bằng 100% tổng tiền cọc của phiếu thuê.");

            var depositActorId = ResolveActorId();
            var depositNow = clock.GetUtcNow().UtcDateTime;
            var depositPayment = new PaymentModel
            {
                Id = Guid.NewGuid(),
                PaymentNo = SaleInvoiceHelper.GeneratePaymentNo(depositNow),
                IdempotencyKey = key,
                Direction = PaymentDirection.IN,
                PaymentType = PaymentType.RENTAL_DEPOSIT,
                Method = PaymentMethod.BANK_TRANSFER,
                Amount = totalDeposit,
                Status = PaymentStatus.PENDING,
                RentalSlipId = slip.Id,
                CreatedBy = depositActorId,
                CreatedAt = depositNow
            };
            db.Payments.Add(depositPayment);
            await db.SaveChangesAsync(ct);
            await AddAuditAsync("PAYMENT_CREATED", depositPayment.Id, new { depositPayment.PaymentNo, depositPayment.Amount, depositPayment.RentalSlipId }, "Khởi tạo thanh toán cọc thuê sách PayOS", depositActorId, ct);
            if (transaction is not null) await transaction.CommitAsync(ct);
            return (await BuildDetailAsync(depositPayment, ct), true);
        }

        if (request.PaymentType != PaymentType.SALE)
            throw new BadRequestException("Chứng từ thanh toán này chưa được hỗ trợ.");
        var invoice = await SaleInvoiceHelper.LockSaleInvoiceAsync(db, request.SaleInvoiceId!.Value, ct)
            ?? throw new NotFoundException("Không tìm thấy hóa đơn bán.");
        if (invoice.Status != SaleInvoiceStatus.DRAFT) throw new ConflictException("Chỉ có thể thanh toán hóa đơn nháp.");
        if (!await db.SaleInvoiceLines.AnyAsync(line => line.InvoiceId == invoice.Id && line.Status == SaleInvoiceLineStatus.ACTIVE, ct))
            throw new BadRequestException("Hóa đơn chưa có bản sách nào để thanh toán.");

        if (request.Amount.HasValue && request.Amount != invoice.TotalPayable) throw new BadRequestException("Số tiền thanh toán phải bằng tổng hóa đơn.");
        var actorId = ResolveActorId();
        var now = clock.GetUtcNow().UtcDateTime;
        if (request.Method == PaymentMethod.CASH)
        {
            if (request.Direction != PaymentDirection.IN) throw new BadRequestException("Thanh toán tiền mặt cho hóa đơn chỉ hỗ trợ thu tiền.");
            var retiredLinks = new List<string>();
            await sales.FinalizeSaleWithPaymentInCurrentContextAsync(invoice.Id, new()
            {
                IdempotencyKey = key,
                Method = PaymentMethod.CASH,
                CashReceived = request.CashReceived
            }, new AuditLogContext(actorId, httpContext.HttpContext?.Connection.RemoteIpAddress), ct, retiredLinks);
            var cashPayment = await db.Payments.SingleAsync(payment => payment.IdempotencyKey == key, ct);
            if (transaction is not null) await transaction.CommitAsync(ct);
            await sales.TryCancelRetiredPayOsLinksAsync(retiredLinks);
            return (await BuildDetailAsync(cashPayment, ct), true);
        }

        if (request.Direction != PaymentDirection.IN) throw new BadRequestException("Chuyển khoản chỉ hỗ trợ thanh toán tiền vào.");
        var amount = request.Amount ?? invoice.TotalPayable;
        if (amount <= 0 || amount != invoice.TotalPayable) throw new BadRequestException("Số tiền thanh toán phải bằng tổng hóa đơn.");
        var payment = new PaymentModel
        {
            Id = Guid.NewGuid(), PaymentNo = SaleInvoiceHelper.GeneratePaymentNo(now), IdempotencyKey = key,
            Direction = PaymentDirection.IN, PaymentType = PaymentType.SALE, Method = PaymentMethod.BANK_TRANSFER,
            Amount = amount, Status = PaymentStatus.PENDING, SaleInvoiceId = invoice.Id, CreatedBy = actorId, CreatedAt = now
        };
        db.Payments.Add(payment);
        await db.SaveChangesAsync(ct);
        await AddAuditAsync("PAYMENT_CREATED", payment.Id, new { payment.PaymentNo, payment.Amount, payment.SaleInvoiceId }, "Khởi tạo thanh toán", actorId, ct);
        if (transaction is not null) await transaction.CommitAsync(ct);
        return (await BuildDetailAsync(payment, ct), true);
    }

    private async Task<(PaymentDetailResponse Payment, bool Created)> CreateCashPayoutAsync(CreatePaymentRequest request, string idempotencyKey, CancellationToken ct)
    {
        var requestedAmount = request.Amount ?? 0;
        if (requestedAmount <= 0) throw new BadRequestException("Số tiền chi phải lớn hơn 0.");
        var sourceExists = request.PaymentType switch
        {
            PaymentType.RENTAL_DEPOSIT => request.RentalSlipId.HasValue && await db.RentalSlips.AnyAsync(row => row.Id == request.RentalSlipId, ct),
            PaymentType.RETURN_CHARGE or PaymentType.DEPOSIT_REFUND => request.ReturnId.HasValue && await db.Returns.AnyAsync(row => row.Id == request.ReturnId, ct),
            PaymentType.BUYBACK => request.StockReceiptId.HasValue && await db.StockReceipts.AnyAsync(row => row.Id == request.StockReceiptId, ct),
            PaymentType.PAYROLL => request.WorkRecordId.HasValue && await db.EmployeeWorkRecords.AnyAsync(row => row.Id == request.WorkRecordId, ct),
            _ => false
        };
        if (!sourceExists) throw new BadRequestException("Khoản chi cần chứng từ nguồn hợp lệ.");
        var sessionId = await db.CashSessions.Where(session => session.Status == CashSessionStatus.OPEN)
            .OrderByDescending(session => session.OpenedAt).Select(session => (Guid?)session.Id).FirstOrDefaultAsync(ct)
            ?? throw new ConflictException("Không có ca két đang mở.");
        var session = await SaleInvoiceHelper.LockCashSessionAsync(db, sessionId, ct)
            ?? throw new ConflictException("Không có ca két đang mở.");
        if (session.Status != CashSessionStatus.OPEN) throw new ConflictException("Ca két không còn mở.");
        var balance = (await CashSessionBalanceHelper.CalculateAsync(db, session, ct)).TheoreticalBalance;
        if (requestedAmount > balance) throw new ConflictException($"Số dư két hiện tại ({balance:N0} VNĐ) không đủ để chi {requestedAmount:N0} VNĐ.");
        var now = clock.GetUtcNow().UtcDateTime;
        var payment = new PaymentModel
        {
            PaymentNo = SaleInvoiceHelper.GeneratePaymentNo(now), IdempotencyKey = idempotencyKey,
            Direction = PaymentDirection.OUT, PaymentType = request.PaymentType, Method = PaymentMethod.CASH,
            Amount = requestedAmount, Status = PaymentStatus.SUCCEEDED, CashSessionId = session.Id,
            SaleInvoiceId = request.SaleInvoiceId, RentalSlipId = request.RentalSlipId, ReturnId = request.ReturnId,
            StockReceiptId = request.StockReceiptId, WorkRecordId = request.WorkRecordId,
            CashReceived = request.CashReceived, CreatedBy = ResolveActorId(), CreatedAt = now, PaidAt = now
        };
        db.Payments.Add(payment);
        await db.SaveChangesAsync(ct);
        await AddAuditAsync("PAYMENT_CASH_PAYOUT", payment.Id, new { payment.PaymentNo, payment.Amount, payment.PaymentType, CashSessionId = session.Id }, request.Note?.Trim() is { Length: > 0 } note ? note : "Ghi nhận khoản chi tiền mặt", payment.CreatedBy, ct);
        return (await BuildDetailAsync(payment, ct), true);
    }

    public async Task<PagedResult<PaymentSummaryResponse>> GetPaymentsAsync(
        PaymentQuery query,
        CancellationToken ct = default)
    {
        var page = Math.Max(1, query.Page);
        var pageSize = Math.Clamp(query.PageSize, 1, 100);

        var baseQuery = db.Payments.AsNoTracking();

        if (query.Direction.HasValue)
            baseQuery = baseQuery.Where(p => p.Direction == query.Direction.Value);

        if (query.PaymentType.HasValue)
            baseQuery = baseQuery.Where(p => p.PaymentType == query.PaymentType.Value);

        if (query.Method.HasValue)
            baseQuery = baseQuery.Where(p => p.Method == query.Method.Value);

        if (query.Status.HasValue)
            baseQuery = baseQuery.Where(p => p.Status == query.Status.Value);

        if (query.FromUtc.HasValue)
            baseQuery = baseQuery.Where(p => p.CreatedAt >= query.FromUtc.Value);

        if (query.ToUtc.HasValue)
            baseQuery = baseQuery.Where(p => p.CreatedAt <= query.ToUtc.Value);

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var term = query.Search.Trim().ToLowerInvariant();
            baseQuery = baseQuery.Where(p =>
                p.PaymentNo.ToLower().Contains(term)
                || (p.BankReference != null && p.BankReference.ToLower().Contains(term)));
        }

        var totalCount = await baseQuery.CountAsync(ct);
        var rows = await baseQuery
            .OrderByDescending(p => p.CreatedAt)
            .ThenByDescending(p => p.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);

        var creatorIds = rows.Select(p => p.CreatedBy).Distinct().ToList();
        var creators = creatorIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await db.Employees.AsNoTracking()
                .Where(e => creatorIds.Contains(e.Id))
                .ToDictionaryAsync(e => e.Id, e => e.FullName, ct);

        var reversalKeys = rows.Select(p => $"payment-reversal-{p.Id:N}").ToList();
        var reversedKeys = reversalKeys.Count == 0
            ? new HashSet<string>()
            : (await db.Payments.AsNoTracking()
                .Where(p => p.IdempotencyKey != null && reversalKeys.Contains(p.IdempotencyKey))
                .Select(p => p.IdempotencyKey!)
                .ToListAsync(ct)).ToHashSet();

        var items = rows.Select(p => new PaymentSummaryResponse(
            p.Id,
            p.PaymentNo,
            p.Direction,
            p.PaymentType,
            p.Method,
            p.Status,
            p.Amount,
            p.CashSessionId,
            p.SaleInvoiceId,
            p.RentalSlipId,
            p.ReturnId,
            p.StockReceiptId,
            p.WorkRecordId,
            p.BankReference,
            p.CreatedBy,
            creators.GetValueOrDefault(p.CreatedBy),
            p.CreatedAt,
            p.PaidAt,
            reversedKeys.Contains($"payment-reversal-{p.Id:N}"))).ToList();

        return new PagedResult<PaymentSummaryResponse>(items, page, pageSize, totalCount);
    }

    public async Task<DisposalReversalApprovalDetailResponse> RequestReversalAsync(
        Guid paymentId,
        RequestPaymentReversalRequest request,
        CancellationToken ct = default)
    {
        var actorId = ResolveActorId();
        if (actorId == Guid.Empty)
            throw new ForbiddenException("Không xác định được danh tính người lập yêu cầu.");

        if (string.IsNullOrWhiteSpace(request.Reason))
            throw new BadRequestException("Bắt buộc phải nhập lý do đảo giao dịch thanh toán.");

        var payment = await db.Payments.AsNoTracking().FirstOrDefaultAsync(p => p.Id == paymentId, ct)
            ?? throw new NotFoundException("Không tìm thấy giao dịch thanh toán.");

        if (payment.Status != PaymentStatus.SUCCEEDED)
            throw new ConflictException($"Chỉ được yêu cầu đảo giao dịch thanh toán đã thành công (hiện tại: {payment.Status}).");

        var reversalKey = $"payment-reversal-{payment.Id:N}";
        var alreadyReversed = await db.Payments.AsNoTracking()
            .AnyAsync(p => p.IdempotencyKey == reversalKey, ct);
        if (alreadyReversed)
            throw new ConflictException($"Giao dịch thanh toán '{payment.PaymentNo}' đã có giao dịch đảo trước đó.");

        var hasPending = await db.ApprovalRequests.AsNoTracking()
            .AnyAsync(r => r.SourceEntityType == PaymentReversalSourceEntityType
                && r.SourceEntityId == payment.Id
                && r.Status == ApprovalStatus.PENDING_APPROVAL, ct);
        if (hasPending)
            throw new ConflictException($"Giao dịch '{payment.PaymentNo}' đang có yêu cầu đảo chờ duyệt.");

        var now = clock.GetUtcNow().UtcDateTime;
        var approval = new ApprovalRequestModel
        {
            Id = Guid.NewGuid(),
            RequestType = PaymentReversalRequestType,
            SourceEntityType = PaymentReversalSourceEntityType,
            SourceEntityId = payment.Id,
            ReferenceCode = payment.PaymentNo,
            TitleName = $"Giao dịch {payment.PaymentType} ({payment.Method})",
            Amount = payment.Amount,
            Reason = request.Reason.Trim(),
            Details = $"Direction:{payment.Direction};Method:{payment.Method};PaymentType:{payment.PaymentType}",
            Status = ApprovalStatus.PENDING_APPROVAL,
            RequestedBy = actorId,
            RequestedAt = now
        };

        db.ApprovalRequests.Add(approval);
        await db.SaveChangesAsync(ct);

        await AddAuditAsync("PAYMENT_REVERSAL_REQUESTED", payment.Id, new
        {
            payment.PaymentNo,
            ApprovalRequestId = approval.Id,
            Reason = approval.Reason
        }, approval.Reason, actorId, ct);

        var requester = await db.Employees.AsNoTracking()
            .FirstOrDefaultAsync(e => e.Id == actorId, ct);

        return new DisposalReversalApprovalDetailResponse(
            approval.Id,
            approval.RequestType,
            approval.ReferenceCode,
            approval.TitleName,
            approval.Amount,
            approval.Reason,
            approval.Status,
            approval.RequestedBy,
            requester?.FullName ?? "Nhân viên",
            approval.RequestedAt,
            approval.DecidedBy,
            null,
            approval.DecidedAt,
            approval.DecisionReason,
            approval.Details,
            []);
    }

    public async Task<PaymentDetailResponse> ExecuteReversalAsync(
        Guid paymentId,
        Guid adminActorId,
        string? reason,
        CancellationToken ct = default)
    {
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);

        var payment = await LockPaymentAsync(paymentId, ct);
        if (payment.Status != PaymentStatus.SUCCEEDED)
            throw new ConflictException($"Chỉ được đảo giao dịch thanh toán đã thành công (hiện tại: {payment.Status}).");

        var reversalKey = $"payment-reversal-{payment.Id:N}";
        var existingReversal = await db.Payments.AsNoTracking()
            .FirstOrDefaultAsync(p => p.IdempotencyKey == reversalKey, ct);
        if (existingReversal is not null)
            throw new ConflictException($"Giao dịch thanh toán '{payment.PaymentNo}' đã được đảo trước đó.");

        var reverseDirection = payment.Direction == PaymentDirection.IN
            ? PaymentDirection.OUT
            : PaymentDirection.IN;

        Guid? cashSessionId = null;
        if (payment.Method == PaymentMethod.CASH)
        {
            var openSessionId = await db.CashSessions
                .Where(s => s.Status == CashSessionStatus.OPEN)
                .OrderByDescending(s => s.OpenedAt)
                .Select(s => (Guid?)s.Id)
                .FirstOrDefaultAsync(ct);

            if (openSessionId.HasValue)
            {
                var session = await SaleInvoiceHelper.LockCashSessionAsync(db, openSessionId.Value, ct)
                    ?? throw new ConflictException("Ca két tiền mặt không còn mở.");
                if (reverseDirection == PaymentDirection.OUT)
                {
                    var theoretical = (await CashSessionBalanceHelper.CalculateAsync(db, session, ct)).TheoreticalBalance;
                    if (payment.Amount > theoretical)
                    {
                        throw new ConflictException(
                            $"Số dư két hiện tại ({theoretical:N0} VNĐ) không đủ để hoàn/đảo chi {payment.Amount:N0} VNĐ.");
                    }
                }
                cashSessionId = session.Id;
            }
            else if (reverseDirection == PaymentDirection.OUT)
            {
                throw new ConflictException("Cần mở ca két tiền mặt để thực hiện đảo chi tiền mặt.");
            }
        }

        var now = clock.GetUtcNow().UtcDateTime;
        var reversalPayment = new PaymentModel
        {
            Id = Guid.NewGuid(),
            PaymentNo = SaleInvoiceHelper.GeneratePaymentNo(now),
            IdempotencyKey = reversalKey,
            Direction = reverseDirection,
            PaymentType = payment.PaymentType,
            Method = payment.Method,
            Amount = payment.Amount,
            Status = PaymentStatus.SUCCEEDED,
            CashSessionId = cashSessionId,
            SaleInvoiceId = payment.SaleInvoiceId,
            RentalSlipId = payment.RentalSlipId,
            ReturnId = payment.ReturnId,
            StockReceiptId = payment.StockReceiptId,
            WorkRecordId = payment.WorkRecordId,
            CreatedBy = adminActorId,
            CreatedAt = now,
            PaidAt = now
        };

        db.Payments.Add(reversalPayment);
        await db.SaveChangesAsync(ct);

        await AddAuditAsync("PAYMENT_REVERSED", payment.Id, new
        {
            OriginalPaymentNo = payment.PaymentNo,
            ReversalPaymentId = reversalPayment.Id,
            ReversalPaymentNo = reversalPayment.PaymentNo,
            Direction = reverseDirection.ToString(),
            payment.Amount,
            Reason = reason
        }, string.IsNullOrWhiteSpace(reason) ? $"Đảo giao dịch thanh toán {payment.PaymentNo}" : reason.Trim(), adminActorId, ct);

        if (transaction is not null) await transaction.CommitAsync(ct);
        return await BuildDetailAsync(reversalPayment, ct);
    }

    public async Task<PaymentDetailResponse> GetPaymentByIdAsync(Guid id, CancellationToken ct)
    {
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        var payment = await LockPaymentAsync(id, ct);
        if (payment.Status == PaymentStatus.PENDING && payment.PayOsExpiresAt <= clock.GetUtcNow().UtcDateTime)
        {
            payment.Status = PaymentStatus.EXPIRED;
            await db.SaveChangesAsync(ct);
        }
        var detail = await BuildDetailAsync(payment, ct);
        if (transaction is not null) await transaction.CommitAsync(ct);
        return detail;
    }

    public async Task<PayOsLinkResponse> CreatePayOsLinkAsync(Guid id, CreatePayOsLinkRequest request, CancellationToken ct = default)
    {
        if (!db.Database.IsRelational()) return await CreatePayOsLinkLockedAsync(id, request, ct);

        // Keep competing link requests out until recovery has committed in its fresh transaction.
        var lockKey = $"payos-rotation:{id:N}";
        await db.Database.OpenConnectionAsync(ct);
        try
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_lock(hashtextextended({lockKey}, 0))", ct);
            return await CreatePayOsLinkLockedAsync(id, request, ct);
        }
        finally
        {
            try
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_unlock(hashtextextended({lockKey}, 0))", CancellationToken.None);
            }
            finally
            {
                await db.Database.CloseConnectionAsync();
            }
        }
    }

    private async Task<PayOsLinkResponse> CreatePayOsLinkLockedAsync(Guid id, CreatePayOsLinkRequest request, CancellationToken ct)
    {
        Guid invoiceId = default;
        PayOsCredentials? credentials = null;
        string? cancelledOldLinkId = null;
        string? createdReplacementLinkId = null;
        try
        {
            await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
            var source = await db.Payments.AsNoTracking().FirstOrDefaultAsync(item => item.Id == id, ct)
                ?? throw new NotFoundException($"Không tìm thấy giao dịch '{id}'.");
            long expectedAmount;
            if (source.PaymentType == PaymentType.SALE && source.SaleInvoiceId is Guid saleInvoiceId)
            {
                invoiceId = saleInvoiceId;
                var invoice = await SaleInvoiceHelper.LockSaleInvoiceAsync(db, invoiceId, ct);
                if (invoice?.Status != SaleInvoiceStatus.DRAFT) throw new ConflictException("Chứng từ không còn ở trạng thái có thể thanh toán.");
                expectedAmount = invoice.TotalPayable;
            }
            else if (source.PaymentType == PaymentType.RENTAL_DEPOSIT && source.RentalSlipId is Guid rentalSlipId)
            {
                var slip = await db.RentalSlips.AsNoTracking().FirstOrDefaultAsync(s => s.Id == rentalSlipId, ct);
                if (slip is null || slip.Status is not (RentalSlipStatus.DRAFT or RentalSlipStatus.AWAITING_DEPOSIT))
                    throw new ConflictException("Phiếu thuê không còn ở trạng thái chờ thanh toán cọc.");
                expectedAmount = await db.RentalLines.AsNoTracking()
                    .Where(l => l.SlipId == rentalSlipId && l.Status == RentalLineStatus.PENDING_DEPOSIT)
                    .SumAsync(l => l.DepositAmount, ct);
            }
            else
            {
                throw new BadRequestException("PayOS chỉ hỗ trợ hóa đơn bán và tiền cọc phiếu thuê.");
            }
            var payment = await LockPaymentAsync(id, ct);
            if (payment.Amount != expectedAmount)
                throw new ConflictException("Tổng số tiền chứng từ đã thay đổi, vui lòng tạo giao dịch thanh toán mới.");
            if (payment.Method != PaymentMethod.BANK_TRANSFER || payment.Direction != PaymentDirection.IN)
                throw new BadRequestException("PayOS chỉ dùng cho giao dịch chuyển khoản tiền vào.");
            if (payment.Status is not (PaymentStatus.PENDING or PaymentStatus.EXPIRED))
                throw new ConflictException("Không thể tạo link cho giao dịch đã hoàn tất hoặc đã hủy.");
            if (payment.Amount <= 0) throw new BadRequestException("Số tiền PayOS phải lớn hơn không.");

            var config = await settings.GetPayOsRuntimeConfigAsync(ct);
            credentials = GetPayOsCredentials(config) ?? throw PayOsUnavailable("Cấu hình PayOS chưa sẵn sàng.");
            var returnUrl = BuildPayOsRedirectUrl(request.ReturnUrl, config.ReturnUrl, id, "return");
            var cancelUrl = BuildPayOsRedirectUrl(request.CancelUrl, config.CancelUrl, id, "cancel");
            var now = clock.GetUtcNow();
            if (!request.ForceRegenerate && payment.Status == PaymentStatus.PENDING && payment.PayOsExpiresAt > now.UtcDateTime &&
                payment.PayOsOrderCode.HasValue && payment.PayOsPaymentLinkId is not null && payment.CheckoutUrl is not null)
                return BuildPayOsLinkResponse(payment, config.ExpireMinutes);

            long orderCode;
            do
            {
                orderCode = Random.Shared.NextInt64(1, MaxSafeOrderCode + 1);
                await LockEventKeyAsync($"payos-order:{orderCode}", ct);
            } while (await db.Payments.AnyAsync(item => item.PayOsOrderCode == orderCode, ct));

            var expiry = now.AddMinutes(config.ExpireMinutes).ToUnixTimeSeconds();
            var description = FormattableString.Invariant($"CB{orderCode % 10_000_000:D7}");
            if (payment.PayOsPaymentLinkId is { } previousLinkId &&
                await TryCancelPayOsLinkAsync(payOsClient, credentials, previousLinkId, "Thay thế link thanh toán", ct))
                cancelledOldLinkId = previousLinkId;

            var link = await payOsClient.CreatePaymentLinkAsync(credentials,
                new(orderCode, payment.Amount, description, returnUrl, cancelUrl, expiry), ct);
            if (link.OrderCode != orderCode || string.IsNullOrWhiteSpace(link.PaymentLinkId) || link.PaymentLinkId.Length > 120 ||
                !IsHttpUrl(link.CheckoutUrl, out _) || link.CheckoutUrl.Length > 2048)
                throw PayOsUnavailable("PayOS trả về link thanh toán không hợp lệ.");
            createdReplacementLinkId = link.PaymentLinkId;

            payment.PayOsOrderCode = orderCode;
            payment.PayOsPaymentLinkId = link.PaymentLinkId;
            payment.CheckoutUrl = link.CheckoutUrl;
            payment.PayOsExpiresAt = DateTimeOffset.FromUnixTimeSeconds(expiry).UtcDateTime;
            payment.Status = PaymentStatus.PENDING;
            await db.SaveChangesAsync(ct);
            await AddAuditAsync("PAYMENT_PAYOS_LINK_CREATED", payment.Id,
                new { payment.PaymentNo, payment.Amount, payment.PayOsOrderCode, payment.PayOsPaymentLinkId }, "Tạo link PayOS", ResolveActorId(), ct);
            if (transaction is not null) await transaction.CommitAsync(ct);
            return BuildPayOsLinkResponse(payment, config.ExpireMinutes);
        }
        catch when (credentials is not null && (cancelledOldLinkId is not null || createdReplacementLinkId is not null))
        {
            if (createdReplacementLinkId is not null)
                await TryCancelPayOsLinkAsync(payOsClient, credentials, createdReplacementLinkId, "Không thể lưu link thanh toán", CancellationToken.None);
            await RetireFailedPayOsRotationAsync(invoiceId, id, cancelledOldLinkId, createdReplacementLinkId);
            throw;
        }
    }

    private async Task RetireFailedPayOsRotationAsync(Guid invoiceId, Guid paymentId, string? cancelledOldLinkId, string? replacementLinkId)
    {
        db.ChangeTracker.Clear();
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, CancellationToken.None);
        await SaleInvoiceHelper.LockSaleInvoiceAsync(db, invoiceId, CancellationToken.None);
        var payment = await LockPaymentAsync(paymentId, CancellationToken.None);
        if (payment.Status is not (PaymentStatus.PENDING or PaymentStatus.EXPIRED) ||
            payment.PayOsPaymentLinkId is not { } linkId || (linkId != cancelledOldLinkId && linkId != replacementLinkId))
            return;

        payment.Status = PaymentStatus.EXPIRED;
        payment.PayOsOrderCode = null;
        payment.PayOsPaymentLinkId = null;
        payment.CheckoutUrl = null;
        payment.PayOsExpiresAt = null;
        await db.SaveChangesAsync(CancellationToken.None);
        if (transaction is not null) await transaction.CommitAsync(CancellationToken.None);
    }

    public async Task<PaymentDetailResponse> SyncPayOsPaymentAsync(Guid id, CancellationToken ct = default)
    {
        var payment = await db.Payments.AsNoTracking().FirstOrDefaultAsync(item => item.Id == id, ct)
            ?? throw new NotFoundException($"Không tìm thấy giao dịch '{id}'.");
        if (payment.Method != PaymentMethod.BANK_TRANSFER || !payment.PayOsOrderCode.HasValue)
            throw new BadRequestException("Giao dịch này chưa tạo link thanh toán PayOS.");
        if (payment.Status == PaymentStatus.SUCCEEDED)
            return await BuildDetailAsync(payment, ct);

        var config = await settings.GetPayOsRuntimeConfigAsync(ct);
        var credentials = GetPayOsCredentials(config) ?? throw PayOsUnavailable("Cấu hình PayOS chưa sẵn sàng.");
        var linkIdentifier = !string.IsNullOrWhiteSpace(payment.PayOsPaymentLinkId)
            ? payment.PayOsPaymentLinkId
            : payment.PayOsOrderCode.Value.ToString();
        var remote = await payOsClient.GetPaymentLinkAsync(credentials, linkIdentifier, ct);
        if (remote is not null)
        {
            if (string.Equals(remote.Status, "PAID", StringComparison.OrdinalIgnoreCase) && remote.AmountPaid > 0)
            {
                await ProcessPayOsWebhookAsync(new PayOsWebhookDataInput(
                    ExternalEventId: $"sync-{remote.OrderCode}-{remote.PaymentLinkId}",
                    Success: true,
                    Code: "00",
                    OrderCode: remote.OrderCode,
                    Amount: remote.AmountPaid,
                    Description: $"Sync PayOS {payment.PaymentNo}",
                    AccountNumber: null,
                    Reference: remote.PaymentLinkId,
                    PaymentLinkId: remote.PaymentLinkId,
                    TransactionDateTime: clock.GetUtcNow().UtcDateTime.ToString("O")), ct);
            }
            else if ((string.Equals(remote.Status, "CANCELLED", StringComparison.OrdinalIgnoreCase)
                || string.Equals(remote.Status, "EXPIRED", StringComparison.OrdinalIgnoreCase))
                && payment.Status == PaymentStatus.PENDING)
            {
                await using var tx = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
                var tracked = await LockPaymentAsync(id, ct);
                if (tracked.Status == PaymentStatus.PENDING)
                {
                    tracked.Status = string.Equals(remote.Status, "CANCELLED", StringComparison.OrdinalIgnoreCase)
                        ? PaymentStatus.CANCELLED
                        : PaymentStatus.EXPIRED;
                    await db.SaveChangesAsync(ct);
                }
                if (tx is not null) await tx.CommitAsync(ct);
            }
        }

        return await GetPaymentByIdAsync(id, ct);
    }

    public async Task<PaymentWebhookAckResponse> ProcessPayOsWebhookAsync(PayOsWebhookDataInput input, CancellationToken ct = default)
    {
        db.ChangeTracker.Clear();
        const string provider = PayOsProvider;
        if (string.IsNullOrWhiteSpace(input.ExternalEventId) || input.ExternalEventId.Length > 120 ||
            input.AccountNumber?.Length > 80 || input.Reference?.Length > 80 || input.PaymentLinkId?.Length > 120)
            throw new BadRequestException("Thông tin định danh webhook không hợp lệ.");
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        await LockEventKeyAsync($"webhook:{provider}:{input.ExternalEventId}", ct);
        var duplicate = await db.PaymentWebhookEvents.FirstOrDefaultAsync(item => item.Provider == provider && item.ExternalEventId == input.ExternalEventId, ct);
        if (duplicate is not null) return new(duplicate.Id, provider, duplicate.ExternalEventId, "DUPLICATE", duplicate.MismatchReason?.ToString(), true, duplicate.PaymentId, null);
        PaymentModel? payment = null;
        PaymentWebhookMismatchReason? mismatch = null;
        var outcome = PaymentWebhookOutcome.MATCHED;
        if (!input.Success || input.Code != "00" || input.Amount <= 0) outcome = PaymentWebhookOutcome.IGNORED_OUTBOUND;
        else
        {
            var candidate = await db.Payments.AsNoTracking().Where(item => item.PayOsOrderCode == input.OrderCode)
                .Select(item => new { item.Id, item.SaleInvoiceId, item.RentalSlipId, item.PaymentType }).FirstOrDefaultAsync(ct);
            SaleInvoiceModel? invoice = null;
            RentalSlipModel? rentalSlip = null;
            if (candidate?.SaleInvoiceId is Guid sourceId) invoice = await SaleInvoiceHelper.LockSaleInvoiceAsync(db, sourceId, ct);
            if (candidate?.RentalSlipId is Guid sourceRentalId) rentalSlip = await db.RentalSlips.FirstOrDefaultAsync(s => s.Id == sourceRentalId, ct);
            if (candidate is not null) payment = await LockPaymentAsync(candidate.Id, ct);
            if (payment is null || payment.PayOsOrderCode != input.OrderCode) mismatch = PaymentWebhookMismatchReason.REFERENCE_NOT_FOUND;
            else if (string.IsNullOrEmpty(input.PaymentLinkId) || payment.PayOsPaymentLinkId != input.PaymentLinkId) mismatch = PaymentWebhookMismatchReason.PAYMENT_LINK_MISMATCH;
            else if (payment.Status == PaymentStatus.SUCCEEDED) mismatch = PaymentWebhookMismatchReason.ALREADY_SETTLED;
            else if (payment.Status == PaymentStatus.CANCELLED || !payment.PayOsExpiresAt.HasValue) mismatch = PaymentWebhookMismatchReason.INVALID_PAYMENT_STATE;
            else if (payment.Status == PaymentStatus.EXPIRED || payment.PayOsExpiresAt <= clock.GetUtcNow().UtcDateTime) mismatch = PaymentWebhookMismatchReason.EXPIRED_LATE;
            else if (payment.Status != PaymentStatus.PENDING || payment.Method != PaymentMethod.BANK_TRANSFER || payment.Direction != PaymentDirection.IN
                || (payment.PaymentType == PaymentType.SALE && invoice?.Status != SaleInvoiceStatus.DRAFT)
                || (payment.PaymentType == PaymentType.RENTAL_DEPOSIT && (rentalSlip is null || rentalSlip.Status is not (RentalSlipStatus.DRAFT or RentalSlipStatus.AWAITING_DEPOSIT)))
                || (payment.PaymentType is not (PaymentType.SALE or PaymentType.RENTAL_DEPOSIT))) mismatch = PaymentWebhookMismatchReason.INVALID_PAYMENT_STATE;
            else if (input.Amount < payment.Amount) mismatch = PaymentWebhookMismatchReason.UNDERPAID;
            else if (input.Amount > payment.Amount) mismatch = PaymentWebhookMismatchReason.OVERPAID;
            else if (payment.PaymentType == PaymentType.SALE && invoice is not null) mismatch = await ValidateSettlementSourceAsync(invoice, payment.Amount, ct);
            else if (payment.PaymentType == PaymentType.RENTAL_DEPOSIT && rentalSlip is not null) mismatch = await ValidateRentalSettlementSourceAsync(rentalSlip, payment.Amount, ct);
            if (mismatch.HasValue) outcome = PaymentWebhookOutcome.RECONCILIATION_REQUIRED;
        }
        var evt = new PaymentWebhookEventModel
        {
            Provider = provider, ExternalEventId = input.ExternalEventId, ProcessingOutcome = outcome,
            MismatchReason = mismatch, ReconciliationStatus = outcome == PaymentWebhookOutcome.RECONCILIATION_REQUIRED ? PaymentReconciliationStatus.PENDING : null,
            PaymentId = payment?.Id, Amount = input.Amount, AccountNo = input.AccountNumber, BankReference = input.Reference,
            TransferContent = BoundTransferContent(input.Description), PayOsOrderCode = input.OrderCode, PayOsPaymentLinkId = input.PaymentLinkId,
            ReceivedAt = clock.GetUtcNow().UtcDateTime
        };
        db.PaymentWebhookEvents.Add(evt);
        if (outcome == PaymentWebhookOutcome.MATCHED && payment is not null)
        {
            payment.Status = PaymentStatus.SUCCEEDED;
            payment.BankReference = input.Reference;
            payment.PaidAt = clock.GetUtcNow().UtcDateTime;
        }
        await db.SaveChangesAsync(ct);
        if (outcome == PaymentWebhookOutcome.MATCHED && payment?.SaleInvoiceId is Guid saleInvoiceId)
        {
            await sales.FinalizeSaleWithPaymentInCurrentContextAsync(saleInvoiceId, new()
            {
                IdempotencyKey = $"webhook-{evt.Id:N}",
                Method = PaymentMethod.BANK_TRANSFER,
                PaymentId = payment.Id
            }, new AuditLogContext(null, httpContext.HttpContext?.Connection.RemoteIpAddress), ct);
        }
        else if (outcome == PaymentWebhookOutcome.MATCHED && payment?.RentalSlipId is Guid settledRentalSlipId && rentals is not null)
        {
            await rentals.FinalizeRentalDepositInCurrentContextAsync(
                settledRentalSlipId,
                payment,
                new AuditLogContext(null, httpContext.HttpContext?.Connection.RemoteIpAddress),
                ct);
        }
        await AddAuditAsync("PAYMENT_WEBHOOK_RECEIVED", evt.Id, new { Provider = provider, evt.ExternalEventId, Outcome = outcome.ToString(), Mismatch = mismatch?.ToString() }, "Xử lý webhook thanh toán", null, ct);
        if (transaction is not null) await transaction.CommitAsync(ct);
        return new(evt.Id, provider, evt.ExternalEventId, outcome.ToString(), mismatch?.ToString(), false, payment?.Id, payment?.Status.ToString());
    }

    private async Task<PaymentWebhookMismatchReason?> ValidateRentalSettlementSourceAsync(RentalSlipModel slip, long amount, CancellationToken ct)
    {
        var lines = await db.RentalLines.AsNoTracking()
            .Where(l => l.SlipId == slip.Id && l.Status == RentalLineStatus.PENDING_DEPOSIT)
            .ToListAsync(ct);
        if (lines.Count == 0) return PaymentWebhookMismatchReason.INVALID_PAYMENT_STATE;
        var expected = lines.Sum(l => l.DepositAmount);
        if (amount < expected) return PaymentWebhookMismatchReason.UNDERPAID;
        if (amount > expected) return PaymentWebhookMismatchReason.OVERPAID;
        return null;
    }

    private async Task<PaymentWebhookMismatchReason?> ValidateSettlementSourceAsync(SaleInvoiceModel invoice, long amount, CancellationToken ct)
    {
        var lines = await sales.LockSettlementLinesAsync(invoice.Id, ct);
        if (lines.Count == 0) return PaymentWebhookMismatchReason.INVALID_PAYMENT_STATE;
        var total = lines.Sum(line => line.FinalPrice);
        var expected = total != amount ? total : invoice.TotalPayable;
        if (amount < expected) return PaymentWebhookMismatchReason.UNDERPAID;
        if (amount > expected) return PaymentWebhookMismatchReason.OVERPAID;
        try
        {
            await sales.LockSellableCopiesAsync(lines, ct);
        }
        catch (Exception exception) when (exception is ConflictException or NotFoundException)
        {
            return PaymentWebhookMismatchReason.INVALID_PAYMENT_STATE;
        }
        return null;
    }

    public async Task<PaymentReconciliationPageResponse> GetReconciliationsAsync(string? status, int page, int pageSize, CancellationToken ct)
    {
        if (page < 1 || pageSize is < 1 or > 200 || (long)(page - 1) * pageSize > int.MaxValue)
            throw new BadRequestException("Trang hoặc kích thước trang đối soát không hợp lệ.");
        var query = db.PaymentWebhookEvents.AsNoTracking().Where(item =>
            item.ReconciliationStatus == PaymentReconciliationStatus.PENDING ||
            item.ReconciliationStatus == PaymentReconciliationStatus.RESOLVED ||
            item.ReconciliationStatus == PaymentReconciliationStatus.IGNORED);
        status = (status ?? "PENDING").Trim().ToUpperInvariant();
        if (status is not ("PENDING" or "RESOLVED" or "IGNORED" or "ALL")) throw new BadRequestException("Trạng thái đối soát không hợp lệ.");
        var pendingCount = await query.CountAsync(item => item.ReconciliationStatus == PaymentReconciliationStatus.PENDING, ct);
        if (status != "ALL")
        {
            var parsed = Enum.Parse<PaymentReconciliationStatus>(status);
            query = query.Where(item => item.ReconciliationStatus == parsed);
        }
        var totalCount = status == "PENDING" ? pendingCount : await query.CountAsync(ct);
        var items = await query.OrderByDescending(item => item.ReceivedAt).ThenByDescending(item => item.Id)
            .Skip((page - 1) * pageSize).Take(pageSize).Select(item => new PaymentReconciliationItemResponse(
            item.Id, item.Provider, item.ExternalEventId, item.ReceivedAt, item.Amount, item.AccountNo, item.BankReference, item.TransferContent,
            item.PayOsOrderCode, item.PayOsPaymentLinkId,
            item.PaymentId, item.PaymentId == null ? null : db.Payments.Where(payment => payment.Id == item.PaymentId).Select(payment => payment.PaymentNo).FirstOrDefault(),
            item.MismatchReason == null ? null : item.MismatchReason.ToString(), item.ReconciliationStatus == null ? null : item.ReconciliationStatus.ToString(),
            item.ResolvedBy, item.ResolvedAt, item.ResolutionNote)).ToArrayAsync(ct);
        return new(items, page, pageSize, totalCount, pendingCount);
    }

    public async Task<PaymentReconciliationItemResponse> ResolveReconciliationAsync(Guid id, ResolvePaymentReconciliationRequest request, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Reason) || request.Reason.Trim().Length > 500) throw new BadRequestException("Vui lòng nhập lý do đối soát (tối đa 500 ký tự).");
        if (!Enum.IsDefined(request.Action)) throw new BadRequestException("Thao tác đối soát không hợp lệ.");
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        var evt = await (db.Database.IsRelational()
            ? db.PaymentWebhookEvents.FromSqlInterpolated($"SELECT * FROM payment_webhook_events WHERE \"Id\" = {id} FOR UPDATE")
            : db.PaymentWebhookEvents).FirstOrDefaultAsync(item => item.Id == id, ct)
            ?? throw new NotFoundException("Không tìm thấy sự kiện đối soát.");
        if (evt.ReconciliationStatus != PaymentReconciliationStatus.PENDING) throw new ConflictException("Sự kiện này đã được xử lý.");
        if (request.Action == PaymentReconciliationAction.APPROVE_AND_SETTLE)
        {
            var paymentId = request.TargetPaymentId ?? evt.PaymentId ?? throw new BadRequestException("Chọn giao dịch cần tất toán.");
            var candidate = await db.Payments.AsNoTracking().FirstOrDefaultAsync(item => item.Id == paymentId, ct)
                ?? throw new NotFoundException("Không tìm thấy giao dịch thanh toán.");
            if (candidate.SaleInvoiceId is not Guid sourceId) throw new ConflictException("Chứng từ nguồn không hỗ trợ tất toán.");
            var invoice = await SaleInvoiceHelper.LockSaleInvoiceAsync(db, sourceId, ct);
            if (invoice?.Status != SaleInvoiceStatus.DRAFT) throw new ConflictException("Chứng từ không còn ở trạng thái có thể thanh toán.");
            var payment = await LockPaymentAsync(paymentId, ct);
            if (payment.Method != PaymentMethod.BANK_TRANSFER || payment.Direction != PaymentDirection.IN) throw new ConflictException("Chỉ có thể tất toán giao dịch thu chuyển khoản.");
            if (payment.Status is not (PaymentStatus.PENDING or PaymentStatus.EXPIRED)) throw new ConflictException("Giao dịch không ở trạng thái có thể tất toán.");
            if (await ValidateSettlementSourceAsync(invoice, payment.Amount, ct) is not null)
                throw new ConflictException("Chứng từ không còn ở trạng thái có thể thanh toán.");
            payment.Status = PaymentStatus.SUCCEEDED;
            payment.BankReference = evt.BankReference;
            payment.PaidAt = clock.GetUtcNow().UtcDateTime;
            evt.PaymentId = payment.Id;
            await db.SaveChangesAsync(ct);
            if (payment.SaleInvoiceId is Guid saleInvoiceId)
            {
                var auditActor = ResolveActorId();
                await sales.FinalizeSaleWithPaymentInCurrentContextAsync(saleInvoiceId, new()
                {
                    IdempotencyKey = $"reconcile-{evt.Id:N}"[..Math.Min(80, $"reconcile-{evt.Id:N}".Length)],
                    Method = PaymentMethod.BANK_TRANSFER,
                    PaymentId = payment.Id
                }, new AuditLogContext(auditActor, httpContext.HttpContext?.Connection.RemoteIpAddress), ct);
            }
        }
        evt.ReconciliationStatus = request.Action == PaymentReconciliationAction.IGNORE ? PaymentReconciliationStatus.IGNORED : PaymentReconciliationStatus.RESOLVED;
        evt.ResolvedBy = ResolveActorId(); evt.ResolvedAt = clock.GetUtcNow().UtcDateTime; evt.ResolutionNote = request.Reason.Trim();
        await db.SaveChangesAsync(ct);
        await AddAuditAsync("PAYMENT_RECONCILIATION_RESOLVED", evt.Id, new { Action = request.Action.ToString(), evt.ResolutionNote, evt.PaymentId }, request.Reason.Trim(), evt.ResolvedBy, ct);
        if (transaction is not null) await transaction.CommitAsync(ct);
        return new(evt.Id, evt.Provider, evt.ExternalEventId, evt.ReceivedAt, evt.Amount, evt.AccountNo, evt.BankReference, evt.TransferContent,
            evt.PayOsOrderCode, evt.PayOsPaymentLinkId,
            evt.PaymentId, await db.Payments.Where(item => item.Id == evt.PaymentId).Select(item => item.PaymentNo).FirstOrDefaultAsync(ct),
            evt.MismatchReason?.ToString(), evt.ReconciliationStatus?.ToString(), evt.ResolvedBy, evt.ResolvedAt, evt.ResolutionNote);
    }

    private async Task LockEventKeyAsync(string key, CancellationToken ct)
    {
        if (db.Database.IsRelational())
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);
    }

    private async Task<PaymentModel> LockPaymentAsync(Guid id, CancellationToken ct)
        => await (db.Database.IsRelational()
            ? db.Payments.FromSqlInterpolated($"SELECT * FROM payments WHERE \"Id\" = {id} FOR UPDATE")
            : db.Payments).FirstOrDefaultAsync(item => item.Id == id, ct)
            ?? throw new NotFoundException($"Không tìm thấy giao dịch '{id}'.");

    private async Task<PaymentDetailResponse> BuildDetailAsync(PaymentModel payment, CancellationToken ct)
    {
        PaymentSourceSummaryDto? summary = null;
        if (payment.SaleInvoiceId is Guid invoiceId)
        {
            var invoice = await db.SaleInvoices.AsNoTracking().FirstOrDefaultAsync(item => item.Id == invoiceId, ct);
            if (invoice is not null)
            {
                var lines = await (from line in db.SaleInvoiceLines.AsNoTracking()
                                   join copy in db.BookCopies.AsNoTracking() on line.CopyId equals copy.Id
                                   join edition in db.Editions.AsNoTracking() on copy.EditionId equals edition.Id
                                   join title in db.Titles.AsNoTracking() on edition.TitleId equals title.Id
                                   where line.InvoiceId == invoiceId && line.Status == SaleInvoiceLineStatus.ACTIVE
                                   select new PaymentSourceLineDto(line.Id, copy.CopyBarcode, title.Name, line.ListPrice, line.DiscountPct, line.DiscountAmount, line.FinalPrice)).ToListAsync(ct);
                var customer = invoice.CustomerId.HasValue ? await db.Customers.AsNoTracking().Where(item => item.Id == invoice.CustomerId).Select(item => new { item.FullName, Tier = item.MembershipTier.Name.ToString() }).FirstOrDefaultAsync(ct) : null;
                summary = new(PaymentType.SALE, invoice.Id, invoice.InvoiceNo, invoice.Status.ToString(), customer?.FullName, customer?.Tier,
                    invoice.Subtotal, invoice.DiscountTotal, invoice.TotalPayable, lines, invoice.CustomerId);
            }
        }
        else summary = await BuildNonSaleSummaryAsync(payment, ct);
        var issue = await db.PaymentWebhookEvents.Where(item => item.PaymentId == payment.Id && item.ReconciliationStatus == PaymentReconciliationStatus.PENDING)
            .OrderByDescending(item => item.ReceivedAt).Select(item => item.MismatchReason.ToString()).FirstOrDefaultAsync(ct);
        return new(payment.Id, payment.PaymentNo, payment.IdempotencyKey, payment.Direction, payment.PaymentType, payment.Method,
            payment.Status, payment.Amount, payment.CashReceived, Math.Max(0, (payment.CashReceived ?? payment.Amount) - payment.Amount),
            payment.CashSessionId, payment.SaleInvoiceId, payment.RentalSlipId, payment.ReturnId, payment.StockReceiptId,
            payment.WorkRecordId, payment.PayOsOrderCode, payment.PayOsPaymentLinkId, payment.CheckoutUrl, payment.PayOsExpiresAt,
            payment.BankReference, payment.CreatedAt, payment.PaidAt, payment.Status == PaymentStatus.EXPIRED ||
                payment.Status == PaymentStatus.PENDING && payment.PayOsExpiresAt <= clock.GetUtcNow().UtcDateTime,
            issue is not null, issue, summary);
    }

    private async Task<PaymentSourceSummaryDto?> BuildNonSaleSummaryAsync(PaymentModel payment, CancellationToken ct)
    {
        var source = payment.PaymentType switch
        {
            PaymentType.RENTAL_DEPOSIT => await (from slip in db.RentalSlips.AsNoTracking()
                join customer in db.Customers on slip.CustomerId equals customer.Id
                where slip.Id == payment.RentalSlipId
                select new SourceHeader(slip.Id, slip.SlipNo, slip.Status.ToString(), customer.FullName, customer.MembershipTier.Name.ToString())).FirstOrDefaultAsync(ct),
            PaymentType.RETURN_CHARGE or PaymentType.DEPOSIT_REFUND => await (from receipt in db.Returns.AsNoTracking()
                join slip in db.RentalSlips on receipt.SlipId equals slip.Id
                join customer in db.Customers on slip.CustomerId equals customer.Id
                where receipt.Id == payment.ReturnId
                select new SourceHeader(receipt.Id, receipt.ReturnNo, receipt.Status.ToString(), customer.FullName, customer.MembershipTier.Name.ToString())).FirstOrDefaultAsync(ct),
            PaymentType.BUYBACK => await db.StockReceipts.AsNoTracking().Where(row => row.Id == payment.StockReceiptId)
                .Select(row => new SourceHeader(row.Id, row.Code, row.Status.ToString())).FirstOrDefaultAsync(ct),
            PaymentType.PAYROLL => await db.EmployeeWorkRecords.AsNoTracking().Where(row => row.Id == payment.WorkRecordId)
                .Select(row => new SourceHeader(row.Id, null, row.PaymentStatus.ToString())).FirstOrDefaultAsync(ct),
            _ => null
        };
        if (payment.PaymentType == PaymentType.RENTAL_DEPOSIT && payment.RentalSlipId is Guid slipId)
        {
            var rentalLines = await (from line in db.RentalLines.AsNoTracking()
                                     join copy in db.BookCopies.AsNoTracking() on line.CopyId equals copy.Id
                                     join edition in db.Editions.AsNoTracking() on copy.EditionId equals edition.Id
                                     join title in db.Titles.AsNoTracking() on edition.TitleId equals title.Id
                                     where line.SlipId == slipId
                                     select new PaymentSourceLineDto(line.Id, copy.CopyBarcode, title.Name, line.DepositAmount, 0m, 0L, line.DepositAmount)).ToListAsync(ct);
            return source is null ? null : new(payment.PaymentType, source.Id, source.Code, source.Status,
                source.CustomerName, source.CustomerTier, payment.Amount, 0, payment.Amount, rentalLines);
        }
        return source is null ? null : new(payment.PaymentType, source.Id, source.Code, source.Status,
            source.CustomerName, source.CustomerTier, payment.Amount, 0, payment.Amount, []);
    }

    private sealed record SourceHeader(Guid Id, string? Code, string Status, string? CustomerName = null, string? CustomerTier = null);

    private static PayOsLinkResponse BuildPayOsLinkResponse(PaymentModel payment, short expireMinutes)
        => new(payment.Id, payment.PaymentNo, payment.Status, payment.Amount, payment.PayOsOrderCode!.Value,
            payment.PayOsPaymentLinkId!, payment.CheckoutUrl!, payment.PayOsExpiresAt!.Value, expireMinutes);

    internal static PayOsCredentials? GetPayOsCredentials(PayOsRuntimeConfig config)
        => SystemSettingsService.IsConfiguredPayOsCredential(config.ClientId)
            && SystemSettingsService.IsConfiguredPayOsCredential(config.ApiKey)
            && SystemSettingsService.IsConfiguredPayOsCredential(config.ChecksumKey)
            ? new(config.ClientId, config.ApiKey, config.ChecksumKey) : null;

    internal static async Task<bool> TryCancelPayOsLinkAsync(IPayOsClient client, PayOsCredentials credentials,
        string linkId, string reason, CancellationToken ct)
    {
        try
        {
            return await client.CancelPaymentLinkAsync(credentials, linkId, reason, ct);
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            return false;
        }
    }

    private string BuildPayOsRedirectUrl(string? requested, string? configured, Guid paymentId, string result)
    {
        var cookieSettings = configuration.GetSection(AuthCookieSettings.SectionName).Get<AuthCookieSettings>() ?? new();
        var emailFrontend = configuration["Email:FrontendBaseUrl"];
        var origin = httpContext.HttpContext?.Request.Headers.Origin.ToString();
        bool IsAllowed(Uri uri) => cookieSettings.IsAllowedOrigin(uri.GetLeftPart(UriPartial.Authority)) ||
            IsHttpUrl(emailFrontend, out var frontend) && Uri.Compare(uri, frontend,
                UriComponents.SchemeAndServer, UriFormat.SafeUnescaped, StringComparison.OrdinalIgnoreCase) == 0;

        Uri? destination;
        if (requested is not null)
        {
            if (!IsHttpUrl(requested, out var requestedUri) || !IsAllowed(requestedUri))
                throw new BadRequestException("Địa chỉ quay về từ PayOS không được phép.");
            destination = requestedUri;
        }
        else if (IsHttpUrl(configured, out var stored) && IsAllowed(stored)) destination = stored;
        else if (IsHttpUrl(origin, out var caller) && IsAllowed(caller)) destination = new Uri(caller, "/pos");
        else if (IsHttpUrl(emailFrontend, out var frontend)) destination = new Uri(frontend, "/pos");
        else if (IsHttpUrl(cookieSettings.AllowedOrigins.FirstOrDefault(), out var fallback)) destination = new Uri(fallback, "/pos");
        else throw PayOsUnavailable("Chưa cấu hình địa chỉ quay về từ PayOS.");

        var query = QueryHelpers.ParseQuery(destination.Query);
        query["paymentId"] = paymentId.ToString();
        query["payosResult"] = result;
        return new UriBuilder(destination) { Query = QueryString.Create(query).Value }.Uri.AbsoluteUri;
    }

    private static bool IsHttpUrl(string? value, [NotNullWhen(true)] out Uri? uri)
        => Uri.TryCreate(value, UriKind.Absolute, out uri) && uri.Scheme is "http" or "https" && uri.UserInfo.Length == 0;

    private static ServiceUnavailableException PayOsUnavailable(string message) => new(message, new InvalidOperationException());

    private static string? BoundTransferContent(string? text)
    {
        var trimmed = text?.Trim();
        if (string.IsNullOrEmpty(trimmed)) return null;
        return trimmed.Length <= 500 ? trimmed : trimmed[..(char.IsHighSurrogate(trimmed[499]) ? 499 : 500)];
    }
    private Guid ResolveActorId() => Guid.TryParse(
        httpContext.HttpContext?.User.FindFirstValue(JwtRegisteredClaimNames.Sub)
        ?? httpContext.HttpContext?.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;
    private Task<AuditLogModel> AddAuditAsync(string action, Guid entityId, object after, string reason, Guid? actorId, CancellationToken ct)
        => auditLogs.CreateAuditLogEntryAsync(new(action, "Payment", entityId, null, after, reason,
            new(actorId, httpContext.HttpContext?.Connection.RemoteIpAddress)), ct);
}
