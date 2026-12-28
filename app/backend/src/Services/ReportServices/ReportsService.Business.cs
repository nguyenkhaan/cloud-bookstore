using backend.src.Dto.Common;
using backend.src.Dto.ReportDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services.ReportServices;

public partial class ReportsService
{
    public async Task<BusinessReportResponse> GetSalesReportAsync(BusinessReportQuery query, CancellationToken ct = default)
    {
        var period = BusinessPeriod(query);
        RequireView(query.View, "sales");

        var raw = await (
            from line in dbContext.SaleInvoiceLines.AsNoTracking()
            join sale in dbContext.SaleInvoices.AsNoTracking() on line.InvoiceId equals sale.Id
            join copy in dbContext.BookCopies.AsNoTracking() on line.CopyId equals copy.Id
            join edition in dbContext.Editions.AsNoTracking() on copy.EditionId equals edition.Id
            join title in dbContext.Titles.AsNoTracking() on edition.TitleId equals title.Id
            join category in dbContext.Categories.AsNoTracking() on title.CategoryId equals category.Id into categories
            from category in categories.DefaultIfEmpty()
            join employee in dbContext.Employees.AsNoTracking() on sale.CreatedBy equals employee.Id into employees
            from employee in employees.DefaultIfEmpty()
            where sale.Status == SaleInvoiceStatus.PAID && line.Status == SaleInvoiceLineStatus.ACTIVE
                && (sale.PaidAt ?? sale.CreatedAt) >= period.Start && (sale.PaidAt ?? sale.CreatedAt) < period.End
            select new
            {
                line.Id,
                SaleId = sale.Id,
                Code = sale.InvoiceNo ?? "",
                OccurredAt = sale.PaidAt ?? sale.CreatedAt,
                copy.CopyBarcode,
                Title = title.Name,
                Category = category == null ? "" : category.Name,
                Employee = employee == null ? "" : employee.FullName,
                line.FinalPrice,
                line.DiscountAmount
            }
        ).ToListAsync(ct);

        var rows = raw.Select(item => new BusinessReportRow
        {
            Id = item.Id,
            SourceId = item.SaleId,
            SourceType = "SALE",
            Code = item.Code,
            OccurredAt = item.OccurredAt,
            Subject = item.CopyBarcode,
            Title = item.Title,
            Category = item.Category,
            Employee = item.Employee,
            Status = "PAID",
            Quantity = 1,
            Amount = item.FinalPrice,
            SecondaryAmount = item.DiscountAmount,
            ThirdAmount = 0,
            FourthAmount = null,
            FifthAmount = null
        });

        return BuildBusinessReport(rows, query, "sales", period);
    }

