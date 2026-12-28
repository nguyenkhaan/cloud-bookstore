using backend.src.Controllers;
using backend.src.Data;
using backend.src.Dto.ReportDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services.ReportServices;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public sealed class BusinessReportsTests
{
    private static readonly DateTime Now = new(2026, 12, 22, 10, 0, 0, DateTimeKind.Utc);
    private sealed class Clock : TimeProvider { public override DateTimeOffset GetUtcNow() => new(Now); }
    private static AppDbContext Database() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
    private static BusinessReportQuery Query(string? view = null, int size = 20) => new(
        new DateOnly(2026, 12, 22), new DateOnly(2026, 12, 22), View: view, PageSize: size);

    [Fact]
    public async Task All_views_handle_empty_data_and_admin_only_endpoints()
    {
        await using var db = Database();
        var service = new ReportsService(db, new Clock());
        Assert.Equal(0, (await service.GetSalesReportAsync(Query())).Rows.TotalCount);
        foreach (var view in new[] { "loans", "extensions", "overdue", "settlements" })
            Assert.Equal(0, (await service.GetRentalsReportAsync(Query(view))).Rows.TotalCount);
        foreach (var view in new[] { "stock", "receipts", "variances" })
            Assert.Equal(0, (await service.GetInventoryReportAsync(Query(view))).Rows.TotalCount);
        foreach (var view in new[] { "attendance", "payroll", "cash" })
            Assert.Equal(0, (await service.GetStaffCashReportAsync(Query(view))).Rows.TotalCount);
        foreach (var method in new[] { "GetSalesReport", "GetRentalsReport", "GetInventoryReport", "GetStaffCashReport" })
            Assert.Equal("ADMIN", Assert.Single(typeof(ReportsController).GetMethod(method)!
                .GetCustomAttributes(typeof(AuthorizeAttribute), true).Cast<AuthorizeAttribute>()).Roles);
    }

    [Fact]
    public async Task Sales_use_vietnam_day_paid_active_lines_and_totals_before_paging()
    {
        await using var db = Database();
        var category = new CategoryModel { Name = "Truyện" };
        var employee = new EmployeeModel { FullName = "Thu ngân Mai" };
        var title = new TitleModel { Name = "Conan", CategoryId = category.Id };
        var edition = new EditionModel { TitleId = title.Id };
        var copy = new BookCopyModel { EditionId = edition.Id, CopyBarcode = "BC-01" };
        db.AddRange(category, employee, title, edition, copy);
        foreach (var (at, status, lineStatus, amount) in new[] {
            (new DateTime(2026,12,21,17,0,0,DateTimeKind.Utc), SaleInvoiceStatus.PAID, SaleInvoiceLineStatus.ACTIVE, 100L),
            (Now, SaleInvoiceStatus.PAID, SaleInvoiceLineStatus.ACTIVE, 200L),
            (Now, SaleInvoiceStatus.PAID, SaleInvoiceLineStatus.REVERSED, 500L),
            (Now, SaleInvoiceStatus.DRAFT, SaleInvoiceLineStatus.ACTIVE, 500L),
            (new DateTime(2026,12,22,17,0,0,DateTimeKind.Utc), SaleInvoiceStatus.PAID, SaleInvoiceLineStatus.ACTIVE, 500L) })
        {
            var invoice = new SaleInvoiceModel { PaidAt = at, Status = status, CreatedBy = employee.Id };
            db.AddRange(invoice, new SaleInvoiceLineModel { InvoiceId = invoice.Id, CopyId = copy.Id,
                Status = lineStatus, FinalPrice = amount, DiscountAmount = 10 });
        }
        await db.SaveChangesAsync();
        var service = new ReportsService(db, new Clock());
        var result = await service.GetSalesReportAsync(Query(size: 1) with { Title = "con", Category = "truyện", Employee = "mai" });
        Assert.Single(result.Rows.Items);
        Assert.Equal(2, result.Rows.TotalCount);
        Assert.Equal(300, result.Totals.Amount);
        Assert.Equal(20, result.Totals.SecondaryAmount);
        var next = await service.GetSalesReportAsync(Query(size: 1) with { Page = 2 });
        Assert.NotEqual(result.Rows.Items[0].Id, next.Rows.Items[0].Id);
        Assert.Equal(300, next.Totals.Amount);
        Assert.Equal(0, (await service.GetSalesReportAsync(Query() with { Employee = "không có" })).Rows.TotalCount);
    }

    [Fact]
    public async Task Rental_settlements_separate_fees_damage_lost_and_exclude_unsettled_returns()
    {
        await using var db = Database();
        var title = new TitleModel { Name = "Sách thuê" };
        var edition = new EditionModel { TitleId = title.Id };
        var copy = new BookCopyModel { EditionId = edition.Id };
        var slip = new RentalSlipModel { Status = RentalSlipStatus.RETURNED, ActivatedAt = Now, SlipNo = "PT-01" };
        db.AddRange(title, edition, copy, slip);
        foreach (var status in new[] { ReturnStatus.SETTLED, ReturnStatus.DRAFT })
        {
            var returned = new ReturnModel { SlipId = slip.Id, Status = status, SettledAt = Now, ReturnedAt = Now };
            db.AddRange(returned, new RentalLineModel { SlipId = slip.Id, CopyId = copy.Id, ReturnId = returned.Id,
                ChargedRentFee = 100, ChargedExtensionFee = 20, ChargedLatePenalty = 30,
                ChargedDamagePenalty = 40, LostRetainedAmount = 500, DepositAmount = 1000 });
        }
        await db.SaveChangesAsync();
        var report = await new ReportsService(db, new Clock()).GetRentalsReportAsync(Query("settlements"));
        Assert.Single(report.Rows.Items);
        Assert.Equal(new BusinessReportTotals(1, 100, 20, 30, 40, 500), report.Totals);
    }

    [Fact]
    public async Task Inventory_snapshot_uses_real_stock_dual_channels_and_receipts_only_when_complete()
    {
        await using var db = Database();
        var title = new TitleModel { Name = "Sách kho" };
        var edition = new EditionModel { TitleId = title.Id };
        db.AddRange(title, edition);
        foreach (var status in new[] { BookCopyStatus.AVAILABLE, BookCopyStatus.PENDING_RECEIPT,
            BookCopyStatus.SOLD, BookCopyStatus.RENTED, BookCopyStatus.LOST, BookCopyStatus.DISPOSED })
            db.Add(new BookCopyModel { EditionId = edition.Id, Status = status, CostPrice = 50, SellingPrice = 100 });
        foreach (var status in new[] { ApprovalStatus.COMPLETED, ApprovalStatus.DRAFT, ApprovalStatus.CANCELLED })
        {
            var receipt = new StockReceiptModel { Status = status, CompletedAt = Now, SourceType = StockReceiptSourceType.CUSTOMER_BUYBACK };
            db.AddRange(receipt, new StockReceiptLineModel { ReceiptId = receipt.Id, EditionId = edition.Id, Quantity = 3, UnitCost = 70 });
        }
        await db.SaveChangesAsync();
        var service = new ReportsService(db, new Clock());
        var stock = await service.GetInventoryReportAsync(Query("stock"));
        Assert.Equal(2, stock.Totals.Quantity);
        Assert.Equal(100, stock.Totals.Amount);
        Assert.Equal(1, stock.Totals.ThirdAmount);
        Assert.Equal(1, stock.Totals.FourthAmount);
        var receipts = await service.GetInventoryReportAsync(Query("receipts"));
        Assert.Equal(3, receipts.Totals.Quantity);
        Assert.Equal(210, receipts.Totals.Amount);
    }

    [Fact]
    public async Task Staff_cash_ignores_bank_pending_adjustments_and_preserves_missing_count()
    {
        await using var db = Database();
        var session = new CashSessionModel { OpenedAt = Now, OpeningBalance = 1000 };
        db.Add(session);
        foreach (var (method, direction, status, amount) in new[] {
            (PaymentMethod.CASH, PaymentDirection.IN, PaymentStatus.SUCCEEDED, 300L),
            (PaymentMethod.CASH, PaymentDirection.OUT, PaymentStatus.SUCCEEDED, 100L),
            (PaymentMethod.BANK_TRANSFER, PaymentDirection.IN, PaymentStatus.SUCCEEDED, 999L),
            (PaymentMethod.CASH, PaymentDirection.IN, PaymentStatus.PENDING, 999L) })
            db.Add(new PaymentModel { CashSessionId = session.Id, Method = method, Direction = direction, Status = status, Amount = amount });
        db.Add(new CashSessionAdjustmentModel { CashSessionId = session.Id, Direction = CashAdjustmentDirection.IN,
            Status = CashAdjustmentStatus.APPROVED, Amount = 50 });
        db.Add(new CashSessionAdjustmentModel { CashSessionId = session.Id, Direction = CashAdjustmentDirection.IN,
            Status = CashAdjustmentStatus.PENDING_APPROVAL, Amount = 999 });
        await db.SaveChangesAsync();
        var report = await new ReportsService(db, new Clock()).GetStaffCashReportAsync(Query("cash"));
        var row = Assert.Single(report.Rows.Items);
        Assert.Equal(300, row.Amount);
        Assert.Equal(100, row.SecondaryAmount);
        Assert.Equal(1250, row.ThirdAmount);
        Assert.Null(row.FourthAmount);
        Assert.Null(row.FifthAmount);
    }

    [Fact]
    public async Task Attendance_and_payroll_use_work_dates_and_approved_periods_without_duplicate_payment_rows()
    {
        await using var db = Database();
        var employee = new EmployeeModel { FullName = "Nhân viên Mai" };
        var period = new PayrollPeriodModel { Year = 2026, Month = 12, PeriodKey = "12/2026",
            Status = PayrollPeriodStatus.APPROVED_UNPAID, ApprovedAt = Now };
        var draft = new PayrollPeriodModel { Year = 2026, Month = 12, Status = PayrollPeriodStatus.DRAFT };
        db.AddRange(employee, period, draft);
        db.Add(new EmployeeWorkRecordModel { EmployeeId = employee.Id, WorkDate = new DateOnly(2026,12,22),
            CheckInAt = Now, WorkedMinutes = 360, OvertimeMinutes = 60 });
        db.Add(new EmployeeWorkRecordModel { EmployeeId = employee.Id, WorkDate = new DateOnly(2026,12,21), WorkedMinutes = 999 });
        db.Add(new PayrollEntryModel { EmployeeId = employee.Id, PayrollPeriodId = period.Id, NetPay = 500,
            PayoutStatus = WorkRecordPaymentStatus.PAID });
        db.Add(new PayrollEntryModel { EmployeeId = employee.Id, PayrollPeriodId = period.Id, NetPay = 300 });
        db.Add(new PayrollEntryModel { EmployeeId = employee.Id, PayrollPeriodId = draft.Id, NetPay = 999 });
        await db.SaveChangesAsync();
        var service = new ReportsService(db, new Clock());
        var attendance = await service.GetStaffCashReportAsync(Query("attendance"));
        Assert.Equal(360, attendance.Totals.Amount);
        Assert.Equal(60, attendance.Totals.SecondaryAmount);
        var payroll = await service.GetStaffCashReportAsync(Query("payroll"));
        Assert.Equal(800, payroll.Totals.Amount);
        Assert.Equal(500, payroll.Totals.SecondaryAmount);
        Assert.Equal(300, payroll.Totals.ThirdAmount);
    }

    [Fact]
    public async Task Extensions_are_events_and_overdue_is_live_not_limited_to_creation_period()
    {
        await using var db = Database();
        var title = new TitleModel { Name = "Thuê" };
        var edition = new EditionModel { TitleId = title.Id };
        var copy = new BookCopyModel { EditionId = edition.Id };
        var slip = new RentalSlipModel { Status = RentalSlipStatus.ACTIVE, ActivatedAt = Now.AddMonths(-1) };
        var line = new RentalLineModel { CopyId = copy.Id, SlipId = slip.Id, Status = RentalLineStatus.RENTING,
            DueAt = Now.AddMinutes(-1), DepositAmount = 700 };
        db.AddRange(title, edition, copy, slip, line,
            new RentalExtensionModel { RentalLineId = line.Id, ExtendedAt = Now, DaysAdded = 3, ExtensionFee = 60 });
        await db.SaveChangesAsync();
        var service = new ReportsService(db, new Clock());
        Assert.Empty((await service.GetRentalsReportAsync(Query("loans"))).Rows.Items);
        var extensions = await service.GetRentalsReportAsync(Query("extensions"));
        Assert.Equal(3, extensions.Totals.Quantity);
        Assert.Equal(60, extensions.Totals.Amount);
        var overdue = await service.GetRentalsReportAsync(Query("overdue"));
        Assert.Single(overdue.Rows.Items);
        Assert.Equal(700, overdue.Totals.Amount);
    }

    [Fact]
    public async Task Variances_only_count_closed_counts_with_actual_difference()
    {
        await using var db = Database();
        var title = new TitleModel { Name = "Kiểm kê" };
        var edition = new EditionModel { TitleId = title.Id };
        var copy = new BookCopyModel { EditionId = edition.Id, CostPrice = 80 };
        db.AddRange(title, edition, copy);
        foreach (var (status, variance) in new[] {
            (InventoryCountStatus.CLOSED, InventoryVarianceType.MISSING),
            (InventoryCountStatus.CLOSED, InventoryVarianceType.NONE),
            (InventoryCountStatus.IN_PROGRESS, InventoryVarianceType.MISSING) })
        {
            var count = new InventoryCountModel { Status = status, ClosedAt = Now };
            db.AddRange(count, new InventoryCountLineModel { CountId = count.Id, CopyId = copy.Id, VarianceType = variance });
        }
        await db.SaveChangesAsync();
        var result = await new ReportsService(db, new Clock()).GetInventoryReportAsync(Query("variances"));
        Assert.Single(result.Rows.Items);
        Assert.Equal(80, result.Totals.Amount);
    }

    [Fact]
    public async Task Invalid_view_and_period_are_rejected()
    {
        await using var db = Database();
        var service = new ReportsService(db, new Clock());
        await Assert.ThrowsAsync<BadRequestException>(() => service.GetSalesReportAsync(Query("unknown")));
        await Assert.ThrowsAsync<BadRequestException>(() => service.GetSalesReportAsync(Query() with { To = new DateOnly(2026,12,21) }));
        await Assert.ThrowsAsync<BadRequestException>(() => service.GetSalesReportAsync(Query() with { From = new DateOnly(2020,1,1) }));
    }
}
