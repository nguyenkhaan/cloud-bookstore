using System.Security.Claims;
using backend.src.Controllers;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.HrShiftDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public sealed class HrShiftTests
{
    private static AppDbContext NewDb() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    [Theory]
    [InlineData("CASHIER")]
    [InlineData("INVENTORY_MANAGER")]
    [InlineData("ADMIN")]
    public async Task List_scopes_rows_and_totals_before_paging(string role)
    {
        await using var db = NewDb();
        var actor = Guid.NewGuid();
        var other = Guid.NewGuid();
        var date = new DateOnly(2026, 12, 1);
        db.EmployeeWorkRecords.AddRange(
            new() { EmployeeId = actor, WorkDate = date, ShiftNo = 1 },
            new() { EmployeeId = actor, WorkDate = date, ShiftNo = 2 },
            new() { EmployeeId = other, WorkDate = date, ShiftNo = 3 });
        await db.SaveChangesAsync();
        var controller = new HrShiftsController(new(db, new(db), TimeProvider.System))
        {
            ControllerContext = new() { HttpContext = new DefaultHttpContext() }
        };
        controller.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim("sub", actor.ToString()), new Claim("role", role)], "test", "sub", "role"));
        var result = (await controller.List(new(Page: 2, PageSize: 1), default)).Value!;
        Assert.Equal(role == "ADMIN" ? 3 : 2, result.TotalCount);
        Assert.Equal(role == "ADMIN" ? 2 : 1, Assert.Single(result.Items).ShiftNo);
        if (role == "ADMIN")
            Assert.Equal(other, Assert.Single((await controller.List(new(EmployeeId: other), default)).Value!.Items).EmployeeId);
        else
            Assert.IsType<ForbidResult>((await controller.List(new(EmployeeId: other), default)).Result);
    }

    [Fact]
    public async Task List_filters_before_counting_and_handles_pages_beyond_the_end()
    {
        await using var db = NewDb();
        var date = new DateOnly(2026, 12, 1);
        db.EmployeeWorkRecords.AddRange(
            new() { WorkDate = date, AttendanceStatus = AttendanceStatus.INCOMPLETE },
            new() { WorkDate = date.AddDays(1), AttendanceStatus = AttendanceStatus.INCOMPLETE },
            new() { WorkDate = date, AttendanceStatus = AttendanceStatus.PRESENT });
        await db.SaveChangesAsync();
        var service = new HrShiftService(db, new(db), TimeProvider.System);
        var query = new ShiftQuery(From: date, To: date, Status: AttendanceStatus.INCOMPLETE);
        var result = await service.ListAsync(query);
        Assert.Equal(1, result.TotalCount);
        Assert.Equal(date, Assert.Single(result.Items).WorkDate);
        var last = await service.ListAsync(query with { Page = int.MaxValue });
        Assert.Empty(last.Items);
        Assert.Equal(1, last.TotalCount);
        await Assert.ThrowsAsync<BadRequestException>(() => service.ListAsync(query with { To = date.AddDays(-1) }));
    }

    [Theory]
    [InlineData("ADMIN", 2, 1)]
    [InlineData("CASHIER", 1, 0)]
    [InlineData("INVENTORY_MANAGER", 1, 0)]
    public async Task Attendance_scopes_monthly_summary_and_rows_before_paging(string role, int count, int missingCheckout)
    {
        await using var db = NewDb();
        var actor = new EmployeeModel { FullName = "Nhân viên", EmployeeCode = "NV-001" };
        var other = new EmployeeModel { FullName = "Quản lý" };
        db.Employees.AddRange(actor, other);
        var clock = new Clock { Now = new(2026, 11, 30, 18, 0, 0, TimeSpan.Zero) };
        var date = new DateOnly(2026, 12, 1);
        var checkIn = clock.Now.UtcDateTime;
        db.EmployeeWorkRecords.AddRange(
            new() { EmployeeId = actor.Id, WorkDate = date, CheckInAt = checkIn, CheckOutAt = checkIn.AddMinutes(330),
                WorkedMinutes = 330, AttendanceStatus = AttendanceStatus.LATE },
            new() { EmployeeId = other.Id, WorkDate = date, CheckInAt = checkIn, AttendanceStatus = AttendanceStatus.INCOMPLETE },
            new() { EmployeeId = actor.Id, WorkDate = date.AddDays(-1), WorkedMinutes = 300 });
        await db.SaveChangesAsync();
        var controller = new HrAttendanceController(new(db, new(db), clock))
        {
            ControllerContext = new() { HttpContext = new DefaultHttpContext() }
        };
        controller.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim("sub", actor.Id.ToString()), new Claim("role", role)], "test", "sub", "role"));

        var period = (await controller.List(new(PageSize: 1), default)).Value!;
        Assert.Equal("12/2026", period.PeriodKey);
        Assert.Equal(date, period.From);
        Assert.Equal(date.AddDays(30), period.To);
        Assert.Equal(count, period.Records.TotalCount);
        Assert.Single(period.Records.Items);
        Assert.Equal(new AttendanceSummaryDto(count, 1, 300, 30, 1, missingCheckout), period.Summary);

        var filter = new AttendanceQuery("2026-12", Status: AttendanceStatus.LATE);
        var filtered = (await controller.List(filter, default)).Value!;
        var row = Assert.Single(filtered.Records.Items);
        Assert.Equal("NV-001", row.EmployeeCode);
        Assert.Equal("Nhân viên", row.EmployeeName);
        Assert.Equal(30, row.OvertimeMinutes);
        Assert.Equal(0, filtered.Summary.MissingCheckoutShifts);
        var empty = (await controller.List(new("01/2027"), default)).Value!;
        Assert.Empty(empty.Records.Items);
        Assert.Equal(new AttendanceSummaryDto(0, 0, 0, 0, 0, 0), empty.Summary);
        await Assert.ThrowsAsync<BadRequestException>(() => controller.List(new("13/2026"), default));

        var otherEmployee = await controller.List(new(EmployeeId: other.Id), default);
        if (role == "ADMIN")
            Assert.Equal(other.Id, Assert.Single(otherEmployee.Value!.Records.Items).EmployeeId);
        else
            Assert.IsType<ForbidResult>(otherEmployee.Result);
    }

    [Fact]
    public async Task Create_requires_active_employee_open_period_and_unique_shift()
    {
        await using var db = NewDb();
        var employee = new EmployeeModel { Status = EmployeeStatus.LOCKED };
        db.Employees.Add(employee);
        await db.SaveChangesAsync();
        var service = new HrShiftService(db, new(db), TimeProvider.System);
        var audit = new AuditLogContext(Guid.NewGuid(), null);
        var request = new CreateShiftRequest(employee.Id, new(2026, 12, 1), 1);
        await Assert.ThrowsAsync<ConflictException>(() => service.CreateAsync(request, audit));
        employee.Status = EmployeeStatus.ACTIVE;
        await db.SaveChangesAsync();
        var shift = await service.CreateAsync(request, audit);
        Assert.Equal(AttendanceStatus.INCOMPLETE, shift.AttendanceStatus);
        Assert.Equal(0, shift.WorkedMinutes);
        Assert.Equal(shift.Id, Assert.Single(db.AuditLogs).EntityId);
        await Assert.ThrowsAsync<ConflictException>(() => service.CreateAsync(request, audit));
        await service.CreateAsync(request with { ShiftNo = 2 }, audit);
        db.PayrollPeriods.Add(new() { Year = 2026, Month = 12, Status = PayrollPeriodStatus.SETTLED });
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<ConflictException>(() => service.CreateAsync(request with { ShiftNo = 3 }, audit));
        Assert.Equal(2, db.EmployeeWorkRecords.Count());
        Assert.True(RolePermissionService.Defaults.Single(p => p.PermissionCode == "HrShifts.Create").AdminOnly);
    }

    [Fact]
    public async Task Delete_removes_only_selected_assignment_and_audits_before_state()
    {
        await using var db = NewDb();
        var first = new EmployeeWorkRecordModel { AttendanceStatus = AttendanceStatus.INCOMPLETE };
        var other = new EmployeeWorkRecordModel { EmployeeId = Guid.NewGuid() };
        db.EmployeeWorkRecords.AddRange(first, other);
        await db.SaveChangesAsync();
        var service = new HrShiftService(db, new(db), TimeProvider.System);
        var context = new AuditLogContext(Guid.NewGuid(), null);

        await service.DeleteAsync(first.Id, context);

        Assert.Equal(other.Id, Assert.Single(db.EmployeeWorkRecords).Id);
        var log = Assert.Single(db.AuditLogs);
        Assert.Equal(context.ActorId, log.ActorId);
        Assert.Equal(first.Id, log.EntityId);
        Assert.Contains(first.EmployeeId.ToString(), log.BeforeData);
        await Assert.ThrowsAsync<NotFoundException>(() => service.DeleteAsync(first.Id, context));
        Assert.True(RolePermissionService.Defaults.Single(p => p.PermissionCode == "HrShifts.Delete").AdminOnly);
    }

    [Theory]
    [InlineData("punch")]
    [InlineData("paid")]
    [InlineData("approved")]
    [InlineData("pending")]
    [InlineData("period")]
    public async Task Delete_preserves_protected_records(string reason)
    {
        await using var db = NewDb();
        var shift = new EmployeeWorkRecordModel
        {
            EmployeeId = Guid.NewGuid(), WorkDate = new(2026, 12, 1), AttendanceStatus = AttendanceStatus.INCOMPLETE
        };
        if (reason == "punch") shift.CheckInAt = DateTime.UtcNow;
        if (reason == "paid") shift.PaymentStatus = WorkRecordPaymentStatus.PAID;
        if (reason == "approved") shift.ApprovedAt = DateTime.UtcNow;
        if (reason == "pending") db.HrRequests.Add(new() { RequesterId = shift.EmployeeId, ApplyDate = shift.WorkDate });
        if (reason == "period") db.PayrollPeriods.Add(new() { Year = 2026, Month = 12, Status = PayrollPeriodStatus.SETTLED });
        db.EmployeeWorkRecords.Add(shift);
        await db.SaveChangesAsync();
        var service = new HrShiftService(db, new(db), TimeProvider.System);
        await Assert.ThrowsAsync<ConflictException>(() => service.DeleteAsync(shift.Id, new(Guid.NewGuid(), null)));
        Assert.Single(db.EmployeeWorkRecords);
        Assert.Empty(db.AuditLogs);
    }

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2026, 12, 16, 18, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }

    [Fact]
    public async Task Punch_uses_server_time_scopes_to_owner_and_rejects_duplicate_or_overlapping_punches()
    {
        await using var db = NewDb();
        var clock = new Clock();
        var service = new HrShiftService(db, new(db), clock);
        var owner = new AuditLogContext(Guid.NewGuid(), null);
        var shift = new EmployeeWorkRecordModel
        {
            EmployeeId = owner.ActorId!.Value, WorkDate = new(2026, 12, 17), AttendanceStatus = AttendanceStatus.INCOMPLETE
        };
        var next = new EmployeeWorkRecordModel
        {
            EmployeeId = shift.EmployeeId, WorkDate = shift.WorkDate, ShiftNo = 2, AttendanceStatus = AttendanceStatus.INCOMPLETE
        };
        db.EmployeeWorkRecords.AddRange(shift, next);
        await db.SaveChangesAsync();

        await Assert.ThrowsAsync<ForbiddenException>(() => service.PunchAsync(shift.Id, true, new(Guid.NewGuid(), null)));
        await Assert.ThrowsAsync<NotFoundException>(() => service.PunchAsync(Guid.NewGuid(), true, owner));
        await Assert.ThrowsAsync<ConflictException>(() => service.PunchAsync(shift.Id, false, owner));
        var start = await service.PunchAsync(shift.Id, true, owner);
        Assert.Equal(clock.Now.UtcDateTime, start.CheckInAt);
        Assert.Equal(AttendanceStatus.INCOMPLETE, start.AttendanceStatus);
        Assert.Equal(0, start.WorkedMinutes);
        await Assert.ThrowsAsync<ConflictException>(() => service.PunchAsync(shift.Id, true, owner));
        await Assert.ThrowsAsync<ConflictException>(() => service.PunchAsync(next.Id, true, owner));
        clock.Now = clock.Now.AddMinutes(321).AddSeconds(45);
        var end = await service.PunchAsync(shift.Id, false, owner);
        Assert.Equal(clock.Now.UtcDateTime, end.CheckOutAt);
        Assert.Equal(321, end.WorkedMinutes);
        Assert.Equal(21, end.OvertimeMinutes);
        Assert.Equal(AttendanceStatus.PRESENT, end.AttendanceStatus);
        await Assert.ThrowsAsync<ConflictException>(() => service.PunchAsync(shift.Id, false, owner));
        Assert.Equal(2, db.AuditLogs.Count());
        Assert.All(db.AuditLogs, log => { Assert.NotNull(log.BeforeData); Assert.NotNull(log.AfterData); });
        await service.PunchAsync(next.Id, true, owner);
    }

    [Theory]
    [InlineData("paid")]
    [InlineData("date")]
    [InlineData("period")]
    [InlineData("leave")]
    public async Task Punch_rejects_unavailable_shifts(string reason)
    {
        await using var db = NewDb();
        var record = new EmployeeWorkRecordModel
        {
            EmployeeId = Guid.NewGuid(), WorkDate = new(2026, 12, 17), AttendanceStatus = AttendanceStatus.INCOMPLETE
        };
        if (reason == "paid") record.PaymentStatus = WorkRecordPaymentStatus.PAID;
        if (reason == "date") record.WorkDate = record.WorkDate.AddDays(1);
        if (reason == "leave") record.AttendanceStatus = AttendanceStatus.LEAVE;
        if (reason == "period") db.PayrollPeriods.Add(new() { Year = 2026, Month = 12, Status = PayrollPeriodStatus.SETTLED });
        db.EmployeeWorkRecords.Add(record);
        await db.SaveChangesAsync();
        var service = new HrShiftService(db, new(db), new Clock());
        await Assert.ThrowsAsync<ConflictException>(() => service.PunchAsync(record.Id, true, new(record.EmployeeId, null)));
        Assert.Null(record.CheckInAt);
        Assert.Empty(db.AuditLogs);
    }

    [Theory]
    [InlineData(120)]
    [InlineData(1440)]
    public async Task Overnight_keeps_work_date_and_blocks_another_open_shift(int minutes)
    {
        await using var db = NewDb();
        var clock = new Clock { Now = new(2026, 12, 31, 16, 0, 0, TimeSpan.Zero) };
        var service = new HrShiftService(db, new(db), clock);
        var owner = new AuditLogContext(Guid.NewGuid(), null);
        var shift = new EmployeeWorkRecordModel
        {
            EmployeeId = owner.ActorId!.Value, WorkDate = new(2026, 12, 31), AttendanceStatus = AttendanceStatus.INCOMPLETE
        };
        var next = new EmployeeWorkRecordModel
        {
            EmployeeId = shift.EmployeeId, WorkDate = shift.WorkDate.AddDays(1), AttendanceStatus = AttendanceStatus.INCOMPLETE
        };
        db.EmployeeWorkRecords.AddRange(shift, next);
        await db.SaveChangesAsync();
        await service.PunchAsync(shift.Id, true, owner);
        clock.Now = clock.Now.AddMinutes(minutes);
        await Assert.ThrowsAsync<ConflictException>(() => service.PunchAsync(next.Id, true, owner));
        var result = await service.PunchAsync(shift.Id, false, owner);
        Assert.Equal(new DateOnly(2026, 12, 31), result.WorkDate);
        Assert.Equal(minutes, result.WorkedMinutes);
        await service.PunchAsync(next.Id, true, owner);
        clock.Now = clock.Now.AddHours(24).AddSeconds(1);
        await Assert.ThrowsAsync<ConflictException>(() => service.PunchAsync(next.Id, false, owner));
        Assert.Null(next.CheckOutAt);
        Assert.Equal(0, next.WorkedMinutes);
    }
}