    public async Task<BusinessReportResponse> GetRentalsReportAsync(BusinessReportQuery query, CancellationToken ct = default)
    {
        var period = BusinessPeriod(query);
        var view = RequireView(query.View, "loans", "extensions", "overdue", "settlements");

        IEnumerable<BusinessReportRow> rows;
        if (view == "extensions")
        {
            var raw = await (
                from extension in dbContext.RentalExtensions.AsNoTracking()
                join line in dbContext.RentalLines.AsNoTracking() on extension.RentalLineId equals line.Id
                join slip in dbContext.RentalSlips.AsNoTracking() on line.SlipId equals slip.Id
                join copy in dbContext.BookCopies.AsNoTracking() on line.CopyId equals copy.Id
                join edition in dbContext.Editions.AsNoTracking() on copy.EditionId equals edition.Id
                join title in dbContext.Titles.AsNoTracking() on edition.TitleId equals title.Id
                join category in dbContext.Categories.AsNoTracking() on title.CategoryId equals category.Id into categories
                from category in categories.DefaultIfEmpty()
                join employee in dbContext.Employees.AsNoTracking() on extension.PerformedBy equals employee.Id into employees
                from employee in employees.DefaultIfEmpty()
                where extension.ExtendedAt >= period.Start && extension.ExtendedAt < period.End
                    && slip.Status != RentalSlipStatus.CANCELLED
                select new
                {
                    extension.Id,
                    SlipId = slip.Id,
                    slip.SlipNo,
                    extension.ExtendedAt,
                    copy.CopyBarcode,
                    Title = title.Name,
                    Category = category == null ? "" : category.Name,
                    Employee = employee == null ? "" : employee.FullName,
                    extension.DaysAdded,
                    extension.ExtensionFee
                }
            ).ToListAsync(ct);

            rows = raw.Select(item => new BusinessReportRow
            {
                Id = item.Id,
                SourceId = item.SlipId,
                SourceType = "RENTAL",
                Code = item.SlipNo,
                OccurredAt = item.ExtendedAt,
                Subject = item.CopyBarcode,
                Title = item.Title,
                Category = item.Category,
                Employee = item.Employee,
                Status = "EXTENDED",
                Quantity = item.DaysAdded,
                Amount = item.ExtensionFee,
                SecondaryAmount = 0,
                ThirdAmount = 0,
                FourthAmount = null,
                FifthAmount = null
            });
        }
        else if (view == "settlements")
        {
            var raw = await (
                from line in dbContext.RentalLines.AsNoTracking()
                join returned in dbContext.Returns.AsNoTracking() on line.ReturnId equals returned.Id
                join slip in dbContext.RentalSlips.AsNoTracking() on line.SlipId equals slip.Id
                join copy in dbContext.BookCopies.AsNoTracking() on line.CopyId equals copy.Id
                join edition in dbContext.Editions.AsNoTracking() on copy.EditionId equals edition.Id
                join title in dbContext.Titles.AsNoTracking() on edition.TitleId equals title.Id
                join category in dbContext.Categories.AsNoTracking() on title.CategoryId equals category.Id into categories
                from category in categories.DefaultIfEmpty()
                join employee in dbContext.Employees.AsNoTracking() on returned.CreatedBy equals employee.Id into employees
                from employee in employees.DefaultIfEmpty()
                where returned.Status == ReturnStatus.SETTLED
                    && (returned.SettledAt ?? returned.ReturnedAt) >= period.Start
                    && (returned.SettledAt ?? returned.ReturnedAt) < period.End
                select new
                {
                    line.Id,
                    SlipId = slip.Id,
                    returned.ReturnNo,
                    OccurredAt = returned.SettledAt ?? returned.ReturnedAt,
                    copy.CopyBarcode,
                    Title = title.Name,
                    Category = category == null ? "" : category.Name,
                    Employee = employee == null ? "" : employee.FullName,
                    line.CopyCondition,
                    line.Status,
                    line.ChargedRentFee,
                    line.ChargedExtensionFee,
                    line.ChargedLatePenalty,
                    line.ChargedDamagePenalty,
                    line.LostRetainedAmount
                }
            ).ToListAsync(ct);

            rows = raw.Select(item => new BusinessReportRow
            {
                Id = item.Id,
                SourceId = item.SlipId,
                SourceType = "RENTAL",
                Code = item.ReturnNo,
                OccurredAt = item.OccurredAt,
                Subject = item.CopyBarcode,
                Title = item.Title,
                Category = item.Category,
                Employee = item.Employee,
                Status = item.CopyCondition == CopyCondition.DAMAGED
                    ? "DAMAGED"
                    : item.CopyCondition == CopyCondition.LOST
                        ? "LOST"
                        : item.Status.ToString(),
                Quantity = 1,
                Amount = item.ChargedRentFee,
                SecondaryAmount = item.ChargedExtensionFee,
                ThirdAmount = item.ChargedLatePenalty,
                FourthAmount = item.ChargedDamagePenalty,
                FifthAmount = item.LostRetainedAmount
            });
        }
        else
        {
            var now = timeProvider.GetUtcNow().UtcDateTime;
            var baseQuery =
                from line in dbContext.RentalLines.AsNoTracking()
                join slip in dbContext.RentalSlips.AsNoTracking() on line.SlipId equals slip.Id
                join copy in dbContext.BookCopies.AsNoTracking() on line.CopyId equals copy.Id
                join edition in dbContext.Editions.AsNoTracking() on copy.EditionId equals edition.Id
                join title in dbContext.Titles.AsNoTracking() on edition.TitleId equals title.Id
                join category in dbContext.Categories.AsNoTracking() on title.CategoryId equals category.Id into categories
                from category in categories.DefaultIfEmpty()
                join employee in dbContext.Employees.AsNoTracking() on slip.CreatedBy equals employee.Id into employees
                from employee in employees.DefaultIfEmpty()
                where view == "overdue"
                    ? slip.Status == RentalSlipStatus.ACTIVE && line.Status == RentalLineStatus.RENTING && line.DueAt < now
                    : slip.ActivatedAt != null && slip.Status != RentalSlipStatus.CANCELLED
                        && slip.ActivatedAt >= period.Start && slip.ActivatedAt < period.End
                select new
                {
                    line.Id,
                    SlipId = slip.Id,
                    slip.SlipNo,
                    line.DueAt,
                    slip.ActivatedAt,
                    copy.CopyBarcode,
                    Title = title.Name,
                    Category = category == null ? "" : category.Name,
                    Employee = employee == null ? "" : employee.FullName,
                    line.Status,
                    line.DepositAmount
                };

            var raw = await baseQuery.ToListAsync(ct);

            rows = raw.Select(item => new BusinessReportRow
            {
                Id = item.Id,
                SourceId = item.SlipId,
                SourceType = "RENTAL",
                Code = item.SlipNo,
                OccurredAt = view == "overdue" ? item.DueAt : (item.ActivatedAt ?? item.DueAt),
                Subject = item.CopyBarcode,
                Title = item.Title,
                Category = item.Category,
                Employee = item.Employee,
                Status = item.Status.ToString(),
                Quantity = 1,
                Amount = item.DepositAmount,
                SecondaryAmount = 0,
                ThirdAmount = 0,
                FourthAmount = null,
                FifthAmount = null
            });
        }

        return BuildBusinessReport(rows, query, view, period);
    }

