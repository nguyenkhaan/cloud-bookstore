using backend.src.Data;
using backend.src.Dto.SaleDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace backend.src.Helpers;

public static class SaleInvoiceHelper
{
    public const string AuditEntityType = "SaleInvoice";
    public const string BookCopyAuditEntityType = "BookCopy";
    public const string InvoiceSequenceName = "seq_sale_invoice_no";

    public const string ActionCreate = "SALE_INVOICE_CREATE";
    public const string ActionUpdateCustomer = "SALE_INVOICE_CUSTOMER_UPDATED";
    public const string ActionAddLine = "SALE_INVOICE_LINE_ADDED";
    public const string ActionRemoveLine = "SALE_INVOICE_LINE_REMOVED";
    public const string ActionQuoteApplied = "SALE_INVOICE_QUOTE_APPLIED";
    public const string ActionCancel = "SALE_INVOICE_CANCEL";
    public const string ActionComplete = "SALE_INVOICE_COMPLETE";
    public const string ActionBookCopyStatusChange = "BOOK_COPY_STATUS_CHANGE";

    public static (long DiscountAmount, long FinalPrice) CalculateLinePricing(
        long listPrice,
        decimal discountPct)
    {
        var discountAmount = (long)Math.Round(
            listPrice * discountPct / 100m,
            0,
            MidpointRounding.AwayFromZero);
        var finalPrice = Math.Max(0L, listPrice - discountAmount);
        return (discountAmount, finalPrice);
    }

    public static void RecalculateInvoiceTotals(
        SaleInvoiceModel invoice,
        IEnumerable<SaleInvoiceLineModel> lines)
    {
        var activeLines = lines.Where(l => l.Status == SaleInvoiceLineStatus.ACTIVE).ToList();
        invoice.Subtotal = activeLines.Sum(l => l.ListPrice);
        invoice.DiscountTotal = activeLines.Sum(l => l.DiscountAmount);
        invoice.TotalPayable = activeLines.Sum(l => l.FinalPrice);
    }

    public static async Task<IDbContextTransaction?> BeginTransactionIfRelationalAsync(
        AppDbContext dbContext,
        CancellationToken cancellationToken = default)
        => dbContext.Database.IsRelational()
            ? await dbContext.Database.BeginTransactionAsync(cancellationToken)
            : null;

    public static async Task<SaleInvoiceModel?> LockSaleInvoiceAsync(
        AppDbContext dbContext,
        Guid invoiceId,
        CancellationToken cancellationToken = default)
    {
        if (dbContext.Database.IsRelational())
        {
            return await dbContext.SaleInvoices
                .FromSqlInterpolated($"SELECT * FROM sale_invoices WHERE \"Id\" = {invoiceId} FOR UPDATE")
                .FirstOrDefaultAsync(cancellationToken);
        }

        return await dbContext.SaleInvoices
            .FirstOrDefaultAsync(i => i.Id == invoiceId, cancellationToken);
    }

    public static async Task<BookCopyModel?> LockBookCopyByBarcodeAsync(
        AppDbContext dbContext,
        string normalizedBarcode,
        CancellationToken cancellationToken = default)
    {
        if (dbContext.Database.IsRelational())
        {
            return await dbContext.BookCopies
                .FromSqlInterpolated($"SELECT * FROM book_copies WHERE \"CopyBarcode\" = {normalizedBarcode} FOR UPDATE")
                .FirstOrDefaultAsync(cancellationToken);
        }

        return await dbContext.BookCopies
            .FirstOrDefaultAsync(c => c.CopyBarcode == normalizedBarcode, cancellationToken);
    }

    public static async Task<List<BookCopyModel>> LockBookCopiesByIdsAsync(
        AppDbContext dbContext,
        IReadOnlyCollection<Guid> copyIds,
        CancellationToken cancellationToken = default)
    {
        if (copyIds.Count == 0)
        {
            return [];
        }

        var orderedIds = copyIds.Distinct().OrderBy(id => id).ToArray();
        if (dbContext.Database.IsRelational())
        {
            return await dbContext.BookCopies
                .FromSqlInterpolated($"SELECT * FROM book_copies WHERE \"Id\" = ANY({orderedIds}) ORDER BY \"Id\" FOR UPDATE")
                .ToListAsync(cancellationToken);
        }

        return await dbContext.BookCopies
            .Where(c => orderedIds.Contains(c.Id))
            .ToListAsync(cancellationToken);
    }

