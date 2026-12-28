using System.Text.Json;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.HrShiftDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace backend.src.Services;

public sealed class HrShiftService(AppDbContext db, AuditLogService audit, TimeProvider clock)
{
    public async Task<PagedResult<ShiftDto>> ListAsync(ShiftQuery query, CancellationToken ct = default)
    {
        if (query.From > query.To) throw new BadRequestException("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.");
        var records = db.EmployeeWorkRecords.AsNoTracking();
        if (query.EmployeeId is Guid id) records = records.Where(r => r.EmployeeId == id);
        if (query.From is DateOnly fromDate) records = records.Where(r => r.WorkDate >= fromDate);
        if (query.To is DateOnly toDate) records = records.Where(r => r.WorkDate <= toDate);
        if (query.Status is AttendanceStatus status) records = records.Where(r => r.AttendanceStatus == status);

        var total = await records.CountAsync(ct);
        var offset = ((long)query.Page - 1) * query.PageSize;
        if (offset >= total) return new([], total, query.Page, query.PageSize);
        var items = await records.OrderByDescending(r => r.WorkDate).ThenByDescending(r => r.ShiftNo)
            .ThenBy(r => r.EmployeeId).Skip((int)offset).Take(query.PageSize)
            .Select(r => new ShiftDto(r.Id, r.EmployeeId, r.WorkDate, r.ShiftNo, r.CheckInAt, r.CheckOutAt,
                r.AttendanceStatus, r.WorkedMinutes, r.OvertimeMinutes)).ToListAsync(ct);
        return new(items, total, query.Page, query.PageSize);
    }

    public async Task<AttendancePeriodDto> ListAttendanceAsync(AttendanceQuery query, CancellationToken ct = default)
    {
        var today = VietnamTimeHelper.TodayVietnam(clock.GetUtcNow().UtcDateTime);
        var (year, month, periodKey) = query.PeriodKey is null
            ? (today.Year, today.Month, PayrollHelper.BuildPeriodKey(today.Year, today.Month))
            : PayrollHelper.ParsePeriodKey(query.PeriodKey);
        var (_, _, from, to) = VietnamTimeHelper.GetMonthRangeUtc(year, month);
        var records = db.EmployeeWorkRecords.AsNoTracking().Where(r => r.WorkDate >= from && r.WorkDate <= to);
        if (query.EmployeeId is Guid id) records = records.Where(r => r.EmployeeId == id);
        if (query.Status is AttendanceStatus status) records = records.Where(r => r.AttendanceStatus == status);

        var totals = await records.GroupBy(_ => 1).Select(group => new
        {
            Count = group.Count(),
            Employees = group.Select(r => r.EmployeeId).Distinct().Count(),
            WorkedDays = group.Where(r => r.CheckInAt != null && r.CheckOutAt != null).Select(r => r.WorkDate).Distinct().Count(),
            Worked = group.Sum(r => r.WorkedMinutes),
            Overtime = group.Sum(r => Math.Max(0, r.WorkedMinutes - PayrollHelper.StandardShiftMinutes)),
            Late = group.Count(r => r.AttendanceStatus == AttendanceStatus.LATE),
            MissingCheckout = group.Count(r => r.CheckInAt != null && r.CheckOutAt == null)
        }).SingleOrDefaultAsync(ct);
        var summary = totals is null ? new AttendanceSummaryDto(0, 0, 0, 0, 0, 0)
            : new(totals.Employees, totals.WorkedDays, totals.Worked - totals.Overtime, totals.Overtime, totals.Late, totals.MissingCheckout);

        var totalCount = totals?.Count ?? 0;
        var offset = ((long)query.Page - 1) * query.PageSize;
        List<AttendanceRowDto> items = offset >= totalCount ? [] : await (
            from record in records
            join employee in db.Employees.AsNoTracking() on record.EmployeeId equals employee.Id
            orderby record.WorkDate descending, record.ShiftNo descending, record.EmployeeId
            let overtime = Math.Max(0, record.WorkedMinutes - PayrollHelper.StandardShiftMinutes)
            select new AttendanceRowDto(record.Id, employee.Id, employee.FullName, employee.EmployeeCode,
                record.WorkDate, record.ShiftNo, record.CheckInAt, record.CheckOutAt, record.AttendanceStatus,
                record.WorkedMinutes, record.WorkedMinutes - overtime, overtime)
        ).Skip((int)offset).Take(query.PageSize).ToListAsync(ct);
        return new(periodKey, from, to, summary, new(items, totalCount, query.Page, query.PageSize));
    }