    public async Task<BusinessReportResponse> GetInventoryReportAsync(BusinessReportQuery query, CancellationToken ct = default)
    {
        var period = BusinessPeriod(query);
        var view = RequireView(query.View, "receipts", "stock", "variances");

        IEnumerable<BusinessReportRow> rows;
        if (view == "receipts")
        {
            var raw = await (
                from line in dbContext.StockReceiptLines.AsNoTracking()
                join receipt in dbContext.StockReceipts.AsNoTracking() on line.ReceiptId equals receipt.Id
                join edition in dbContext.Editions.AsNoTracking() on line.EditionId equals edition.Id
                join title in dbContext.Titles.AsNoTracking() on edition.TitleId equals title.Id
                join category in dbContext.Categories.AsNoTracking() on title.CategoryId equals category.Id into categories
                from category in categories.DefaultIfEmpty()
                join employee in dbContext.Employees.AsNoTracking() on receipt.CreatedBy equals employee.Id into employees
                from employee in employees.DefaultIfEmpty()
                where receipt.Status == ApprovalStatus.COMPLETED
                    && receipt.CompletedAt != null
                    && receipt.CompletedAt >= period.Start && receipt.CompletedAt < period.End
                select new
                {
                    line.Id,
                    ReceiptId = receipt.Id,
                    receipt.Code,
                    OccurredAt = receipt.CompletedAt!.Value,
                    receipt.SourceType,
                    Title = title.Name,
                    Category = category == null ? "" : category.Name,
                    Employee = employee == null ? "" : employee.FullName,
                    line.Quantity,
                    line.UnitCost
                }
            ).ToListAsync(ct);

            rows = raw.Select(item => new BusinessReportRow
            {
                Id = item.Id,
                SourceId = item.ReceiptId,
                SourceType = "RECEIPT",
                Code = item.Code,
                OccurredAt = item.OccurredAt,
                Subject = item.SourceType.ToString(),
                Title = item.Title,
                Category = item.Category,
                Employee = item.Employee,
                Status = "COMPLETED",
                Quantity = item.Quantity,
                Amount = item.UnitCost * item.Quantity,
                SecondaryAmount = 0,
                ThirdAmount = 0,
                FourthAmount = null,
                FifthAmount = null
            });
        }
        else if (view == "variances")
        {
            var raw = await (
                from line in dbContext.InventoryCountLines.AsNoTracking()
                join count in dbContext.InventoryCounts.AsNoTracking() on line.CountId equals count.Id
                join copy in dbContext.BookCopies.AsNoTracking() on line.CopyId equals copy.Id
                join edition in dbContext.Editions.AsNoTracking() on copy.EditionId equals edition.Id
                join title in dbContext.Titles.AsNoTracking() on edition.TitleId equals title.Id
                join category in dbContext.Categories.AsNoTracking() on title.CategoryId equals category.Id into categories
                from category in categories.DefaultIfEmpty()
                join employee in dbContext.Employees.AsNoTracking() on count.ClosedBy equals employee.Id into employees
                from employee in employees.DefaultIfEmpty()
                where count.Status == InventoryCountStatus.CLOSED
                    && line.VarianceType != null && line.VarianceType != InventoryVarianceType.NONE
                    && count.ClosedAt != null
                    && count.ClosedAt >= period.Start && count.ClosedAt < period.End
                select new
                {
                    line.Id,
                    CopyId = copy.Id,
                    count.CountCode,
                    OccurredAt = count.ClosedAt!.Value,
                    line.CopyBarcode,
                    Title = title.Name,
                    Category = category == null ? "" : category.Name,
                    Employee = employee == null ? "" : employee.FullName,
                    line.VarianceType,
                    copy.CostPrice
                }
            ).ToListAsync(ct);

            rows = raw.Select(item => new BusinessReportRow
            {
                Id = item.Id,
                SourceId = item.CopyId,
                SourceType = "COPY",
                Code = item.CountCode,
                OccurredAt = item.OccurredAt,
                Subject = item.CopyBarcode,
                Title = item.Title,
                Category = item.Category,
                Employee = item.Employee,
                Status = item.VarianceType?.ToString() ?? "",
                Quantity = 1,
                Amount = item.CostPrice,
                SecondaryAmount = 0,
                ThirdAmount = 0,
                FourthAmount = null,
                FifthAmount = null
            });
        }
        else
        {
            var raw = await (
                from copy in dbContext.BookCopies.AsNoTracking()
                join edition in dbContext.Editions.AsNoTracking() on copy.EditionId equals edition.Id
                join title in dbContext.Titles.AsNoTracking() on edition.TitleId equals title.Id
                join category in dbContext.Categories.AsNoTracking() on title.CategoryId equals category.Id into categories
                from category in categories.DefaultIfEmpty()
                where copy.Status != BookCopyStatus.SOLD && copy.Status != BookCopyStatus.LOST
                    && copy.Status != BookCopyStatus.DISPOSED && copy.Status != BookCopyStatus.DISCONTINUED && copy.Status != BookCopyStatus.RENTED
                select new
                {
                    copy.Id,
                    copy.CopyBarcode,
                    copy.CreatedAt,
                    ShelfCode = copy.ShelfCode ?? "",
                    Title = title.Name,
                    Category = category == null ? "" : category.Name,
                    copy.Status,
                    copy.Availability,
                    copy.CostPrice,
                    copy.SellingPrice
                }
            ).ToListAsync(ct);

            rows = raw.Select(item => new BusinessReportRow
            {
                Id = item.Id,
                SourceId = item.Id,
                SourceType = "COPY",
                Code = item.CopyBarcode,
                OccurredAt = item.CreatedAt,
                Subject = item.ShelfCode,
                Title = item.Title,
                Category = item.Category,
                Status = item.Status.ToString(),
                Quantity = 1,
                Amount = item.CostPrice,
                SecondaryAmount = item.SellingPrice,
                ThirdAmount = item.Status == BookCopyStatus.AVAILABLE && item.Availability != BookChannelAvailability.RENTAL_ONLY ? 1 : 0,
                FourthAmount = item.Status == BookCopyStatus.AVAILABLE && item.Availability != BookChannelAvailability.SALE_ONLY ? 1 : 0,
                Employee = "",
                FifthAmount = null
            });
        }

        return BuildBusinessReport(rows, query, view, period);
    }

