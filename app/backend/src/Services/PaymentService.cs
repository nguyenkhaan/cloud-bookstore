using System.Security.Claims;
using System.IdentityModel.Tokens.Jwt;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.PaymentDto;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services;

public sealed class PaymentService(AppDbContext db, SystemSettingsService settings, TimeProvider clock,
    IHttpContextAccessor httpContext, SaleService sales, AuditLogService auditLogs)
{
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
            await sales.FinalizeSaleWithPaymentInCurrentContextAsync(invoice.Id, new()
            {
                IdempotencyKey = key,
                Method = PaymentMethod.CASH,
                CashReceived = request.CashReceived
            }, new AuditLogContext(actorId, httpContext.HttpContext?.Connection.RemoteIpAddress), ct);
            var cashPayment = await db.Payments.SingleAsync(payment => payment.IdempotencyKey == key, ct);
            if (transaction is not null) await transaction.CommitAsync(ct);
            return (await BuildDetailAsync(cashPayment, ct), true);
        }

        if (request.Direction != PaymentDirection.IN) throw new BadRequestException("VietQR chỉ hỗ trợ thanh toán tiền vào.");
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
        var cashIn = await db.Payments.Where(payment => payment.CashSessionId == session.Id && payment.Method == PaymentMethod.CASH && payment.Direction == PaymentDirection.IN && payment.Status == PaymentStatus.SUCCEEDED).SumAsync(payment => (long?)payment.Amount, ct) ?? 0;
        var cashOut = await db.Payments.Where(payment => payment.CashSessionId == session.Id && payment.Method == PaymentMethod.CASH && payment.Direction == PaymentDirection.OUT && payment.Status == PaymentStatus.SUCCEEDED).SumAsync(payment => (long?)payment.Amount, ct) ?? 0;
        var balance = session.OpeningBalance + cashIn - cashOut;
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

    public async Task<PaymentDetailResponse> GetPaymentByIdAsync(Guid id, CancellationToken ct)
    {
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        var payment = await LockPaymentAsync(id, ct);
        if (payment.Status == PaymentStatus.PENDING && (payment.QrExpiresAt <= clock.GetUtcNow().UtcDateTime
            || payment.QrReference is not null && !HasBeneficiarySnapshot(payment)))
        {
            payment.Status = PaymentStatus.EXPIRED;
            await db.SaveChangesAsync(ct);
        }
        if (transaction is not null) await transaction.CommitAsync(ct);
        return await BuildDetailAsync(payment, ct);
    }

    public async Task<VietQrResponse> GenerateVietQrAsync(Guid id, GenerateVietQrRequest request, CancellationToken ct)
    {
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        var source = await db.Payments.AsNoTracking().FirstOrDefaultAsync(item => item.Id == id, ct)
            ?? throw new NotFoundException($"Không tìm thấy giao dịch '{id}'.");
        if (source.SaleInvoiceId is Guid invoiceId)
        {
            var invoice = await SaleInvoiceHelper.LockSaleInvoiceAsync(db, invoiceId, ct);
            if (invoice?.Status != SaleInvoiceStatus.DRAFT) throw new ConflictException("Chứng từ không còn ở trạng thái có thể thanh toán.");
            if (source.Method == PaymentMethod.BANK_TRANSFER && source.Amount != invoice.TotalPayable)
                throw new ConflictException("Tổng hóa đơn đã thay đổi, vui lòng tạo giao dịch thanh toán mới.");
        }
        var payment = await LockPaymentAsync(id, ct);
        if (payment.Method != PaymentMethod.BANK_TRANSFER || payment.Direction != PaymentDirection.IN)
            throw new BadRequestException("VietQR chỉ dùng cho giao dịch chuyển khoản tiền vào.");
        if (payment.Status is not (PaymentStatus.PENDING or PaymentStatus.EXPIRED))
            throw new ConflictException("Không thể tạo mã QR cho giao dịch đã hoàn tất hoặc đã hủy.");
        var config = await settings.GetVietQrConfigInternalAsync(ct);
        var now = clock.GetUtcNow().UtcDateTime;
        if (!request.ForceRegenerate && payment.Status == PaymentStatus.PENDING && payment.QrExpiresAt > now && BuildIssuedQr(payment) is { } issued)
            return BuildQrResponse(payment, config, issued);
        EnsureConfigured(config);
        var reference = $"CB{now:yyMMdd}{Guid.NewGuid():N}"[..16].ToUpperInvariant();
        var details = VietQrPayloadBuilder.Build(config.BankName, config.AccountNo, config.AccountHolder, payment.Amount, reference);
        payment.QrReference = reference;
        payment.QrBankName = details.BankName;
        payment.QrBankBin = details.BankBin;
        payment.QrAccountNo = details.AccountNo;
        payment.QrAccountHolder = details.AccountHolder;
        var expiresAt = now.AddMinutes(Math.Clamp(config.ExpireMinutes, (short)5, (short)60));
        payment.QrExpiresAt = new DateTime(expiresAt.Ticks - expiresAt.Ticks % TimeSpan.TicksPerMicrosecond, DateTimeKind.Utc);
        payment.Status = PaymentStatus.PENDING;
        await db.SaveChangesAsync(ct);
        await AddAuditAsync("PAYMENT_VIETQR_GENERATED", payment.Id, new { payment.PaymentNo, payment.Amount, reference }, "Tạo mã VietQR", ResolveActorId(), ct);
        if (transaction is not null) await transaction.CommitAsync(ct);
        return BuildQrResponse(payment, config, details);
    }

    public async Task<PaymentWebhookAckResponse> ProcessWebhookAsync(string provider, PaymentWebhookRequest request, CancellationToken ct)
    {
        provider = provider.ToLowerInvariant();
        if (provider is not ("sepay" or "casso" or "generic")) throw new BadRequestException("Nhà cung cấp webhook không được hỗ trợ.");
        if (string.IsNullOrWhiteSpace(request.ExternalEventId) || request.ExternalEventId.Length > 120 || request.AccountNo?.Length > 80 || request.BankReference?.Length > 80)
            throw new BadRequestException("Thông tin định danh webhook không hợp lệ.");
        db.ChangeTracker.Clear();
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        await LockEventKeyAsync($"webhook:{provider}:{request.ExternalEventId}", ct);
        var duplicate = await db.PaymentWebhookEvents.FirstOrDefaultAsync(item => item.Provider == provider && item.ExternalEventId == request.ExternalEventId, ct);
        if (duplicate is not null) return new(duplicate.Id, provider, duplicate.ExternalEventId, "DUPLICATE", duplicate.MismatchReason?.ToString(), true, duplicate.PaymentId, null);
        var inbound = string.Equals(request.TransferType, "in", StringComparison.OrdinalIgnoreCase);
        var reference = ExtractReference(request.Reference);
        PaymentModel? payment = null;
        PaymentWebhookMismatchReason? mismatch = null;
        var outcome = PaymentWebhookOutcome.MATCHED;
        if (!inbound || request.Amount <= 0) outcome = PaymentWebhookOutcome.IGNORED_OUTBOUND;
        else
        {
            var candidate = reference is null ? null : await db.Payments.AsNoTracking().FirstOrDefaultAsync(item => item.QrReference == reference, ct);
            SaleInvoiceModel? invoice = null;
            if (candidate?.SaleInvoiceId is Guid sourceId) invoice = await SaleInvoiceHelper.LockSaleInvoiceAsync(db, sourceId, ct);
            if (candidate is not null) payment = await LockPaymentAsync(candidate.Id, ct);
            if (payment is null || payment.QrReference != reference) mismatch = PaymentWebhookMismatchReason.REFERENCE_NOT_FOUND;
            else if (payment.Status == PaymentStatus.CANCELLED || !HasBeneficiarySnapshot(payment)) mismatch = PaymentWebhookMismatchReason.INVALID_PAYMENT_STATE;
            else if (request.AccountNo is null || VietQrPayloadBuilder.AccountDigits(request.AccountNo) != payment.QrAccountNo) mismatch = PaymentWebhookMismatchReason.ACCOUNT_MISMATCH;
            else if (payment.Status == PaymentStatus.SUCCEEDED) mismatch = PaymentWebhookMismatchReason.ALREADY_SETTLED;
            else if (payment.Status == PaymentStatus.EXPIRED || payment.QrExpiresAt <= clock.GetUtcNow().UtcDateTime) mismatch = PaymentWebhookMismatchReason.EXPIRED_LATE;
            else if (payment.Status != PaymentStatus.PENDING || payment.Method != PaymentMethod.BANK_TRANSFER || payment.Direction != PaymentDirection.IN
                || payment.PaymentType != PaymentType.SALE || invoice?.Status != SaleInvoiceStatus.DRAFT) mismatch = PaymentWebhookMismatchReason.INVALID_PAYMENT_STATE;
            else if (request.Amount < payment.Amount) mismatch = PaymentWebhookMismatchReason.UNDERPAID;
            else if (request.Amount > payment.Amount) mismatch = PaymentWebhookMismatchReason.OVERPAID;
            else mismatch = await ValidateSettlementSourceAsync(invoice, payment.Amount, ct);
            if (mismatch.HasValue) outcome = PaymentWebhookOutcome.RECONCILIATION_REQUIRED;
        }
        var evt = new PaymentWebhookEventModel
        {
            Provider = provider, ExternalEventId = request.ExternalEventId, ProcessingOutcome = outcome,
            MismatchReason = mismatch, ReconciliationStatus = outcome == PaymentWebhookOutcome.RECONCILIATION_REQUIRED ? PaymentReconciliationStatus.PENDING : null,
            PaymentId = payment?.Id, Amount = request.Amount, AccountNo = request.AccountNo, BankReference = request.BankReference,
            TransferContent = BoundTransferContent(request.Reference), ExtractedQrReference = reference,
            ReceivedAt = clock.GetUtcNow().UtcDateTime
        };
        db.PaymentWebhookEvents.Add(evt);
        if (outcome == PaymentWebhookOutcome.MATCHED && payment is not null)
        {
            payment.Status = PaymentStatus.SUCCEEDED;
            payment.BankReference = request.BankReference;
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
        await AddAuditAsync("PAYMENT_WEBHOOK_RECEIVED", evt.Id, new { Provider = provider, evt.ExternalEventId, Outcome = outcome.ToString(), Mismatch = mismatch?.ToString() }, "Xử lý webhook thanh toán", null, ct);
        if (transaction is not null) await transaction.CommitAsync(ct);
        return new(evt.Id, provider, evt.ExternalEventId, outcome.ToString(), mismatch?.ToString(), false, payment?.Id, payment?.Status.ToString());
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
            item.Id, item.Provider, item.ExternalEventId, item.ReceivedAt, item.Amount, item.AccountNo, item.BankReference, item.TransferContent, item.ExtractedQrReference,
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
        return new(evt.Id, evt.Provider, evt.ExternalEventId, evt.ReceivedAt, evt.Amount, evt.AccountNo, evt.BankReference, evt.TransferContent, evt.ExtractedQrReference,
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
        var qr = BuildIssuedQr(payment);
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
                    invoice.Subtotal, invoice.DiscountTotal, invoice.TotalPayable, lines);
            }
        }
        else summary = await BuildNonSaleSummaryAsync(payment, ct);
        var issue = await db.PaymentWebhookEvents.Where(item => item.PaymentId == payment.Id && item.ReconciliationStatus == PaymentReconciliationStatus.PENDING)
            .OrderByDescending(item => item.ReceivedAt).Select(item => item.MismatchReason.ToString()).FirstOrDefaultAsync(ct);
        return new(payment.Id, payment.PaymentNo, payment.IdempotencyKey, payment.Direction, payment.PaymentType, payment.Method,
            payment.Status, payment.Amount, payment.CashReceived, Math.Max(0, (payment.CashReceived ?? payment.Amount) - payment.Amount),
            payment.CashSessionId, payment.SaleInvoiceId, payment.RentalSlipId, payment.ReturnId, payment.StockReceiptId,
            payment.WorkRecordId, payment.QrReference, qr?.Payload, qr?.QuickLink, payment.QrExpiresAt,
            qr?.BankName, qr?.BankBin, qr?.AccountNo, qr?.AccountHolder,
            payment.BankReference, payment.CreatedAt, payment.PaidAt, payment.Status == PaymentStatus.EXPIRED || payment.QrExpiresAt <= clock.GetUtcNow().UtcDateTime,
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
        return source is null ? null : new(payment.PaymentType, source.Id, source.Code, source.Status,
            source.CustomerName, source.CustomerTier, payment.Amount, 0, payment.Amount, []);
    }

    private sealed record SourceHeader(Guid Id, string? Code, string Status, string? CustomerName = null, string? CustomerTier = null);

    private static VietQrResponse BuildQrResponse(PaymentModel payment, VietQrIntegrationDto config, VietQrDetails details)
    {
        return new(payment.Id, payment.PaymentNo, payment.Status, payment.Amount, payment.QrReference!, details.Payload,
            details.QuickLink, details.BankName, details.BankBin, details.AccountNo, details.AccountHolder,
            payment.QrExpiresAt!.Value, (short)Math.Clamp(config.ExpireMinutes, (short)5, (short)60));
    }

    private static bool HasBeneficiarySnapshot(PaymentModel payment)
        => payment.QrBankName is not null && payment.QrBankBin is not null && payment.QrAccountNo is not null && payment.QrAccountHolder is not null;

    private static VietQrDetails? BuildIssuedQr(PaymentModel payment)
        => payment.QrReference is not null && HasBeneficiarySnapshot(payment)
            ? VietQrPayloadBuilder.BuildForBeneficiary(payment.QrBankName!, payment.QrBankBin!, payment.QrAccountNo!, payment.QrAccountHolder!, payment.Amount, payment.QrReference)
            : null;

    private static string? ExtractReference(string? text)
    {
        var match = System.Text.RegularExpressions.Regex.Match(text ?? string.Empty, "CB[0-9]{6}[A-Z0-9]{8}",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);
        return match.Success ? match.Value.ToUpperInvariant() : null;
    }

    private static string? BoundTransferContent(string? text)
    {
        var trimmed = text?.Trim();
        if (string.IsNullOrEmpty(trimmed)) return null;
        return trimmed.Length <= 500 ? trimmed : trimmed[..(char.IsHighSurrogate(trimmed[499]) ? 499 : 500)];
    }
    private static void EnsureConfigured(VietQrIntegrationDto config)
    {
        if (config.Status.Contains("DEMO", StringComparison.OrdinalIgnoreCase) || config.BankName.Length > 120
            || config.BankName.Contains("DEMO", StringComparison.OrdinalIgnoreCase) || config.AccountNo.Contains("DEMO", StringComparison.OrdinalIgnoreCase))
            throw new ServiceUnavailableException("Cấu hình VietQR chưa sẵn sàng.", new InvalidOperationException());
        _ = VietQrPayloadBuilder.ResolveBankBin(config.BankName); _ = VietQrPayloadBuilder.NormalizeAccountNo(config.AccountNo);
    }
    private Guid ResolveActorId() => Guid.TryParse(
        httpContext.HttpContext?.User.FindFirstValue(JwtRegisteredClaimNames.Sub)
        ?? httpContext.HttpContext?.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;
    private Task<AuditLogModel> AddAuditAsync(string action, Guid entityId, object after, string reason, Guid? actorId, CancellationToken ct)
        => auditLogs.CreateAuditLogEntryAsync(new(action, "Payment", entityId, null, after, reason,
            new(actorId, httpContext.HttpContext?.Connection.RemoteIpAddress)), ct);
}