    public static async Task<CashSessionModel?> LockCashSessionAsync(
        AppDbContext dbContext,
        Guid sessionId,
        CancellationToken cancellationToken = default)
    {
        if (dbContext.Database.IsRelational())
        {
            return await dbContext.CashSessions
                .FromSqlInterpolated($"SELECT * FROM cash_sessions WHERE \"Id\" = {sessionId} FOR UPDATE")
                .FirstOrDefaultAsync(cancellationToken);
        }

        return await dbContext.CashSessions
            .FirstOrDefaultAsync(s => s.Id == sessionId, cancellationToken);
    }

    public static async Task<CustomerModel?> LockCustomerAsync(
        AppDbContext dbContext,
        Guid customerId,
        CancellationToken cancellationToken = default)
    {
        if (dbContext.Database.IsRelational())
        {
            return await dbContext.Customers
                .FromSqlInterpolated($"SELECT * FROM customers WHERE \"Id\" = {customerId} FOR UPDATE")
                .FirstOrDefaultAsync(cancellationToken);
        }

        return await dbContext.Customers
            .FirstOrDefaultAsync(c => c.Id == customerId, cancellationToken);
    }

    public static async Task<string> GenerateInvoiceNoAsync(
        AppDbContext dbContext,
        CancellationToken cancellationToken = default)
    {
        if (dbContext.Database.IsRelational())
        {
            var sql = $"SELECT nextval('{InvoiceSequenceName}') AS \"Value\"";
            while (true)
            {
                var next = await dbContext.Database
                    .SqlQueryRaw<long>(sql)
                    .SingleAsync(cancellationToken);
                var candidate = $"HD-{next:D6}";
                var exists = await dbContext.SaleInvoices.AsNoTracking()
                    .AnyAsync(i => i.InvoiceNo == candidate, cancellationToken);
                if (!exists)
                {
                    return candidate;
                }
            }
        }

        var count = await dbContext.SaleInvoices.AsNoTracking()
            .CountAsync(i => i.InvoiceNo != null, cancellationToken);
        var seq = count + 1;
        while (true)
        {
            var candidate = $"HD-{seq:D6}";
            var exists = await dbContext.SaleInvoices.AsNoTracking()
                .AnyAsync(i => i.InvoiceNo == candidate, cancellationToken);
            if (!exists)
            {
                return candidate;
            }
            seq++;
        }
    }

    public static string GeneratePaymentNo(DateTime utcNow)
        => $"TT-{utcNow:yyMMdd}-{Guid.NewGuid().ToString("N")[..8].ToUpperInvariant()}";