    public async Task<BusinessReportResponse> GetStaffCashReportAsync(BusinessReportQuery query, CancellationToken ct = default)
    {
        var period = BusinessPeriod(query);
        var view = RequireView(query.View, "attendance", "payroll", "cash");

        IEnumerable<BusinessReportRow> rows;
        if (view == "attendance")
        {
            var raw = await (
                from work in dbContext.EmployeeWorkRecords.AsNoTracking()
                join employee in dbContext.Employees.AsNoTracking() on work.EmployeeId equals employee.Id
                where work.WorkDate >= period.From && work.WorkDate <= period.To
                select new
                {
                    work.Id,
                    work.EmployeeId,
                    OccurredAt = work.CheckInAt ?? work.CreatedAt,
                    work.WorkDate,
                    work.ShiftNo,
                    Employee = employee.FullName,
                    work.AttendanceStatus,
                    work.WorkedMinutes,
                    work.OvertimeMinutes
                }
            ).ToListAsync(ct);

            rows = raw.Select(item => new BusinessReportRow
            {
                Id = item.Id,
                SourceId = item.EmployeeId,
                SourceType = "EMPLOYEE",
                Code = "",
                OccurredAt = item.OccurredAt,
                Subject = $"{item.WorkDate.Day}/{item.WorkDate.Month}/{item.WorkDate.Year} · Ca {item.ShiftNo}",
                Employee = item.Employee,
                Status = item.AttendanceStatus.ToString(),
                Quantity = 1,
                Amount = item.WorkedMinutes,
                SecondaryAmount = item.OvertimeMinutes,
                Title = "",
                Category = "",
                ThirdAmount = 0,
                FourthAmount = null,
                FifthAmount = null
            });
        }
        else if (view == "payroll")
        {
            var fromMonthIndex = period.From.Year * 12 + period.From.Month;
            var toMonthIndex = period.To.Year * 12 + period.To.Month;

            var raw = await (
                from entry in dbContext.PayrollEntries.AsNoTracking()
                join payroll in dbContext.PayrollPeriods.AsNoTracking() on entry.PayrollPeriodId equals payroll.Id
                join employee in dbContext.Employees.AsNoTracking() on entry.EmployeeId equals employee.Id
                where payroll.Status != PayrollPeriodStatus.DRAFT
                    && payroll.Year * 12 + payroll.Month >= fromMonthIndex
                    && payroll.Year * 12 + payroll.Month <= toMonthIndex
                select new
                {
                    entry.Id,
                    entry.EmployeeId,
                    payroll.PayrollCode,
                    OccurredAt = payroll.ApprovedAt ?? payroll.CreatedAt,
                    payroll.PeriodKey,
                    Employee = employee.FullName,
                    entry.PayoutStatus,
                    entry.NetPay
                }
            ).ToListAsync(ct);

            rows = raw.Select(item => new BusinessReportRow
            {
                Id = item.Id,
                SourceId = item.EmployeeId,
                SourceType = "PAYROLL",
                Code = item.PayrollCode,
                OccurredAt = item.OccurredAt,
                Subject = item.PeriodKey,
                Employee = item.Employee,
                Status = item.PayoutStatus.ToString(),
                Quantity = 1,
                Amount = item.NetPay,
                SecondaryAmount = item.PayoutStatus == WorkRecordPaymentStatus.PAID ? item.NetPay : 0,
                ThirdAmount = item.PayoutStatus != WorkRecordPaymentStatus.PAID ? item.NetPay : 0,
                Title = "",
                Category = "",
                FourthAmount = null,
                FifthAmount = null
            });
        }
        else
        {
            var sessions = await (
                from session in dbContext.CashSessions.AsNoTracking()
                join employee in dbContext.Employees.AsNoTracking() on session.OpenedBy equals employee.Id into employees
                from employee in employees.DefaultIfEmpty()
                where session.OpenedAt >= period.Start && session.OpenedAt < period.End
                select new
                {
                    session.Id,
                    session.OpenedAt,
                    session.OpeningBalance,
                    session.Status,
                    session.ClosingCounted,
                    session.ClosingExpected,
                    Employee = employee == null ? "" : employee.FullName
                }
            ).ToListAsync(ct);

            var sessionIds = sessions.Select(s => s.Id).ToList();
            var paymentTotals = sessionIds.Count == 0
                ? []
                : await dbContext.Payments.AsNoTracking()
                    .Where(p => p.CashSessionId.HasValue
                        && sessionIds.Contains(p.CashSessionId.Value)
                        && p.Method == PaymentMethod.CASH
                        && p.Status == PaymentStatus.SUCCEEDED)
                    .GroupBy(p => new { CashSessionId = p.CashSessionId!.Value, p.Direction })
                    .Select(g => new { g.Key.CashSessionId, g.Key.Direction, Total = g.Sum(p => p.Amount) })
                    .ToListAsync(ct);

            var adjustmentTotals = sessionIds.Count == 0
                ? []
                : await dbContext.CashSessionAdjustments.AsNoTracking()
                    .Where(a => sessionIds.Contains(a.CashSessionId)
                        && a.Status == CashAdjustmentStatus.APPROVED
                        && !a.IsPostClose)
                    .GroupBy(a => new { a.CashSessionId, a.Direction })
                    .Select(g => new { g.Key.CashSessionId, g.Key.Direction, Total = g.Sum(a => a.Amount) })
                    .ToListAsync(ct);

            var cashInBySession = paymentTotals
                .Where(x => x.Direction == PaymentDirection.IN)
                .ToDictionary(x => x.CashSessionId, x => x.Total);
            var cashOutBySession = paymentTotals
                .Where(x => x.Direction == PaymentDirection.OUT)
                .ToDictionary(x => x.CashSessionId, x => x.Total);
            var adjBySession = adjustmentTotals
                .GroupBy(x => x.CashSessionId)
                .ToDictionary(
                    g => g.Key,
                    g => g.Sum(x => x.Direction == CashAdjustmentDirection.IN ? x.Total : -x.Total));

            rows = sessions.Select(session =>
            {
                var cashIn = cashInBySession.GetValueOrDefault(session.Id);
                var cashOut = cashOutBySession.GetValueOrDefault(session.Id);
                var adjustment = adjBySession.GetValueOrDefault(session.Id);
                return new BusinessReportRow
                {
                    Id = session.Id,
                    SourceId = session.Id,
                    SourceType = "CASH",
                    Code = "",
                    OccurredAt = session.OpenedAt,
                    Subject = "Ca két",
                    Employee = session.Employee,
                    Status = session.Status.ToString(),
                    Quantity = 1,
                    Amount = cashIn,
                    SecondaryAmount = cashOut,
                    ThirdAmount = session.OpeningBalance + cashIn - cashOut + adjustment,
                    FourthAmount = session.ClosingCounted,
                    FifthAmount = session.ClosingCounted == null ? null : session.ClosingCounted - session.ClosingExpected,
                    Title = "",
                    Category = ""
                };
            });
        }

        return BuildBusinessReport(rows, query, view, period);
    }

