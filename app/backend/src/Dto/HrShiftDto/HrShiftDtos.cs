using System.ComponentModel.DataAnnotations;
using backend.src.Models.Enums;

namespace backend.src.Dto.HrShiftDto;

public sealed record ShiftQuery(Guid? EmployeeId = null, DateOnly? From = null, DateOnly? To = null,
    AttendanceStatus? Status = null, [Range(1, int.MaxValue)] int Page = 1, [Range(1, 100)] int PageSize = 20);

public sealed record CreateShiftRequest(Guid EmployeeId, DateOnly WorkDate, [Range(1, short.MaxValue)] short ShiftNo);

public sealed record ShiftDto(Guid Id, Guid EmployeeId, DateOnly WorkDate, short ShiftNo,
    DateTime? CheckInAt, DateTime? CheckOutAt, AttendanceStatus AttendanceStatus, int WorkedMinutes, int OvertimeMinutes);

public sealed record PublishRosterRequest(DateOnly WeekStart);

public sealed record RosterPublishStatusDto(
    DateOnly WeekStart,
    bool IsPublished,
    DateTime? PublishedAtUtc,
    Guid? PublishedBy,
    string? PublishedByName,
    int ShiftCount);
