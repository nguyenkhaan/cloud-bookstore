using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.SaleDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Infrastructure.PayOs;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace backend.src.Services;

public class SaleService(
    AppDbContext dbContext,
    MembershipService membershipService,
    AuditLogService auditLogService,
    TimeProvider timeProvider,
    SystemSettingsService? settings = null,
    IPayOsClient? payOsClient = null)
{
    public const string SaleReversalSourceEntityType = "SaleInvoice";
    public const string SaleReversalRequestType = "HỦY_HÓA_ĐƠN_BÁN";
    public static readonly TimeSpan ReversalWindow = TimeSpan.FromHours(24);

    private sealed record QuoteCopyInfo(
        string CopyBarcode,
        string TitleName,
        string? VolumeLabel,
        long? SellingPrice);

    public async Task<PagedResult<SaleInvoiceSummaryResponse>> GetSalesAsync(
        SaleQuery query,
        CancellationToken cancellationToken = default)
    {
        var baseQuery = dbContext.SaleInvoices.AsNoTracking();

        if (query.Status.HasValue)
        {
            baseQuery = baseQuery.Where(s => s.Status == query.Status.Value);
        }

        if (query.CustomerId.HasValue)
        {
            baseQuery = baseQuery.Where(s => s.CustomerId == query.CustomerId.Value);
        }

        if (query.CreatedBy.HasValue)
        {
            baseQuery = baseQuery.Where(s => s.CreatedBy == query.CreatedBy.Value);
        }

        if (query.FromUtc.HasValue)
        {
            baseQuery = baseQuery.Where(s => s.CreatedAt >= query.FromUtc.Value);
        }

        if (query.ToUtc.HasValue)
        {
            baseQuery = baseQuery.Where(s => s.CreatedAt <= query.ToUtc.Value);
        }

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var term = query.Search.Trim().ToLower();
            var matchingCustomerIds = await dbContext.Customers.AsNoTracking()
                .Where(c => c.FullName.ToLower().Contains(term) || c.Phone.Contains(term))
                .Select(c => c.Id)
                .ToListAsync(cancellationToken);

            var matchingInvoiceIds = await (
                from l in dbContext.SaleInvoiceLines.AsNoTracking()
                join c in dbContext.BookCopies.AsNoTracking() on l.CopyId equals c.Id
                where c.CopyBarcode.ToLower().Contains(term)
                select l.InvoiceId)
                .Distinct()
                .ToListAsync(cancellationToken);

            baseQuery = baseQuery.Where(s =>
                (s.InvoiceNo != null && s.InvoiceNo.ToLower().Contains(term)) ||
                (s.CustomerId.HasValue && matchingCustomerIds.Contains(s.CustomerId.Value)) ||
                matchingInvoiceIds.Contains(s.Id));
        }

        var totalCount = await baseQuery.CountAsync(cancellationToken);
        var invoices = await baseQuery
            .OrderByDescending(s => s.CreatedAt)
            .Skip((query.Page - 1) * query.PageSize)
            .Take(query.PageSize)
            .ToListAsync(cancellationToken);

        if (invoices.Count == 0)
        {
            return new PagedResult<SaleInvoiceSummaryResponse>([], totalCount, query.Page, query.PageSize);
        }

        var invoiceIds = invoices.Select(i => i.Id).ToList();
        var customerIds = invoices.Where(i => i.CustomerId.HasValue).Select(i => i.CustomerId!.Value).Distinct().ToList();
        var creatorIds = invoices.Select(i => i.CreatedBy).Distinct().ToList();

        var customers = customerIds.Count == 0
            ? new Dictionary<Guid, (string FullName, string Phone)>()
            : await dbContext.Customers.AsNoTracking()
                .Where(c => customerIds.Contains(c.Id))
                .ToDictionaryAsync(c => c.Id, c => (c.FullName, c.Phone), cancellationToken);

        var creators = creatorIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await dbContext.Employees.AsNoTracking()
                .Where(e => creatorIds.Contains(e.Id))
                .ToDictionaryAsync(e => e.Id, e => e.FullName, cancellationToken);

        var lineStats = await dbContext.SaleInvoiceLines.AsNoTracking()
            .Where(l => invoiceIds.Contains(l.InvoiceId))
            .GroupBy(l => l.InvoiceId)
            .Select(g => new
            {
                InvoiceId = g.Key,
                Count = g.Count(),
                HasReversed = g.Any(l => l.Status == SaleInvoiceLineStatus.REVERSED)
            })
            .ToDictionaryAsync(x => x.InvoiceId, cancellationToken);

        var payments = await dbContext.Payments.AsNoTracking()
            .Where(p => p.SaleInvoiceId.HasValue && invoiceIds.Contains(p.SaleInvoiceId.Value) && p.Direction == PaymentDirection.IN && p.Status == PaymentStatus.SUCCEEDED)
            .OrderByDescending(p => p.PaidAt ?? p.CreatedAt)
            .Select(p => new { InvoiceId = p.SaleInvoiceId!.Value, p.Method })
            .ToListAsync(cancellationToken);
        var paymentByInvoice = payments
            .GroupBy(p => p.InvoiceId)
            .ToDictionary(g => g.Key, g => (PaymentMethod?)g.First().Method);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var items = invoices.Select(inv =>
        {
            (string FullName, string Phone) cust = default;
            var hasCust = inv.CustomerId.HasValue && customers.TryGetValue(inv.CustomerId.Value, out cust);
            lineStats.TryGetValue(inv.Id, out var ls);
            var hasReversed = ls?.HasReversed ?? false;
            var withinWindow = inv.Status == SaleInvoiceStatus.PAID &&
                               inv.PaidAt.HasValue &&
                               !hasReversed &&
                               (now - inv.PaidAt.Value) <= ReversalWindow;

            return new SaleInvoiceSummaryResponse(
                inv.Id,
                inv.InvoiceNo,
                inv.Status,
                inv.CashSessionId,
                inv.CustomerId,
                hasCust ? cust.FullName : null,
                hasCust ? cust.Phone : null,
                !inv.CustomerId.HasValue,
                inv.Subtotal,
                inv.DiscountTotal,
                inv.TotalPayable,
                ls?.Count ?? 0,
                paymentByInvoice.GetValueOrDefault(inv.Id),
                inv.CreatedBy,
                creators.GetValueOrDefault(inv.CreatedBy),
                inv.CreatedAt,
                inv.PaidAt,
                withinWindow,
                hasReversed);
        }).ToList();

        return new PagedResult<SaleInvoiceSummaryResponse>(items, totalCount, query.Page, query.PageSize);
    }

    public async Task<ApprovalRequestModel> RequestReversalAsync(
        Guid invoiceId,
        RequestSaleReversalRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(request.Reason))
        {
            throw new BadRequestException("Bắt buộc phải nhập lý do yêu cầu đảo hóa đơn bán.");
        }

        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);
        var now = timeProvider.GetUtcNow().UtcDateTime;

        var invoice = await dbContext.SaleInvoices.AsNoTracking()
            .FirstOrDefaultAsync(i => i.Id == invoiceId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy hóa đơn bán với ID '{invoiceId}'.");

        if (invoice.Status != SaleInvoiceStatus.PAID || !invoice.PaidAt.HasValue)
        {
            throw new ConflictException("Chỉ có thể yêu cầu đảo hóa đơn bán đã hoàn tất thanh toán (PAID).");
        }

        if ((now - invoice.PaidAt.Value) > ReversalWindow)
        {
            throw new ConflictException("Quá thời hạn 24 giờ kể từ lúc thanh toán nên không thể yêu cầu đảo hóa đơn bán (BR-SALE-005).");
        }

        var lines = await dbContext.SaleInvoiceLines.AsNoTracking()
            .Where(l => l.InvoiceId == invoiceId)
            .ToListAsync(cancellationToken);

        if (lines.Count == 0 || lines.All(l => l.Status == SaleInvoiceLineStatus.REVERSED))
        {
            throw new ConflictException("Hóa đơn này đã được đảo trước đó.");
        }

        var existingPending = await dbContext.ApprovalRequests.AsNoTracking()
            .AnyAsync(a =>
                a.SourceEntityType == SaleReversalSourceEntityType &&
                a.SourceEntityId == invoiceId &&
                a.Status == ApprovalStatus.PENDING_APPROVAL, cancellationToken);

        if (existingPending)
        {
            throw new ConflictException("Hóa đơn bán này đã có yêu cầu đảo đang chờ Admin phê duyệt.");
        }

        var refCode = invoice.InvoiceNo ?? invoice.Id.ToString("N")[..8].ToUpperInvariant();
        var approval = new ApprovalRequestModel
        {
            Id = Guid.NewGuid(),
            RequestType = SaleReversalRequestType,
            SourceEntityType = SaleReversalSourceEntityType,
            SourceEntityId = invoice.Id,
            ReferenceCode = refCode,
            TitleName = $"Đảo hóa đơn bán {refCode} ({lines.Count} bản)",
            Amount = invoice.TotalPayable,
            Reason = request.Reason.Trim(),
            Details = $"RefundMethod:{request.RefundMethod}",
            Status = ApprovalStatus.PENDING_APPROVAL,
            RequestedBy = actorId,
            RequestedAt = now
        };

        dbContext.ApprovalRequests.Add(approval);
        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "REVERSAL_CREATED",
                "DISPOSAL_REVERSAL_APPROVAL",
                approval.Id,
                null,
                new { approval.RequestType, approval.ReferenceCode, approval.Amount, RefundMethod = request.RefundMethod.ToString() },
                approval.Reason,
                effectiveAuditCtx),
            cancellationToken);

        return approval;
    }

    public async Task<SaleInvoiceDetailResponse> ExecuteReversalAsync(
        Guid invoiceId,
        PaymentMethod refundMethod,
        Guid adminActorId,
        string? reason,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);
        var now = timeProvider.GetUtcNow().UtcDateTime;

        var invoice = await dbContext.SaleInvoices
            .FirstOrDefaultAsync(i => i.Id == invoiceId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy hóa đơn bán với ID '{invoiceId}'.");

        if (invoice.Status != SaleInvoiceStatus.PAID)
        {
            throw new ConflictException($"Hóa đơn '{invoice.InvoiceNo}' không ở trạng thái PAID nên không thể đảo.");
        }

        var lines = await dbContext.SaleInvoiceLines
            .Where(l => l.InvoiceId == invoiceId)
            .ToListAsync(cancellationToken);

        var activeLines = lines.Where(l => l.Status == SaleInvoiceLineStatus.ACTIVE).ToList();
        if (activeLines.Count == 0)
        {
            throw new ConflictException($"Hóa đơn '{invoice.InvoiceNo}' đã được đảo toàn bộ trước đó.");
        }

        var copyIds = activeLines.Select(l => l.CopyId).ToList();
        var copies = await dbContext.BookCopies
            .Where(c => copyIds.Contains(c.Id))
            .ToListAsync(cancellationToken);

        CashSessionModel? openCashSession = null;
        if (refundMethod == PaymentMethod.CASH)
        {
            var latestOpen = await dbContext.CashSessions.AsNoTracking()
                .Where(s => s.Status == CashSessionStatus.OPEN)
                .OrderByDescending(s => s.OpenedAt)
                .FirstOrDefaultAsync(cancellationToken)
                ?? throw new ConflictException("Cần có ca két tiền mặt đang mở để hoàn tiền mặt khi đảo hóa đơn.");

            openCashSession = await CashSessionBalanceHelper.LockAsync(dbContext, latestOpen.Id, cancellationToken);
            if (openCashSession?.Status != CashSessionStatus.OPEN)
            {
                throw new ConflictException("Ca két tiền mặt không còn mở.");
            }

            var balance = await CashSessionBalanceHelper.CalculateAsync(dbContext, openCashSession, cancellationToken);
            CashSessionBalanceHelper.EnsureSufficientBalance(balance.TheoreticalBalance, invoice.TotalPayable);
        }

        foreach (var line in activeLines)
        {
            line.Status = SaleInvoiceLineStatus.REVERSED;
        }

        var restoredBarcodes = new List<string>(copies.Count);
        foreach (var copy in copies)
        {
            if (copy.Status == BookCopyStatus.SOLD)
            {
                copy.Status = BookCopyStatus.AVAILABLE;
                restoredBarcodes.Add(copy.CopyBarcode);
            }
        }

        var paymentCount = await dbContext.Payments.CountAsync(cancellationToken);
        var paymentNo = $"PAY-REV-{(paymentCount + 1):D5}";
        var reversalPayment = new PaymentModel
        {
            Id = Guid.NewGuid(),
            PaymentNo = paymentNo[..Math.Min(20, paymentNo.Length)],
            IdempotencyKey = $"sale-reversal-{invoice.Id:N}",
            Direction = PaymentDirection.OUT,
            PaymentType = PaymentType.SALE,
            Method = refundMethod,
            Amount = invoice.TotalPayable,
            Status = PaymentStatus.SUCCEEDED,
            CashSessionId = refundMethod == PaymentMethod.CASH ? openCashSession?.Id : null,
            SaleInvoiceId = invoice.Id,
            CreatedBy = adminActorId,
            CreatedAt = now,
            PaidAt = now
        };
        dbContext.Payments.Add(reversalPayment);

        MembershipTierName? newTierName = null;
        if (invoice.CustomerId.HasValue)
        {
            var customer = await dbContext.Customers.FirstOrDefaultAsync(c => c.Id == invoice.CustomerId.Value, cancellationToken);
            if (customer is not null)
            {
                customer.EligibleSpend = Math.Max(0L, customer.EligibleSpend - invoice.TotalPayable);
                var resolved = await membershipService.RecalculateCustomerTierAsync(customer.Id, saveChanges: false, cancellationToken);
                newTierName = resolved.Name;
            }
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "SALE_REVERSED",
                SaleInvoiceHelper.AuditEntityType,
                invoice.Id,
                new { invoice.InvoiceNo, Status = invoice.Status.ToString(), invoice.TotalPayable },
                new
                {
                    invoice.InvoiceNo,
                    ReversalPaymentNo = reversalPayment.PaymentNo,
                    RefundMethod = refundMethod.ToString(),
                    RefundAmount = invoice.TotalPayable,
                    RestoredBarcodes = restoredBarcodes,
                    CustomerNewTier = newTierName?.ToString()
                },
                string.IsNullOrWhiteSpace(reason) ? $"Đảo hóa đơn bán {invoice.InvoiceNo}" : reason.Trim(),
                new AuditLogContext(adminActorId, auditContext.IpAddress)),
            cancellationToken);

        if (transaction is not null) await transaction.CommitAsync(cancellationToken);

        return await SaleInvoiceHelper.BuildDetailResponseAsync(dbContext, invoice.Id, now, cancellationToken);
    }

    public async Task<SaleInvoiceDetailResponse> GetSaleByIdAsync(
        Guid id,
        CancellationToken cancellationToken = default)
        => await SaleInvoiceHelper.BuildDetailResponseAsync(
            dbContext,
            id,
            timeProvider.GetUtcNow().UtcDateTime,
            cancellationToken);

    public async Task<SaleInvoiceDetailResponse> CreateSaleAsync(
        CreateSaleRequest? request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var cashSession = await SaleInvoiceHelper.ResolveOpenCashSessionAsync(
            dbContext,
            request?.CashSessionId,
            cancellationToken);

        var (customer, tierName, discountPct) = await SaleInvoiceHelper.ResolveCustomerAndTierAsync(
            dbContext,
            request?.CustomerId,
            cancellationToken);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var invoice = new SaleInvoiceModel
        {
            Id = Guid.NewGuid(),
            InvoiceNo = null,
            CustomerId = customer?.Id,
            CashSessionId = cashSession.Id,
            Status = SaleInvoiceStatus.DRAFT,
            Subtotal = 0L,
            DiscountTotal = 0L,
            TotalPayable = 0L,
            CreatedBy = actorId,
            CreatedAt = now
        };

        dbContext.SaleInvoices.Add(invoice);
        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                SaleInvoiceHelper.ActionCreate,
                SaleInvoiceHelper.AuditEntityType,
                invoice.Id,
                null,
                new
                {
                    invoice.Id,
                    invoice.CashSessionId,
                    invoice.CustomerId,
                    AppliedTier = tierName.ToString(),
                    AppliedDiscountPct = discountPct,
                    Status = invoice.Status.ToString()
                },
                customer is null
                    ? "Tạo hóa đơn bán nháp cho khách vãng lai"
                    : $"Tạo hóa đơn bán nháp cho khách {customer.FullName} ({customer.Phone})",
                effectiveAuditCtx),
            cancellationToken);

        return await SaleInvoiceHelper.BuildDetailResponseAsync(dbContext, invoice.Id, now, cancellationToken);
    }

    public async Task<SaleInvoiceDetailResponse> UpdateSaleCustomerAsync(
        Guid id,
        UpdateSaleCustomerRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);
        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);

        var invoice = await SaleInvoiceHelper.LockSaleInvoiceAsync(dbContext, id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy hóa đơn bán với ID '{id}'.");

        if (invoice.Status != SaleInvoiceStatus.DRAFT)
        {
            throw new ConflictException(
                $"Chỉ có thể thay đổi khách hàng khi hóa đơn đang ở trạng thái DRAFT (trạng thái hiện tại: {invoice.Status}).");
        }

        var (customer, tierName, discountPct) = await SaleInvoiceHelper.ResolveCustomerAndTierAsync(
            dbContext,
            request.CustomerId,
            cancellationToken);

        var lines = await dbContext.SaleInvoiceLines
            .Where(l => l.InvoiceId == invoice.Id)
            .ToListAsync(cancellationToken);

        var beforeSnapshot = new
        {
            invoice.CustomerId,
            invoice.Subtotal,
            invoice.DiscountTotal,
            invoice.TotalPayable
        };

        invoice.CustomerId = customer?.Id;

        foreach (var line in lines.Where(l => l.Status == SaleInvoiceLineStatus.ACTIVE))
        {
            var (discountAmount, finalPrice) = SaleInvoiceHelper.CalculateLinePricing(line.ListPrice, discountPct);
            line.DiscountPct = discountPct;
            line.DiscountAmount = discountAmount;
            line.FinalPrice = finalPrice;
        }

        SaleInvoiceHelper.RecalculateInvoiceTotals(invoice, lines);
        var retiredLinks = await RetireDraftBankTransfersAsync(invoice.Id, cancellationToken);
        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                SaleInvoiceHelper.ActionUpdateCustomer,
                SaleInvoiceHelper.AuditEntityType,
                invoice.Id,
                beforeSnapshot,
                new
                {
                    invoice.CustomerId,
                    AppliedTier = tierName.ToString(),
                    AppliedDiscountPct = discountPct,
                    invoice.Subtotal,
                    invoice.DiscountTotal,
                    invoice.TotalPayable
                },
                customer is null
                    ? "Chuyển hóa đơn nháp sang khách vãng lai"
                    : $"Cập nhật khách hàng {customer.FullName} (hạng {tierName}, giảm {discountPct}%)",
                effectiveAuditCtx),
            cancellationToken);

        if (transaction is not null)
        {
            await transaction.CommitAsync(cancellationToken);
        }
        await TryCancelRetiredPayOsLinksAsync(retiredLinks);

        return await SaleInvoiceHelper.BuildDetailResponseAsync(dbContext, invoice.Id, now, cancellationToken);
    }

    public async Task<SaleInvoiceDetailResponse> AddSaleLineAsync(
        Guid id,
        AddSaleLineRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var normalizedBarcode = BookCopyValidator.NormalizeBarcode(request.CopyBarcode)
            ?? throw new BadRequestException("CopyBarcode không được để trống.");

        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);
        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);

        var invoice = await SaleInvoiceHelper.LockSaleInvoiceAsync(dbContext, id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy hóa đơn bán với ID '{id}'.");

        if (invoice.Status != SaleInvoiceStatus.DRAFT)
        {
            throw new ConflictException(
                $"Chỉ có thể thêm bản sách khi hóa đơn đang ở trạng thái DRAFT (trạng thái hiện tại: {invoice.Status}).");
        }

        var copy = await SaleInvoiceHelper.LockBookCopyByBarcodeAsync(dbContext, normalizedBarcode, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy bản sách với CopyBarcode '{normalizedBarcode}'.");

        var existingLines = await dbContext.SaleInvoiceLines
            .Where(l => l.InvoiceId == invoice.Id)
            .ToListAsync(cancellationToken);

        if (existingLines.Any(l => l.CopyId == copy.Id && l.Status == SaleInvoiceLineStatus.ACTIVE))
        {
            throw new ConflictException($"Bản sách '{copy.CopyBarcode}' đã được quét trong hóa đơn này.");
        }

        if (copy.Status != BookCopyStatus.AVAILABLE)
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' đang ở trạng thái {copy.Status}, không thể đưa vào giao dịch bán.");
        }

        if (copy.Availability == BookChannelAvailability.RENTAL_ONLY)
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' chỉ hỗ trợ kênh thuê (RENTAL_ONLY), không thể bán.");
        }

        if (copy.SellingPrice is not > 0)
        {
            throw new BadRequestException(
                $"Bản sách '{copy.CopyBarcode}' chưa được xác nhận giá bán hợp lệ.");
        }

        var hasActiveRental = await dbContext.RentalLines.AsNoTracking().AnyAsync(
            l => l.CopyId == copy.Id &&
                 (l.Status == RentalLineStatus.PENDING_DEPOSIT || l.Status == RentalLineStatus.RENTING),
            cancellationToken);
        if (hasActiveRental)
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' đang gắn với một phiếu thuê chưa kết thúc.");
        }

        var hasOtherActiveSale = await dbContext.SaleInvoiceLines.AsNoTracking().AnyAsync(
            l => l.CopyId == copy.Id && l.Status == SaleInvoiceLineStatus.ACTIVE,
            cancellationToken);
        if (hasOtherActiveSale)
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' đang được giữ trong một hóa đơn bán khác.");
        }

        var (_, _, discountPct) = await SaleInvoiceHelper.ResolveCustomerAndTierAsync(
            dbContext,
            invoice.CustomerId,
            cancellationToken);

        var listPrice = copy.SellingPrice.Value;
        var (discountAmount, finalPrice) = SaleInvoiceHelper.CalculateLinePricing(listPrice, discountPct);

        var line = new SaleInvoiceLineModel
        {
            Id = Guid.NewGuid(),
            InvoiceId = invoice.Id,
            CopyId = copy.Id,
            ListPrice = listPrice,
            DiscountPct = discountPct,
            DiscountAmount = discountAmount,
            FinalPrice = finalPrice,
            Status = SaleInvoiceLineStatus.ACTIVE
        };

        dbContext.SaleInvoiceLines.Add(line);
        existingLines.Add(line);
        SaleInvoiceHelper.RecalculateInvoiceTotals(invoice, existingLines);
        var retiredLinks = await RetireDraftBankTransfersAsync(invoice.Id, cancellationToken);

        try
        {
            await dbContext.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' vừa được giữ bởi một giao dịch bán khác.");
        }

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                SaleInvoiceHelper.ActionAddLine,
                SaleInvoiceHelper.AuditEntityType,
                invoice.Id,
                null,
                new
                {
                    LineId = line.Id,
                    line.CopyId,
                    copy.CopyBarcode,
                    line.ListPrice,
                    line.DiscountPct,
                    line.DiscountAmount,
                    line.FinalPrice,
                    invoice.TotalPayable
                },
                $"Quét bản sách {copy.CopyBarcode} vào hóa đơn bán nháp",
                effectiveAuditCtx),
            cancellationToken);

        if (transaction is not null)
        {
            await transaction.CommitAsync(cancellationToken);
        }
        await TryCancelRetiredPayOsLinksAsync(retiredLinks);

        return await SaleInvoiceHelper.BuildDetailResponseAsync(dbContext, invoice.Id, now, cancellationToken);
    }

    public async Task<SaleInvoiceDetailResponse> RemoveSaleLineAsync(
        Guid id,
        Guid lineId,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);
        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);

        var invoice = await SaleInvoiceHelper.LockSaleInvoiceAsync(dbContext, id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy hóa đơn bán với ID '{id}'.");

        if (invoice.Status != SaleInvoiceStatus.DRAFT)
        {
            throw new ConflictException(
                $"Chỉ có thể bỏ dòng khi hóa đơn đang ở trạng thái DRAFT (trạng thái hiện tại: {invoice.Status}).");
        }

        var lines = await dbContext.SaleInvoiceLines
            .Where(l => l.InvoiceId == invoice.Id)
            .ToListAsync(cancellationToken);

        var targetLine = lines.FirstOrDefault(l => l.Id == lineId)
            ?? throw new NotFoundException($"Không tìm thấy dòng hóa đơn '{lineId}' thuộc hóa đơn '{id}'.");

        var copyBarcode = await dbContext.BookCopies.AsNoTracking()
            .Where(c => c.Id == targetLine.CopyId)
            .Select(c => c.CopyBarcode)
            .FirstOrDefaultAsync(cancellationToken);

        // Physically remove DRAFT line to immediately release the partial unique lock uq_sale_line_active_copy.
        dbContext.SaleInvoiceLines.Remove(targetLine);
        lines.Remove(targetLine);
        SaleInvoiceHelper.RecalculateInvoiceTotals(invoice, lines);
        var retiredLinks = await RetireDraftBankTransfersAsync(invoice.Id, cancellationToken);
        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                SaleInvoiceHelper.ActionRemoveLine,
                SaleInvoiceHelper.AuditEntityType,
                invoice.Id,
                new
                {
                    LineId = targetLine.Id,
                    targetLine.CopyId,
                    CopyBarcode = copyBarcode,
                    targetLine.FinalPrice
                },
                new
                {
                    invoice.Subtotal,
                    invoice.DiscountTotal,
                    invoice.TotalPayable
                },
                $"Bỏ bản sách {copyBarcode ?? targetLine.CopyId.ToString()} khỏi hóa đơn nháp",
                effectiveAuditCtx),
            cancellationToken);

        if (transaction is not null)
        {
            await transaction.CommitAsync(cancellationToken);
        }
        await TryCancelRetiredPayOsLinksAsync(retiredLinks);

        return await SaleInvoiceHelper.BuildDetailResponseAsync(dbContext, invoice.Id, now, cancellationToken);
    }

    public async Task<SaleInvoiceDetailResponse> CancelSaleAsync(
        Guid id,
        CancelSaleRequest? request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);
        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);

        var invoice = await SaleInvoiceHelper.LockSaleInvoiceAsync(dbContext, id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy hóa đơn bán với ID '{id}'.");

        if (invoice.Status == SaleInvoiceStatus.PAID)
        {
            throw new ConflictException(
                "Hóa đơn đã thanh toán hoàn tất không thể hủy trực tiếp; vui lòng gửi yêu cầu duyệt đảo trong vòng 24 giờ.");
        }

        if (invoice.Status == SaleInvoiceStatus.CANCELLED)
        {
            throw new ConflictException("Hóa đơn đã được hủy trước đó.");
        }

        var payments = await dbContext.Payments
            .Where(p => p.SaleInvoiceId == invoice.Id)
            .ToListAsync(cancellationToken);

        if (payments.Any(p => p.Status == PaymentStatus.SUCCEEDED))
        {
            throw new ConflictException(
                "Hóa đơn đã có giao dịch thanh toán thành công nên không thể hủy trực tiếp.");
        }

        var retiredLinks = new List<string>();
        foreach (var pendingPayment in payments.Where(p => p.Status is PaymentStatus.PENDING or PaymentStatus.EXPIRED))
        {
            pendingPayment.Status = PaymentStatus.CANCELLED;
            if (pendingPayment.PayOsPaymentLinkId is { } linkId) retiredLinks.Add(linkId);
        }

        var lines = await dbContext.SaleInvoiceLines
            .Where(l => l.InvoiceId == invoice.Id)
            .ToListAsync(cancellationToken);

        var copyIds = lines.Select(l => l.CopyId).Distinct().ToList();
        var copyBarcodes = copyIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await dbContext.BookCopies.AsNoTracking()
                .Where(c => copyIds.Contains(c.Id))
                .ToDictionaryAsync(c => c.Id, c => c.CopyBarcode, cancellationToken);

        var releasedLinesSnapshot = lines.Select(l => new
        {
            l.Id,
            l.CopyId,
            CopyBarcode = copyBarcodes.GetValueOrDefault(l.CopyId),
            l.ListPrice,
            l.DiscountPct,
            l.DiscountAmount,
            l.FinalPrice
        }).ToList();

        var reason = string.IsNullOrWhiteSpace(request?.Reason)
            ? "Hủy hóa đơn bán nháp chưa thanh toán"
            : request.Reason.Trim();

        // Physically remove DRAFT lines so uq_sale_line_active_copy is freed while preserving snapshot in AuditLogs.
        dbContext.SaleInvoiceLines.RemoveRange(lines);
        invoice.Status = SaleInvoiceStatus.CANCELLED;
        invoice.Subtotal = 0L;
        invoice.DiscountTotal = 0L;
        invoice.TotalPayable = 0L;
        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                SaleInvoiceHelper.ActionCancel,
                SaleInvoiceHelper.AuditEntityType,
                invoice.Id,
                new
                {
                    Status = SaleInvoiceStatus.DRAFT.ToString(),
                    ReleasedLines = releasedLinesSnapshot
                },
                new
                {
                    Status = invoice.Status.ToString(),
                    ReleasedCount = releasedLinesSnapshot.Count
                },
                reason,
                effectiveAuditCtx),
            cancellationToken);

        if (transaction is not null)
        {
            await transaction.CommitAsync(cancellationToken);
        }

        await TryCancelRetiredPayOsLinksAsync(retiredLinks);
        return await SaleInvoiceHelper.BuildDetailResponseAsync(dbContext, invoice.Id, now, cancellationToken);
    }

    public async Task<SaleQuoteResponse> QuoteSaleAsync(
        Guid id,
        QuoteSaleRequest? request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var applyToDraft = request?.ApplyToDraft ?? false;
        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var transaction = applyToDraft
            ? await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken)
            : null;

        var invoice = applyToDraft
            ? await SaleInvoiceHelper.LockSaleInvoiceAsync(dbContext, id, cancellationToken)
            : await dbContext.SaleInvoices.AsNoTracking().FirstOrDefaultAsync(i => i.Id == id, cancellationToken);

        if (invoice is null)
        {
            throw new NotFoundException($"Không tìm thấy hóa đơn bán với ID '{id}'.");
        }

        if (applyToDraft && invoice.Status != SaleInvoiceStatus.DRAFT)
        {
            throw new ConflictException(
                $"Chỉ có thể cập nhật giá hóa đơn khi đang ở trạng thái DRAFT (trạng thái hiện tại: {invoice.Status}).");
        }

        if (applyToDraft && request?.CustomerId.HasValue == true && request.CustomerId.Value != invoice.CustomerId)
        {
            throw new BadRequestException(
                "Vui lòng dùng PATCH /api/sales/{id} để đổi khách hàng trước khi áp dụng bảng giá lên hóa đơn nháp.");
        }

        var previewCustomerId = request?.CustomerId ?? invoice.CustomerId;
        var (_, tierName, discountPct) = await SaleInvoiceHelper.ResolveCustomerAndTierAsync(
            dbContext,
            previewCustomerId,
            cancellationToken);

        var activeLines = await dbContext.SaleInvoiceLines
            .Where(l => l.InvoiceId == invoice.Id && l.Status == SaleInvoiceLineStatus.ACTIVE)
            .OrderBy(l => l.Id)
            .ToListAsync(cancellationToken);

        var copyIds = activeLines.Select(l => l.CopyId).Distinct().ToList();
        var copyDetails = copyIds.Count == 0
            ? new Dictionary<Guid, QuoteCopyInfo>()
            : await (
                from c in dbContext.BookCopies.AsNoTracking()
                join e in dbContext.Editions.AsNoTracking() on c.EditionId equals e.Id
                join t in dbContext.Titles.AsNoTracking() on e.TitleId equals t.Id
                where copyIds.Contains(c.Id)
                select new { c.Id, c.CopyBarcode, TitleName = t.Name, t.VolumeLabel, c.SellingPrice })
                .ToDictionaryAsync(
                    x => x.Id,
                    x => new QuoteCopyInfo(x.CopyBarcode, x.TitleName, x.VolumeLabel, x.SellingPrice),
                    cancellationToken);

        var quoteLines = new List<SaleQuoteLineResponse>(activeLines.Count);
        foreach (var line in activeLines)
        {
            var info = copyDetails[line.CopyId];
            var currentListPrice = info.SellingPrice is > 0 ? info.SellingPrice.Value : line.ListPrice;

            if (applyToDraft && info.SellingPrice is not > 0)
            {
                throw new BadRequestException(
                    $"Bản sách '{info.CopyBarcode}' chưa có giá bán hợp lệ để đồng bộ hóa đơn nháp.");
            }

            var (discountAmount, finalPrice) = SaleInvoiceHelper.CalculateLinePricing(currentListPrice, discountPct);
            var priceChanged = currentListPrice != line.ListPrice
                || discountPct != line.DiscountPct
                || finalPrice != line.FinalPrice;

            if (applyToDraft)
            {
                line.ListPrice = currentListPrice;
                line.DiscountPct = discountPct;
                line.DiscountAmount = discountAmount;
                line.FinalPrice = finalPrice;
            }

            quoteLines.Add(new SaleQuoteLineResponse(
                line.Id,
                line.CopyId,
                info.CopyBarcode,
                info.TitleName,
                info.VolumeLabel,
                line.ListPrice,
                currentListPrice,
                discountPct,
                discountAmount,
                finalPrice,
                priceChanged));
        }

        var subtotal = quoteLines.Sum(l => l.CurrentListPrice);
        var discountTotal = quoteLines.Sum(l => l.DiscountAmount);
        var totalPayable = quoteLines.Sum(l => l.FinalPrice);

        if (applyToDraft)
        {
            var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
            var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);
            var beforeSnapshot = new { invoice.Subtotal, invoice.DiscountTotal, invoice.TotalPayable };

            invoice.Subtotal = subtotal;
            invoice.DiscountTotal = discountTotal;
            invoice.TotalPayable = totalPayable;
            var retiredLinks = await RetireDraftBankTransfersAsync(invoice.Id, cancellationToken);
            await dbContext.SaveChangesAsync(cancellationToken);

            await auditLogService.CreateAuditLogEntryAsync(
                new CreateAuditLogEntry(
                    SaleInvoiceHelper.ActionQuoteApplied,
                    SaleInvoiceHelper.AuditEntityType,
                    invoice.Id,
                    beforeSnapshot,
                    new
                    {
                        AppliedTier = tierName.ToString(),
                        AppliedDiscountPct = discountPct,
                        invoice.Subtotal,
                        invoice.DiscountTotal,
                        invoice.TotalPayable
                    },
                    "Đồng bộ lại giá niêm yết và mức giảm thành viên cho hóa đơn nháp",
                    effectiveAuditCtx),
                cancellationToken);

            if (transaction is not null)
            {
                await transaction.CommitAsync(cancellationToken);
            }
            await TryCancelRetiredPayOsLinksAsync(retiredLinks);
        }

        return new SaleQuoteResponse(
            invoice.Id,
            invoice.Status,
            previewCustomerId,
            previewCustomerId is null,
            tierName,
            discountPct,
            applyToDraft,
            subtotal,
            discountTotal,
            totalPayable,
            quoteLines);
    }

    public async Task<SaleInvoiceDetailResponse> CompleteSaleAsync(
        Guid id,
        CompleteSaleRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);
        if (transaction is not null && request.IdempotencyKey?.Trim() is { Length: > 0 } key)
        {
            await dbContext.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({$"payment:{key}"}, 0))", cancellationToken);
        }
        var retiredLinks = new List<string>();
        var result = await FinalizeSaleWithPaymentInCurrentContextAsync(id, request, auditContext, cancellationToken, retiredLinks);
        if (transaction is not null) await transaction.CommitAsync(cancellationToken);
        await TryCancelRetiredPayOsLinksAsync(retiredLinks);
        return result;
    }

    private async Task<List<string>> RetireDraftBankTransfersAsync(Guid saleInvoiceId, CancellationToken ct)
    {
        var attempts = await dbContext.Payments.Where(payment => payment.SaleInvoiceId == saleInvoiceId &&
            payment.Method == PaymentMethod.BANK_TRANSFER &&
            (payment.Status == PaymentStatus.PENDING || payment.Status == PaymentStatus.EXPIRED)).ToListAsync(ct);
        var linkIds = new List<string>();
        foreach (var attempt in attempts)
        {
            attempt.Status = PaymentStatus.CANCELLED;
            if (attempt.PayOsPaymentLinkId is { } linkId) linkIds.Add(linkId);
        }
        return linkIds;
    }

    internal async Task TryCancelRetiredPayOsLinksAsync(IReadOnlyList<string> linkIds)
    {
        if (linkIds.Count == 0 || settings is null || payOsClient is null) return;
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        try
        {
            if (settings.GetPayOsCredentials() is not { } credentials) return;
            foreach (var linkId in linkIds)
                await PaymentService.TryCancelPayOsLinkAsync(payOsClient, credentials, linkId, "Hóa đơn không còn dùng link thanh toán", timeout.Token);
        }
        catch (Exception)
        {
        }
    }

    internal Task<List<SaleInvoiceLineModel>> LockSettlementLinesAsync(Guid invoiceId, CancellationToken ct)
        => (dbContext.Database.IsRelational()
            ? dbContext.SaleInvoiceLines.FromSqlInterpolated($"SELECT * FROM sale_invoice_lines WHERE \"InvoiceId\" = {invoiceId} ORDER BY \"Id\" FOR UPDATE")
            : dbContext.SaleInvoiceLines)
            .Where(line => line.InvoiceId == invoiceId && line.Status == SaleInvoiceLineStatus.ACTIVE)
            .OrderBy(line => line.Id).ToListAsync(ct);

    internal async Task<List<BookCopyModel>> LockSellableCopiesAsync(IReadOnlyList<SaleInvoiceLineModel> activeLines, CancellationToken ct)
    {
        var copyIds = activeLines.Select(line => line.CopyId).Distinct().ToList();
        var copies = await SaleInvoiceHelper.LockBookCopiesByIdsAsync(dbContext, copyIds, ct);
        var copyMap = copies.ToDictionary(copy => copy.Id);
        foreach (var line in activeLines)
        {
            if (!copyMap.TryGetValue(line.CopyId, out var copy))
                throw new NotFoundException($"Không tìm thấy bản sách '{line.CopyId}' trong hóa đơn.");
            if (copy.Status != BookCopyStatus.AVAILABLE)
                throw new ConflictException($"Bản sách '{copy.CopyBarcode}' đang ở trạng thái {copy.Status}, không thể hoàn tất bán.");
            if (copy.Availability == BookChannelAvailability.RENTAL_ONLY)
                throw new ConflictException($"Bản sách '{copy.CopyBarcode}' chỉ cho phép thuê (RENTAL_ONLY), không thể hoàn tất bán.");
        }
        return copies;
    }

    internal async Task<SaleInvoiceDetailResponse> FinalizeSaleWithPaymentInCurrentContextAsync(
        Guid id, CompleteSaleRequest request, AuditLogContext auditContext, CancellationToken cancellationToken = default,
        List<string>? retiredLinks = null)
    {
        var idempotencyKey = string.IsNullOrWhiteSpace(request.IdempotencyKey)
            ? throw new BadRequestException("IdempotencyKey không được để trống.")
            : request.IdempotencyKey.Trim();

        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);
        var now = timeProvider.GetUtcNow().UtcDateTime;

        var existingPaymentByKey = await dbContext.Payments.AsNoTracking()
            .FirstOrDefaultAsync(p => p.IdempotencyKey == idempotencyKey, cancellationToken);

        if (existingPaymentByKey is not null)
        {
            if (existingPaymentByKey.SaleInvoiceId == id && existingPaymentByKey.Status == PaymentStatus.SUCCEEDED && existingPaymentByKey.Method == request.Method)
            {
                var paidInvoice = await dbContext.SaleInvoices.AsNoTracking()
                    .FirstOrDefaultAsync(i => i.Id == id, cancellationToken);
                if (paidInvoice?.Status == SaleInvoiceStatus.PAID)
                {
                    return await SaleInvoiceHelper.BuildDetailResponseAsync(dbContext, id, now, cancellationToken);
                }
            }

            throw new ConflictException($"IdempotencyKey '{idempotencyKey}' đã được sử dụng cho một giao dịch khác.");
        }

        var invoice = await SaleInvoiceHelper.LockSaleInvoiceAsync(dbContext, id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy hóa đơn bán với ID '{id}'.");

        if (invoice.Status == SaleInvoiceStatus.PAID)
        {
            if (request.Method == PaymentMethod.BANK_TRANSFER && request.PaymentId.HasValue)
            {
                var matchingCompleteLog = await dbContext.AuditLogs.AsNoTracking()
                    .Where(a => a.EntityType == SaleInvoiceHelper.AuditEntityType
                                && a.EntityId == invoice.Id
                                && a.Action == SaleInvoiceHelper.ActionComplete)
                    .OrderByDescending(a => a.OccurredAt)
                    .FirstOrDefaultAsync(cancellationToken);

                if (matchingCompleteLog?.AfterData is not null &&
                    matchingCompleteLog.AfterData.Contains($"\"IdempotencyKey\":\"{idempotencyKey}\"", StringComparison.Ordinal))
                {
                    return await SaleInvoiceHelper.BuildDetailResponseAsync(dbContext, invoice.Id, now, cancellationToken);
                }
            }

            throw new ConflictException("Hóa đơn đã được thanh toán hoàn tất trước đó.");
        }

        if (invoice.Status == SaleInvoiceStatus.CANCELLED)
        {
            throw new ConflictException("Hóa đơn đã bị hủy, không thể hoàn tất thanh toán.");
        }

        var activeLines = await LockSettlementLinesAsync(invoice.Id, cancellationToken);

        if (activeLines.Count == 0)
        {
            throw new BadRequestException("Hóa đơn chưa có bản sách nào để thanh toán.");
        }

        SaleInvoiceHelper.RecalculateInvoiceTotals(invoice, activeLines);

        PaymentModel settledPayment;
        if (request.Method == PaymentMethod.CASH)
        {
            if (request.PaymentId.HasValue)
            {
                throw new BadRequestException("Thanh toán tiền mặt không nhận PaymentId có sẵn.");
            }

            var cashSession = await SaleInvoiceHelper.LockCashSessionAsync(dbContext, invoice.CashSessionId, cancellationToken)
                ?? throw new NotFoundException($"Không tìm thấy ca thu ngân '{invoice.CashSessionId}'.");

            if (cashSession.Status != CashSessionStatus.OPEN)
            {
                throw new ConflictException(
                    $"Ca thu ngân gắn với hóa đơn đang ở trạng thái {cashSession.Status}, không thể ghi nhận thu tiền mặt.");
            }

            if (!request.CashReceived.HasValue || request.CashReceived.Value < invoice.TotalPayable)
            {
                throw new BadRequestException(
                    $"Số tiền khách đưa ({request.CashReceived ?? 0:N0} VNĐ) nhỏ hơn tổng cần thanh toán ({invoice.TotalPayable:N0} VNĐ).");
            }

            settledPayment = new PaymentModel
            {
                Id = Guid.NewGuid(),
                PaymentNo = SaleInvoiceHelper.GeneratePaymentNo(now),
                IdempotencyKey = idempotencyKey,
                Direction = PaymentDirection.IN,
                PaymentType = PaymentType.SALE,
                Method = PaymentMethod.CASH,
                Amount = invoice.TotalPayable,
                Status = PaymentStatus.SUCCEEDED,
                CashSessionId = cashSession.Id,
                SaleInvoiceId = invoice.Id,
                CashReceived = request.CashReceived.Value,
                CreatedBy = actorId,
                CreatedAt = now,
                PaidAt = now
            };
        }
        else if (request.Method == PaymentMethod.BANK_TRANSFER)
        {
            if (!request.PaymentId.HasValue || request.PaymentId.Value == Guid.Empty)
            {
                throw new BadRequestException(
                    "Thanh toán chuyển khoản bắt buộc phải truyền PaymentId đã được xác nhận thanh toán thành công.");
            }

            settledPayment = await dbContext.Payments
                .FirstOrDefaultAsync(p => p.Id == request.PaymentId.Value, cancellationToken)
                ?? throw new NotFoundException($"Không tìm thấy giao dịch thanh toán '{request.PaymentId.Value}'.");

            if (settledPayment.SaleInvoiceId != invoice.Id)
            {
                throw new BadRequestException("Giao dịch thanh toán không gắn với hóa đơn này.");
            }

            if (settledPayment.Method != PaymentMethod.BANK_TRANSFER
                || settledPayment.Direction != PaymentDirection.IN
                || settledPayment.PaymentType != PaymentType.SALE)
            {
                throw new BadRequestException("Giao dịch thanh toán không khớp loại/phương thức thu tiền bán hàng chuyển khoản.");
            }

            if (settledPayment.Status != PaymentStatus.SUCCEEDED)
            {
                throw new ConflictException(
                    $"Giao dịch chuyển khoản chưa ở trạng thái SUCCEEDED (trạng thái hiện tại: {settledPayment.Status}).");
            }

            if (settledPayment.Amount != invoice.TotalPayable)
            {
                throw new ConflictException(
                    $"Số tiền thanh toán chuyển khoản ({settledPayment.Amount:N0} VNĐ) không khớp tổng cần trả ({invoice.TotalPayable:N0} VNĐ).");
            }
        }
        else
        {
            throw new BadRequestException($"Phương thức thanh toán '{request.Method}' không được hỗ trợ.");
        }

        var lockedCopies = await LockSellableCopiesAsync(activeLines, cancellationToken);
        if (request.Method == PaymentMethod.CASH)
        {
            var bankAttempts = await dbContext.Payments.Where(payment => payment.SaleInvoiceId == invoice.Id
                && payment.Method == PaymentMethod.BANK_TRANSFER
                && (payment.Status == PaymentStatus.PENDING || payment.Status == PaymentStatus.EXPIRED)).ToListAsync(cancellationToken);
            foreach (var attempt in bankAttempts)
            {
                attempt.Status = PaymentStatus.CANCELLED;
                if (attempt.PayOsPaymentLinkId is { } linkId) retiredLinks?.Add(linkId);
            }
            dbContext.Payments.Add(settledPayment);
        }
        foreach (var copy in lockedCopies) copy.Status = BookCopyStatus.SOLD;

        var invoiceNo = await SaleInvoiceHelper.GenerateInvoiceNoAsync(dbContext, cancellationToken);
        invoice.InvoiceNo = invoiceNo;
        invoice.Status = SaleInvoiceStatus.PAID;
        invoice.PaidAt = now;

        MembershipTierName? newTierName = null;
        long? updatedEligibleSpend = null;
        if (invoice.CustomerId.HasValue)
        {
            var customer = await SaleInvoiceHelper.LockCustomerAsync(dbContext, invoice.CustomerId.Value, cancellationToken)
                ?? throw new NotFoundException($"Không tìm thấy khách hàng '{invoice.CustomerId.Value}'.");

            customer.EligibleSpend += invoice.TotalPayable;
            var resolvedTier = await membershipService.RecalculateCustomerTierAsync(
                customer.Id,
                saveChanges: false,
                cancellationToken);
            newTierName = resolvedTier.Name;
            updatedEligibleSpend = customer.EligibleSpend;
        }

        await dbContext.SaveChangesAsync(cancellationToken);

        foreach (var copy in lockedCopies)
        {
            await auditLogService.CreateAuditLogEntryAsync(
                new CreateAuditLogEntry(
                    SaleInvoiceHelper.ActionBookCopyStatusChange,
                    SaleInvoiceHelper.BookCopyAuditEntityType,
                    copy.Id,
                    new { Status = BookCopyStatus.AVAILABLE.ToString() },
                    new { Status = BookCopyStatus.SOLD.ToString(), InvoiceNo = invoice.InvoiceNo },
                    $"Xuất bán theo hóa đơn {invoice.InvoiceNo}",
                    effectiveAuditCtx),
                cancellationToken);
        }

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                SaleInvoiceHelper.ActionComplete,
                SaleInvoiceHelper.AuditEntityType,
                invoice.Id,
                new { Status = SaleInvoiceStatus.DRAFT.ToString() },
                new
                {
                    invoice.InvoiceNo,
                    Status = invoice.Status.ToString(),
                    invoice.Subtotal,
                    invoice.DiscountTotal,
                    invoice.TotalPayable,
                    PaymentId = settledPayment.Id,
                    settledPayment.PaymentNo,
                    Method = settledPayment.Method.ToString(),
                    IdempotencyKey = idempotencyKey,
                    UpdatedEligibleSpend = updatedEligibleSpend,
                    NewTierName = newTierName?.ToString()
                },
                $"Hoàn tất hóa đơn bán {invoice.InvoiceNo} ({settledPayment.Method})",
                effectiveAuditCtx),
            cancellationToken);

        return await SaleInvoiceHelper.BuildDetailResponseAsync(dbContext, invoice.Id, now, cancellationToken);
    }
}
