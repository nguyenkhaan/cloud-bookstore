using System.Net;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.BuybackDto;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

/// <summary>CONFIG-001, BUY-004, BUY-005: buyback limits and grade ranges come from settings, not constants.</summary>
public sealed class BuybackPolicyTests
{
    private static AppDbContext CreateDb() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase($"buyback-policy-{Guid.NewGuid()}").Options);

    private static SystemSettingsService Settings(AppDbContext db)
        => new(db, TimeProvider.System, new EphemeralDataProtectionProvider(), new(db));

    private static UpdateBuybackPolicyRequest Request(long single, long slip, IReadOnlyList<BuybackGradeRuleDto>? grades = null)
        => new(single, slip, grades ?? BuybackPolicyHelper.DefaultGrades, "Điều chỉnh hạn mức");

    [Fact]
    public async Task Defaults_follow_the_business_rules_price_table()
    {
        await using var db = CreateDb();
        var policy = await Settings(db).GetBuybackPolicyAsync();

        Assert.Equal(200_000, policy.SingleItemApprovalLimit);
        Assert.Equal(1_000_000, policy.SlipTotalApprovalLimit);
        Assert.Equal(["A", "B", "C", "D"], policy.Grades.Select(g => g.Grade));
        var a = policy.Grades[0];
        Assert.Equal((35m, 45m, false), (a.MinPctOfCover, a.MaxPctOfCover, a.WarnReject));
        Assert.True(policy.Grades[3].WarnReject);
    }

    [Fact]
    public async Task Update_persists_values_and_writes_history()
    {
        await using var db = CreateDb();
        var settings = Settings(db);
        var grades = BuybackPolicyHelper.DefaultGrades.Select(g => g.Grade == "B" ? g with { MinPctOfCover = 25, MaxPctOfCover = 32 } : g).ToArray();

        var saved = await settings.UpdateBuybackPolicyAsync(Request(300_000, 2_000_000, grades), Guid.NewGuid());

        Assert.Equal(300_000, saved.SingleItemApprovalLimit);
        Assert.Equal(2_000_000, saved.SlipTotalApprovalLimit);
        Assert.Equal(32m, saved.Grades.Single(g => g.Grade == "B").MaxPctOfCover);
        Assert.Single(await settings.GetHistoryAsync("buyback"));
    }

    [Theory]
    [InlineData(0, 1_000_000)]
    [InlineData(500_000, 100_000)]
    public async Task Update_rejects_invalid_limits(long single, long slip)
    {
        await using var db = CreateDb();
        await Assert.ThrowsAsync<BadRequestException>(() => Settings(db).UpdateBuybackPolicyAsync(Request(single, slip), null));
    }

    [Fact]
    public async Task Update_rejects_missing_or_inverted_grade_ranges()
    {
        await using var db = CreateDb();
        var settings = Settings(db);
        await Assert.ThrowsAsync<BadRequestException>(() =>
            settings.UpdateBuybackPolicyAsync(Request(200_000, 1_000_000, BuybackPolicyHelper.DefaultGrades.Take(3).ToArray()), null));
        var inverted = BuybackPolicyHelper.DefaultGrades.Select(g => g.Grade == "A" ? g with { MinPctOfCover = 50, MaxPctOfCover = 40 } : g).ToArray();
        await Assert.ThrowsAsync<BadRequestException>(() => settings.UpdateBuybackPolicyAsync(Request(200_000, 1_000_000, inverted), null));
    }

    [Fact]
    public async Task Buyback_approval_uses_configured_limit_and_real_drawer_balance()
    {
        await using var db = CreateDb();
        var employeeId = Guid.NewGuid();
        var roleId = Guid.NewGuid();
        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();
        db.Roles.Add(new RoleModel { Id = roleId, RoleName = RoleName.CASHIER, IsActive = true });
        db.Employees.Add(new EmployeeModel { Id = employeeId, Email = "c@cloud.io", FullName = "Cashier", Password = "x", Phone = "0900000009", RoleId = roleId, Status = EmployeeStatus.ACTIVE });
        db.Titles.Add(new TitleModel { Id = titleId, Name = "Sách thử", IsActive = true });
        db.Editions.Add(new EditionModel { Id = editionId, TitleId = titleId, CoverPrice = 100_000, IsActive = true });
        db.CashSessions.Add(new CashSessionModel { Id = Guid.NewGuid(), OpenedBy = employeeId, OpeningBalance = 750_000, Status = CashSessionStatus.OPEN });
        await db.SaveChangesAsync();

        // 150.000đ is under the default 200.000đ limit, but over a configured 100.000đ limit.
        await Settings(db).UpdateBuybackPolicyAsync(Request(100_000, 1_000_000), employeeId);

        var service = new CustomerBuybackService(db, new AuditLogService(db));
        var created = await service.CreateBuybackAsync(
            new CreateCustomerBuybackRequest(
                SellerName: "Người bán",
                SellerPhone: "0918000111",
                ExceedReason: "Ấn bản hiếm",
                CompleteImmediately: false,
                Lines: [new CreateCustomerBuybackLineRequest(editionId, null, null, ConditionGrade.A, AgreedBuyPrice: 150_000, ExpectedSellingPrice: 0, Quantity: 1)]),
            isAdmin: false,
            new AuditLogContext(employeeId, IPAddress.Loopback));

        Assert.True(created.NeedsApproval);
        Assert.True(Assert.Single(created.Lines).OverSingleLimit);
        Assert.Equal(750_000, created.CashDrawerBefore);
        Assert.Equal(600_000, created.CashDrawerAfter);
    }
}