    private (DateOnly From, DateOnly To, DateTime Start, DateTime End) BusinessPeriod(BusinessReportQuery query)
    {
        var today = VietnamTimeHelper.TodayVietnam(timeProvider.GetUtcNow().UtcDateTime);
        var from = query.From ?? new DateOnly(today.Year, today.Month, 1);
        var to = query.To ?? today;
        if (to < from || to.DayNumber - from.DayNumber > 366 || to == DateOnly.MaxValue)
            throw new BadRequestException("Khoảng ngày báo cáo không hợp lệ; chọn từ ngày đến ngày, tối đa 367 ngày.");
        var (start, end) = VietnamTimeHelper.GetDateRangeUtc(from, to);
        return (from, to, start, end);
    }

    private static string RequireView(string? requested, params string[] allowed)
    {
        var view = string.IsNullOrWhiteSpace(requested) ? allowed[0] : requested.Trim().ToLowerInvariant();
        if (!allowed.Contains(view)) throw new BadRequestException("Loại báo cáo không hợp lệ.");
        return view;
    }

    private BusinessReportResponse BuildBusinessReport(
        IEnumerable<BusinessReportRow> source,
        BusinessReportQuery query,
        string view,
        (DateOnly From, DateOnly To, DateTime Start, DateTime End) period)
    {
        var filtered = source;

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var term = query.Search.Trim();
            filtered = filtered.Where(x =>
                x.Code.Contains(term, StringComparison.OrdinalIgnoreCase)
                || x.Subject.Contains(term, StringComparison.OrdinalIgnoreCase)
                || x.Title.Contains(term, StringComparison.OrdinalIgnoreCase));
        }

