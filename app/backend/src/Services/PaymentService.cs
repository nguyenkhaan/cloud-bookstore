using System.Security.Claims;
using System.IdentityModel.Tokens.Jwt;
using System.Text.Json;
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
    IHttpContextAccessor httpContext, SaleService sales)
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
        if (payment.Status == PaymentStatus.PENDING && payment.QrExpiresAt <= clock.GetUtcNow().UtcDateTime)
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
        }
        var payment = await LockPaymentAsync(id, ct);
        if (payment.Method != PaymentMethod.BANK_TRANSFER || payment.Direction != PaymentDirection.IN)
            throw new BadRequestException("VietQR chỉ dùng cho giao dịch chuyển khoản tiền vào.");
        if (payment.Status is PaymentStatus.SUCCEEDED or PaymentStatus.CANCELLED)
            throw new ConflictException("Không thể tạo mã QR cho giao dịch đã hoàn tất hoặc đã hủy.");
        var config = await settings.GetVietQrConfigInternalAsync(ct);
        EnsureConfigured(config);
        var now = clock.GetUtcNow().UtcDateTime;
        if (!request.ForceRegenerate && payment.QrReference is not null && payment.QrExpiresAt > now)
            return BuildQrResponse(payment, config);
        var reference = $"CB{now:yyMMdd}{Guid.NewGuid():N}"[..16].ToUpperInvariant();
        var details = VietQrPayloadBuilder.Build(config.BankName, config.AccountNo, config.AccountHolder, payment.Amount, reference);
        payment.QrReference = reference;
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
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        await LockEventKeyAsync($"webhook:{provider}:{request.ExternalEventId}", ct);
        var duplicate = await db.PaymentWebhookEvents.FirstOrDefaultAsync(item => item.Provider == provider && item.ExternalEventId == request.ExternalEventId, ct);
        if (duplicate is not null) return new(duplicate.Id, provider, duplicate.ExternalEventId, "DUPLICATE", duplicate.MismatchReason?.ToString(), true, duplicate.PaymentId, null);
        var config = await settings.GetVietQrConfigInternalAsync(ct);
        EnsureWebhookConfigured(config);
        var inbound = string.IsNullOrWhiteSpace(request.TransferType) || request.TransferType.Equals("in", StringComparison.OrdinalIgnoreCase) || request.TransferType.Equals("credit", StringComparison.OrdinalIgnoreCase);
        PaymentModel? payment = null;
        PaymentWebhookMismatchReason? mismatch = null;
        var outcome = PaymentWebhookOutcome.MATCHED;
        if (!inbound || request.Amount <= 0) outcome = PaymentWebhookOutcome.IGNORED_OUTBOUND;
        else
        {
            var reference = ExtractReference(request.Reference);
            var candidate = await db.Payments.AsNoTracking().FirstOrDefaultAsync(item => item.QrReference == reference, ct);
            SaleInvoiceModel? invoice = null;
            if (candidate?.SaleInvoiceId is Guid sourceId) invoice = await SaleInvoiceHelper.LockSaleInvoiceAsync(db, sourceId, ct);
            if (candidate is not null) payment = await LockPaymentAsync(candidate.Id, ct);
            if (payment is null || payment.QrReference != reference) mismatch = PaymentWebhookMismatchReason.REFERENCE_NOT_FOUND;
            else if (string.IsNullOrWhiteSpace(request.AccountNo) || !string.Equals(request.AccountNo.Replace(" ", string.Empty), VietQrPayloadBuilder.NormalizeAccountNo(config.AccountNo), StringComparison.Ordinal)) mismatch = PaymentWebhookMismatchReason.ACCOUNT_MISMATCH;
            else if (payment.Status == PaymentStatus.SUCCEEDED) mismatch = PaymentWebhookMismatchReason.ALREADY_SETTLED;
            else if (payment.Status == PaymentStatus.EXPIRED || payment.QrExpiresAt < clock.GetUtcNow().UtcDateTime) mismatch = PaymentWebhookMismatchReason.EXPIRED_LATE;
            else if (payment.Status != PaymentStatus.PENDING || payment.Method != PaymentMethod.BANK_TRANSFER || payment.Direction != PaymentDirection.IN || invoice?.Status != SaleInvoiceStatus.DRAFT) mismatch = PaymentWebhookMismatchReason.INVALID_PAYMENT_STATE;
            else if (request.Amount < payment.Amount) mismatch = PaymentWebhookMismatchReason.UNDERPAID;
            else if (request.Amount > payment.Amount) mismatch = PaymentWebhookMismatchReason.OVERPAID;
            if (mismatch.HasValue) outcome = PaymentWebhookOutcome.RECONCILIATION_REQUIRED;
        }
        var evt = new PaymentWebhookEventModel
        {
            Provider = provider, ExternalEventId = request.ExternalEventId, ProcessingOutcome = outcome,
            MismatchReason = mismatch, ReconciliationStatus = outcome == PaymentWebhookOutcome.RECONCILIATION_REQUIRED ? PaymentReconciliationStatus.PENDING : null,
            PaymentId = payment?.Id, Amount = request.Amount, AccountNo = request.AccountNo, BankReference = request.BankReference,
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
                IdempotencyKey = $"webhook-{provider}-{request.ExternalEventId}"[..Math.Min(80, $"webhook-{provider}-{request.ExternalEventId}".Length)],
                Method = PaymentMethod.BANK_TRANSFER,
                PaymentId = payment.Id
            }, new AuditLogContext(null, httpContext.HttpContext?.Connection.RemoteIpAddress), ct);
        }
        await AddAuditAsync("PAYMENT_WEBHOOK_RECEIVED", evt.Id, new { Provider = provider, evt.ExternalEventId, Outcome = outcome.ToString(), Mismatch = mismatch?.ToString() }, "Xử lý webhook thanh toán", null, ct);
        if (transaction is not null) await transaction.CommitAsync(ct);
        return new(evt.Id, provider, evt.ExternalEventId, outcome.ToString(), mismatch?.ToString(), false, payment?.Id, payment?.Status.ToString());
    }

    public async Task<IReadOnlyList<PaymentReconciliationItemResponse>> GetReconciliationsAsync(string? status, CancellationToken ct)
    {
        var query = db.PaymentWebhookEvents.AsNoTracking().Where(item =>
            item.ReconciliationStatus == PaymentReconciliationStatus.PENDING ||
            item.ReconciliationStatus == PaymentReconciliationStatus.RESOLVED ||
            item.ReconciliationStatus == PaymentReconciliationStatus.IGNORED);
        if (Enum.TryParse<PaymentReconciliationStatus>(status, true, out var parsed)) query = query.Where(item => item.ReconciliationStatus == parsed);
        return await query.OrderByDescending(item => item.ReceivedAt).Select(item => new PaymentReconciliationItemResponse(
            item.Id, item.Provider, item.ExternalEventId, item.ReceivedAt, item.Amount, item.AccountNo, item.BankReference,
            item.PaymentId, item.PaymentId == null ? null : db.Payments.Where(payment => payment.Id == item.PaymentId).Select(payment => payment.PaymentNo).FirstOrDefault(),
            item.MismatchReason == null ? null : item.MismatchReason.ToString(), item.ReconciliationStatus == null ? null : item.ReconciliationStatus.ToString(),
            item.ResolvedBy, item.ResolvedAt, item.ResolutionNote)).Take(200).ToArrayAsync(ct);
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
        return new(evt.Id, evt.Provider, evt.ExternalEventId, evt.ReceivedAt, evt.Amount, evt.AccountNo, evt.BankReference,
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
        var config = await settings.GetVietQrConfigInternalAsync(ct);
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
        var hasIssue = await db.PaymentWebhookEvents.AnyAsync(item => item.PaymentId == payment.Id && item.ReconciliationStatus == PaymentReconciliationStatus.PENDING, ct);
        var issue = await db.PaymentWebhookEvents.Where(item => item.PaymentId == payment.Id && item.ReconciliationStatus == PaymentReconciliationStatus.PENDING)
            .Select(item => item.MismatchReason.ToString()).FirstOrDefaultAsync(ct);
        return new(payment.Id, payment.PaymentNo, payment.IdempotencyKey, payment.Direction, payment.PaymentType, payment.Method,
            payment.Status, payment.Amount, payment.CashReceived, Math.Max(0, (payment.CashReceived ?? payment.Amount) - payment.Amount),
            payment.CashSessionId, payment.SaleInvoiceId, payment.RentalSlipId, payment.ReturnId, payment.StockReceiptId,
            payment.WorkRecordId, payment.QrReference, payment.QrReference is null ? null : BuildPayload(payment, config),
            payment.QrReference is null ? null : BuildQuickLink(payment, config), payment.QrExpiresAt,
            payment.QrReference is null ? null : config.BankName, payment.QrReference is null ? null : VietQrPayloadBuilder.ResolveBankBin(config.BankName),
            payment.QrReference is null ? null : VietQrPayloadBuilder.NormalizeAccountNo(config.AccountNo), payment.QrReference is null ? null : config.AccountHolder,
            payment.BankReference, payment.CreatedAt, payment.PaidAt, payment.Status == PaymentStatus.EXPIRED || payment.QrExpiresAt <= clock.GetUtcNow().UtcDateTime,
            hasIssue, issue, summary);
    }

    private static VietQrResponse BuildQrResponse(PaymentModel payment, VietQrIntegrationDto config, VietQrDetails? details = null)
    {
        details ??= VietQrPayloadBuilder.Build(config.BankName, config.AccountNo, config.AccountHolder, payment.Amount, payment.QrReference!);
        return new(payment.Id, payment.PaymentNo, payment.Status, payment.Amount, payment.QrReference!, details.Payload,
            details.QuickLink, details.BankName, details.BankBin, details.AccountNo, details.AccountHolder,
            payment.QrExpiresAt!.Value, (short)Math.Clamp(config.ExpireMinutes, (short)5, (short)60));
    }

    private string BuildPayload(PaymentModel payment, VietQrIntegrationDto config) => VietQrPayloadBuilder.Build(config.BankName, config.AccountNo, config.AccountHolder, payment.Amount, payment.QrReference!).Payload;
    private string BuildQuickLink(PaymentModel payment, VietQrIntegrationDto config) => VietQrPayloadBuilder.Build(config.BankName, config.AccountNo, config.AccountHolder, payment.Amount, payment.QrReference!).QuickLink;
    private static string ExtractReference(string? text) => System.Text.RegularExpressions.Regex.Match(text ?? string.Empty, "CB\\d{6}[A-Z0-9]{8}", System.Text.RegularExpressions.RegexOptions.IgnoreCase).Value.ToUpperInvariant();
    private static void EnsureConfigured(VietQrIntegrationDto config)
    {
        if (config.Status.Contains("DEMO", StringComparison.OrdinalIgnoreCase) || config.BankName.Contains("DEMO", StringComparison.OrdinalIgnoreCase) || config.AccountNo.Contains("DEMO", StringComparison.OrdinalIgnoreCase))
            throw new ServiceUnavailableException("Cấu hình VietQR chưa sẵn sàng.", new InvalidOperationException());
        _ = VietQrPayloadBuilder.ResolveBankBin(config.BankName); _ = VietQrPayloadBuilder.NormalizeAccountNo(config.AccountNo);
    }
    private static void EnsureWebhookConfigured(VietQrIntegrationDto config)
    {
        if (string.IsNullOrWhiteSpace(config.ApiKey) && string.IsNullOrWhiteSpace(config.ChecksumSecret))
            throw new ServiceUnavailableException("Webhook secrets are not configured.", new InvalidOperationException());
    }
    private Guid ResolveActorId() => Guid.TryParse(
        httpContext.HttpContext?.User.FindFirstValue(JwtRegisteredClaimNames.Sub)
        ?? httpContext.HttpContext?.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;
    private async Task AddAuditAsync(string action, Guid entityId, object after, string reason, Guid? actorId, CancellationToken ct)
    {
        db.AuditLogs.Add(new AuditLogModel { ActorId = actorId, Action = action, EntityType = "Payment", EntityId = entityId,
            AfterData = JsonSerializer.Serialize(after), Reason = reason, OccurredAt = clock.GetUtcNow().UtcDateTime,
            IpAddress = httpContext.HttpContext?.Connection.RemoteIpAddress });
        await db.SaveChangesAsync(ct);
    }
}