    public async Task<ShiftDto> CreateAsync(CreateShiftRequest request, AuditLogContext context, CancellationToken ct = default)
    {
        if (request.EmployeeId == Guid.Empty || request.WorkDate == default || request.ShiftNo < 1)
            throw new BadRequestException("Cần chọn nhân viên, ngày làm và số ca hợp lệ.");
        var status = await db.Employees.Where(e => e.Id == request.EmployeeId)
            .Select(e => (EmployeeStatus?)e.Status).SingleOrDefaultAsync(ct)
            ?? throw new NotFoundException("Không tìm thấy nhân viên.");
        if (status != EmployeeStatus.ACTIVE) throw new ConflictException("Nhân viên không hoạt động.");
        await EnsureOpenPeriodAsync(request.WorkDate, ct);

        const string duplicate = "Nhân viên đã có ca này trong ngày.";
        if (await db.EmployeeWorkRecords.AnyAsync(r => r.EmployeeId == request.EmployeeId
            && r.WorkDate == request.WorkDate && r.ShiftNo == request.ShiftNo, ct))
            throw new ConflictException(duplicate);

        var record = new EmployeeWorkRecordModel
        {
            EmployeeId = request.EmployeeId, WorkDate = request.WorkDate, ShiftNo = request.ShiftNo,
            AttendanceStatus = AttendanceStatus.INCOMPLETE
        };
        db.EmployeeWorkRecords.Add(record);
        var result = Snapshot(record);
        try
        {
            // The audit service saves both entries in the same DbContext.
            await audit.CreateAuditLogEntryAsync(new("CREATE_SHIFT", "employee_work_record", record.Id,
                null, result, "Tạo bản ghi ca", context), ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_employee_work_records_EmployeeId_WorkDate_ShiftNo" })
        {
            throw new ConflictException(duplicate);
        }
        return result;
    }

    public async Task DeleteAsync(Guid id, AuditLogContext context, CancellationToken ct = default)
    {
        await using var transaction = db.Database.IsRelational() ? await db.Database.BeginTransactionAsync(ct) : null;
        var record = await GetLockedRecordAsync(id, ct);
        await EnsureOpenPeriodAsync(record.WorkDate, ct);
        if (record.AttendanceStatus != AttendanceStatus.INCOMPLETE || record.CheckInAt != null || record.CheckOutAt != null
            || record.WorkedMinutes != 0 || record.OvertimeMinutes != 0 || record.ApprovedBy != null
            || record.ApprovedAt != null || record.AdjustmentReason != null)
            throw new ConflictException("Không thể gỡ phân công đã có dữ liệu chấm công hoặc điều chỉnh.");
        if (record.PaymentStatus != WorkRecordPaymentStatus.UNPAID || record.ShiftSalary != 0
            || await db.Payments.AnyAsync(p => p.WorkRecordId == id, ct))
            throw new ConflictException("Không thể gỡ phân công đã phát sinh lương hoặc thanh toán.");
        if (await db.HrRequests.AnyAsync(r => r.Status == HrRequestStatus.PENDING && r.ApplyDate == record.WorkDate
            && ((r.RequesterId == record.EmployeeId && r.ShiftNo == record.ShiftNo)
                || (r.ReplacementEmployeeId == record.EmployeeId && r.TargetShiftNo == record.ShiftNo)), ct))
            throw new ConflictException("Ca đang có yêu cầu nhân sự chờ duyệt.");

        db.EmployeeWorkRecords.Remove(record);
        await audit.CreateAuditLogEntryAsync(new("DELETE_SHIFT", "employee_work_record", id,
            record, null, "Gỡ phân công ca", context), ct);
        if (transaction != null) await transaction.CommitAsync(ct);
    }

    public async Task<ShiftDto> PunchAsync(Guid id, bool checkIn, AuditLogContext context, CancellationToken ct = default)
    {
        if (context.ActorId is not Guid actorId) throw new UnauthorizedException("Cần đăng nhập để chấm công.");
        await using var transaction = db.Database.IsRelational() ? await db.Database.BeginTransactionAsync(ct) : null;
        // Serialize punches across different shifts of the same employee.
        if (db.Database.IsNpgsql())
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT 1 FROM employee WHERE \"Id\" = {actorId} FOR UPDATE", ct);

        var record = await GetLockedRecordAsync(id, ct);
        if (record.EmployeeId != actorId) throw new ForbiddenException("Chỉ được chấm công ca của mình.");
        await EnsureOpenPeriodAsync(record.WorkDate, ct);
        if (record.PaymentStatus != WorkRecordPaymentStatus.UNPAID || record.ApprovedAt != null || record.ApprovedBy != null
            || record.AttendanceStatus is AttendanceStatus.LEAVE or AttendanceStatus.ABSENT)
            throw new ConflictException("Ca đã khóa hoặc không thể chấm công.");

        var now = clock.GetUtcNow().UtcDateTime;
        if (checkIn && record.WorkDate != VietnamTimeHelper.TodayVietnam(now))
            throw new ConflictException("Chỉ được vào ca trong ngày làm việc theo giờ Việt Nam.");
        if (record.CheckOutAt.HasValue) throw new ConflictException("Ca đã ghi nhận giờ ra.");
        var before = Snapshot(record);
        if (checkIn)
        {
            if (record.CheckInAt.HasValue) throw new ConflictException("Ca đã ghi nhận giờ vào.");
            if (await PayrollHelper.OpenShifts(db, now).AnyAsync(r => r.EmployeeId == actorId, ct))
                throw new ConflictException("Hãy kết thúc ca đang làm trước khi vào ca khác.");
            record.CheckInAt = now;
            record.AttendanceStatus = AttendanceStatus.INCOMPLETE;
            record.WorkedMinutes = record.OvertimeMinutes = 0;
        }
        else
        {
            if (record.CheckInAt is not DateTime start) throw new ConflictException("Chưa ghi nhận giờ vào ca.");
            if (start > now || VietnamTimeHelper.TodayVietnam(start) != record.WorkDate)
                throw new ConflictException("Giờ vào ca không hợp lệ. Vui lòng gửi giải trình.");
            if (now - start > TimeSpan.FromHours(24))
                throw new ConflictException("Đã quá 24 giờ từ khi vào ca. Vui lòng gửi giải trình.");
            record.CheckOutAt = now;
            record.WorkedMinutes = (int)(now - start).TotalMinutes;
            record.OvertimeMinutes = PayrollHelper.GetOvertimeMinutes(record.WorkedMinutes);
            if (record.AttendanceStatus != AttendanceStatus.LATE) record.AttendanceStatus = AttendanceStatus.PRESENT;
        }
        record.UpdatedAt = now;
        var after = Snapshot(record);
        await audit.CreateAuditLogEntryAsync(new(checkIn ? "SHIFT_CHECK_IN" : "SHIFT_CHECK_OUT", "employee_work_record",
            id, before, after, checkIn ? "Vào ca" : "Ra ca", context), ct);
        if (transaction != null) await transaction.CommitAsync(ct);
        return after;
    }

    private const string PublishedWeeksSettingKey = "hr.shifts.published_weeks_v1";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private sealed record PublishedWeekRecord(DateTime PublishedAtUtc, Guid? PublishedBy, string? PublishedByName, int ShiftCount);

    public async Task<RosterPublishStatusDto> GetRosterPublishStatusAsync(DateOnly weekStart, CancellationToken ct = default)
    {
        var weekKey = weekStart.ToString("yyyy-MM-dd");
        var weekEnd = weekStart.AddDays(6);
        var shiftCount = await db.EmployeeWorkRecords.AsNoTracking()
            .CountAsync(r => r.WorkDate >= weekStart && r.WorkDate <= weekEnd, ct);

        var map = await LoadPublishedWeeksAsync(ct);
        if (map.TryGetValue(weekKey, out var entry))
        {
            return new RosterPublishStatusDto(weekStart, true, entry.PublishedAtUtc, entry.PublishedBy, entry.PublishedByName, shiftCount);
        }

        return new RosterPublishStatusDto(weekStart, false, null, null, null, shiftCount);
    }

    public async Task<RosterPublishStatusDto> PublishRosterAsync(DateOnly weekStart, AuditLogContext context, CancellationToken ct = default)
    {
        if (weekStart == default) throw new BadRequestException("Cần chọn ngày bắt đầu tuần hợp lệ.");
        var weekKey = weekStart.ToString("yyyy-MM-dd");
        var weekEnd = weekStart.AddDays(6);
        var shiftCount = await db.EmployeeWorkRecords.AsNoTracking()
            .CountAsync(r => r.WorkDate >= weekStart && r.WorkDate <= weekEnd, ct);

        var now = clock.GetUtcNow().UtcDateTime;
        var publisherName = context.ActorId is Guid actorId
            ? await db.Employees.AsNoTracking().Where(e => e.Id == actorId).Select(e => e.FullName).FirstOrDefaultAsync(ct)
            : null;

        var map = await LoadPublishedWeeksAsync(ct);
        var record = new PublishedWeekRecord(now, context.ActorId, publisherName, shiftCount);
        map[weekKey] = record;

        var setting = await db.SystemSettings.SingleOrDefaultAsync(s => s.Key == PublishedWeeksSettingKey, ct);
        var serialized = JsonSerializer.Serialize(map, JsonOptions);
        if (setting is null)
        {
            db.SystemSettings.Add(new SystemSettingModel
            {
                Key = PublishedWeeksSettingKey,
                Value = shiftCount,
                Description = serialized,
                UpdatedBy = context.ActorId,
                UpdatedAt = now
            });
        }
        else
        {
            setting.Value = shiftCount;
            setting.Description = serialized;
            setting.UpdatedBy = context.ActorId;
            setting.UpdatedAt = now;
        }

        await audit.CreateAuditLogEntryAsync(new(
            "HR_ROSTER_PUBLISHED",
            "hr_roster",
            Guid.Empty,
            null,
            new { WeekStart = weekKey, WeekEnd = weekEnd.ToString("yyyy-MM-dd"), ShiftCount = shiftCount },
            $"Công bố lịch phân ca tuần {weekStart:dd/MM/yyyy} – {weekEnd:dd/MM/yyyy}",
            context), ct);

        return new RosterPublishStatusDto(weekStart, true, now, context.ActorId, publisherName, shiftCount);
    }

    private async Task<Dictionary<string, PublishedWeekRecord>> LoadPublishedWeeksAsync(CancellationToken ct)
    {
        var setting = await db.SystemSettings.AsNoTracking()
            .SingleOrDefaultAsync(s => s.Key == PublishedWeeksSettingKey, ct);
        if (string.IsNullOrWhiteSpace(setting?.Description))
            return new Dictionary<string, PublishedWeekRecord>(StringComparer.Ordinal);
        try
        {
            return JsonSerializer.Deserialize<Dictionary<string, PublishedWeekRecord>>(setting.Description, JsonOptions)
                ?? new Dictionary<string, PublishedWeekRecord>(StringComparer.Ordinal);
        }
        catch (JsonException)
        {
            return new Dictionary<string, PublishedWeekRecord>(StringComparer.Ordinal);
        }
    }

    private static ShiftDto Snapshot(EmployeeWorkRecordModel r) => new(r.Id, r.EmployeeId, r.WorkDate, r.ShiftNo,
        r.CheckInAt, r.CheckOutAt, r.AttendanceStatus, r.WorkedMinutes, r.OvertimeMinutes);

    private async Task<EmployeeWorkRecordModel> GetLockedRecordAsync(Guid id, CancellationToken ct)
    {
        if (db.Database.IsNpgsql())
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT 1 FROM employee_work_records WHERE \"Id\" = {id} FOR UPDATE", ct);
        return await db.EmployeeWorkRecords.SingleOrDefaultAsync(r => r.Id == id, ct)
            ?? throw new NotFoundException("Không tìm thấy phân công.");
    }

    private async Task EnsureOpenPeriodAsync(DateOnly date, CancellationToken ct)
    {
        if (await db.PayrollPeriods.AnyAsync(p => p.Year == date.Year && p.Month == date.Month
            && p.Status != PayrollPeriodStatus.DRAFT, ct))
            throw new ConflictException("Kỳ lương đã duyệt.");
    }
}
