using backend.src.Data;
using backend.src.Dto.ReportDto;
using backend.src.Services.ReportServices;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Xunit;

namespace backend.Tests.Services;

public sealed class BusinessReportsPostgresTests
{
    private sealed class ReportPostgresFactAttribute : FactAttribute
    {
        public ReportPostgresFactAttribute()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("CLOUDBOOK_REPORTS_TEST_POSTGRES")))
                Skip = "Set CLOUDBOOK_REPORTS_TEST_POSTGRES for disposable PostgreSQL report query tests.";
        }
    }

    [ReportPostgresFact]
    public async Task Every_report_view_executes_filters_aggregate_and_pagination_on_postgres()
    {
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("CLOUDBOOK_REPORTS_TEST_POSTGRES"))
        { Database = $"report_tests_{Guid.NewGuid():N}", Pooling = false };
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(connection.ConnectionString).Options);
        try
        {
            await db.Database.EnsureCreatedAsync();
            var service = new ReportsService(db, TimeProvider.System);
            var query = new BusinessReportQuery(Search: "sách", Title: "sách", Category: "truyện", Employee: "mai", PageSize: 1, Status: "PAID");
            Assert.Empty((await service.GetSalesReportAsync(query)).Rows.Items);
            foreach (var view in new[] { "loans", "extensions", "overdue", "settlements" })
                Assert.Empty((await service.GetRentalsReportAsync(query with { View = view })).Rows.Items);
            foreach (var view in new[] { "stock", "receipts", "variances" })
                Assert.Empty((await service.GetInventoryReportAsync(query with { View = view })).Rows.Items);
            foreach (var view in new[] { "attendance", "payroll", "cash" })
                Assert.Empty((await service.GetStaffCashReportAsync(query with { View = view })).Rows.Items);
        }
        finally { await db.Database.EnsureDeletedAsync(); }
    }

    [Fact]
    public async Task Every_report_view_executes_readonly_against_configured_postgres_when_enabled()
    {
        var cs = Environment.GetEnvironmentVariable("CLOUDBOOK_REPORTS_READONLY_POSTGRES");
        if (string.IsNullOrWhiteSpace(cs)) return;

        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(cs).Options);
        var service = new ReportsService(db, TimeProvider.System);
        var baseQuery = new BusinessReportQuery(
            From: new DateOnly(2026, 12, 1),
            To: new DateOnly(2026, 12, 22),
            Page: 1,
            PageSize: 20);

        Assert.NotNull(await service.GetSalesReportAsync(baseQuery with { View = "sales" }));
        foreach (var view in new[] { "loans", "extensions", "overdue", "settlements" })
            Assert.NotNull(await service.GetRentalsReportAsync(baseQuery with { View = view }));
        foreach (var view in new[] { "receipts", "stock", "variances" })
            Assert.NotNull(await service.GetInventoryReportAsync(baseQuery with { View = view }));
        foreach (var view in new[] { "attendance", "payroll", "cash" })
            Assert.NotNull(await service.GetStaffCashReportAsync(baseQuery with { View = view }));
    }
}