        if (!string.IsNullOrWhiteSpace(query.Title))
        {
            var term = query.Title.Trim();
            filtered = filtered.Where(x => x.Title.Contains(term, StringComparison.OrdinalIgnoreCase));
        }

        if (!string.IsNullOrWhiteSpace(query.Category))
        {
            var term = query.Category.Trim();
            filtered = filtered.Where(x => x.Category.Contains(term, StringComparison.OrdinalIgnoreCase));
        }

        if (!string.IsNullOrWhiteSpace(query.Employee))
        {
            var term = query.Employee.Trim();
            filtered = filtered.Where(x => x.Employee.Contains(term, StringComparison.OrdinalIgnoreCase));
        }

        if (!string.IsNullOrWhiteSpace(query.Status))
        {
            var status = query.Status.Trim().ToUpperInvariant();
            filtered = filtered.Where(x => string.Equals(x.Status, status, StringComparison.OrdinalIgnoreCase));
        }

        var list = filtered
            .OrderByDescending(x => x.OccurredAt)
            .ThenByDescending(x => x.Id)
            .ToList();

        var total = list.Count;
        var totals = total == 0
            ? new BusinessReportTotals(0, 0, 0, 0, null, null)
            : new BusinessReportTotals(
                list.Sum(x => x.Quantity),
                list.Sum(x => x.Amount),
                list.Sum(x => x.SecondaryAmount ?? 0),
                list.Sum(x => x.ThirdAmount),
                list.Any(x => x.FourthAmount.HasValue) ? list.Sum(x => x.FourthAmount ?? 0) : null,
                list.Any(x => x.FifthAmount.HasValue) ? list.Sum(x => x.FifthAmount ?? 0) : null);

        var page = Math.Max(1, query.Page);
        var pageSize = Math.Clamp(query.PageSize, 1, 100);
        var items = list.Skip((page - 1) * pageSize).Take(pageSize).ToList();

        return new BusinessReportResponse(
            period.From,
            period.To,
            timeProvider.GetUtcNow().UtcDateTime,
            view,
            totals,
            new PagedResult<BusinessReportRow>(items, total, page, pageSize));
    }
}