    public static async Task<(CustomerModel? Customer, MembershipTierName TierName, decimal DiscountPct)> ResolveCustomerAndTierAsync(
        AppDbContext dbContext,
        Guid? customerId,
        CancellationToken cancellationToken = default)
    {
        if (!customerId.HasValue)
        {
            return (null, MembershipTierName.REGULAR, 0m);
        }

        if (customerId.Value == Guid.Empty)
        {
            throw new BadRequestException("CustomerId không hợp lệ.");
        }

        var customer = await dbContext.Customers
            .AsNoTracking()
            .Include(c => c.MembershipTier)
            .FirstOrDefaultAsync(c => c.Id == customerId.Value, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng với ID '{customerId.Value}'.");

        return (customer, customer.MembershipTier.Name, customer.MembershipTier.SaleDiscountPct);
    }

    public static async Task<CashSessionModel> ResolveOpenCashSessionAsync(
        AppDbContext dbContext,
        Guid? requestedCashSessionId,
        CancellationToken cancellationToken = default)
    {
        if (requestedCashSessionId.HasValue)
        {
            if (requestedCashSessionId.Value == Guid.Empty)
            {
                throw new BadRequestException("CashSessionId không hợp lệ.");
            }

            var specified = await dbContext.CashSessions
                .AsNoTracking()
                .FirstOrDefaultAsync(s => s.Id == requestedCashSessionId.Value, cancellationToken)
                ?? throw new NotFoundException($"Không tìm thấy ca thu ngân '{requestedCashSessionId.Value}'.");

            if (specified.Status != CashSessionStatus.OPEN)
            {
                throw new ConflictException(
                    $"Ca thu ngân hiện tại đang ở trạng thái {specified.Status}, không thể lập hóa đơn bán mới.");
            }

            return specified;
        }

        var openSession = await dbContext.CashSessions
            .AsNoTracking()
            .Where(s => s.Status == CashSessionStatus.OPEN)
            .OrderByDescending(s => s.OpenedAt)
            .FirstOrDefaultAsync(cancellationToken);

        return openSession ?? throw new ConflictException(
            "Chưa có ca thu ngân nào đang mở. Vui lòng mở ca két trước khi tạo hóa đơn bán hàng.");
    }

    public static async Task<SaleInvoiceDetailResponse> BuildDetailResponseAsync(
        AppDbContext dbContext,
        Guid invoiceId,
        DateTime utcNow,
        CancellationToken cancellationToken = default)
    {
        var invoice = await dbContext.SaleInvoices
            .AsNoTracking()
            .FirstOrDefaultAsync(i => i.Id == invoiceId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy hóa đơn bán với ID '{invoiceId}'.");

        var (customer, tierName, discountPct) = await ResolveCustomerAndTierAsync(
            dbContext,
            invoice.CustomerId,
            cancellationToken);

        var createdByName = await dbContext.Employees
            .AsNoTracking()
            .Where(e => e.Id == invoice.CreatedBy)
            .Select(e => e.FullName)
            .FirstOrDefaultAsync(cancellationToken);

        var lineRows = await (
            from l in dbContext.SaleInvoiceLines.AsNoTracking()
            join c in dbContext.BookCopies.AsNoTracking() on l.CopyId equals c.Id
            join e in dbContext.Editions.AsNoTracking() on c.EditionId equals e.Id
            join t in dbContext.Titles.AsNoTracking() on e.TitleId equals t.Id
            where l.InvoiceId == invoiceId
            orderby l.Id
            select new SaleInvoiceLineResponse(
                l.Id,
                l.CopyId,
                c.CopyBarcode,
                e.Id,
                t.Id,
                t.Name,
                t.VolumeLabel,
                e.Publisher,
                e.PublishYear,
                c.ConditionGrade,
                l.ListPrice,
                l.DiscountPct,
                l.DiscountAmount,
                l.FinalPrice,
                l.Status))
            .ToListAsync(cancellationToken);

        var paymentRows = await dbContext.Payments
            .AsNoTracking()
            .Where(p => p.SaleInvoiceId == invoiceId)
            .OrderByDescending(p => p.CreatedAt)
            .Select(p => new SalePaymentSummaryResponse(
                p.Id,
                p.PaymentNo,
                p.Method,
                p.Status,
                p.Amount,
                p.CashReceived,
                p.CashReceived.HasValue && p.CashReceived.Value > p.Amount
                    ? p.CashReceived.Value - p.Amount
                    : 0L,
                p.PayOsOrderCode,
                p.PayOsPaymentLinkId,
                p.BankReference,
                p.CreatedAt,
                p.PaidAt))
            .ToListAsync(cancellationToken);

        var customerSummary = customer is null
            ? null
            : new SaleCustomerSummaryResponse(
                customer.Id,
                customer.FullName,
                customer.Phone,
                customer.MembershipTier.Name,
                customer.MembershipTier.SaleDiscountPct,
                customer.EligibleSpend);

        var isWithinReversalWindow = invoice.Status == SaleInvoiceStatus.PAID
            && invoice.PaidAt.HasValue
            && utcNow <= invoice.PaidAt.Value.AddHours(24)
            && lineRows.Any(l => l.Status == SaleInvoiceLineStatus.ACTIVE);

        var hasReversedLines = lineRows.Any(l => l.Status == SaleInvoiceLineStatus.REVERSED);

        return new SaleInvoiceDetailResponse(
            invoice.Id,
            invoice.InvoiceNo,
            invoice.Status,
            invoice.CashSessionId,
            invoice.CustomerId,
            invoice.CustomerId is null,
            customerSummary,
            tierName,
            discountPct,
            invoice.Subtotal,
            invoice.DiscountTotal,
            invoice.TotalPayable,
            invoice.CreatedBy,
            createdByName,
            invoice.CreatedAt,
            invoice.PaidAt,
            isWithinReversalWindow,
            hasReversedLines,
            lineRows,
            paymentRows);
    }
}
