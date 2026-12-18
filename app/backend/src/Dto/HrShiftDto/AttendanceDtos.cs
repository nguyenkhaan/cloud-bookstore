using System.ComponentModel.DataAnnotations;
using backend.src.Dto.Common;
using backend.src.Models.Enums;

namespace backend.src.Dto.HrShiftDto;

public sealed record AttendanceQuery(string? PeriodKey = null, Guid? EmployeeId = null,
    AttendanceStatus? Status = null, [Range(1, int.MaxValue)] int Page = 1, [Range(1, 100)] int PageSize = 20);

public sealed record AttendanceRowDto(Guid Id, Guid EmployeeId, string EmployeeName, string? EmployeeCode,
    DateOnly WorkDate, short ShiftNo, DateTime? CheckInAt, DateTime? CheckOutAt, AttendanceStatus AttendanceStatus,
    int WorkedMinutes, int StandardMinutes, int OvertimeMinutes);

public sealed record AttendanceSummaryDto(int EmployeeCount, int WorkedDays, int StandardMinutes, int OvertimeMinutes,
    int LateShifts, int MissingCheckoutShifts);

public sealed record AttendancePeriodDto(string PeriodKey, DateOnly From, DateOnly To,
    AttendanceSummaryDto Summary, PagedResult<AttendanceRowDto> Records);
