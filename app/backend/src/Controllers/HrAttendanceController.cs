using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using backend.src.Configurations;
using backend.src.Dto.HrShiftDto;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Mvc;

namespace backend.src.Controllers;

[ApiController]
[Route("api/hr/attendance")]
[Permission("ADMIN,CASHIER,INVENTORY_MANAGER")]
public sealed class HrAttendanceController(HrShiftService service) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<AttendancePeriodDto>> List([FromQuery] AttendanceQuery query, CancellationToken ct)
    {
        if (!Guid.TryParse(User.FindFirstValue(JwtRegisteredClaimNames.Sub), out var actorId)) return Unauthorized();
        if (!User.IsInRole(nameof(RoleName.ADMIN)))
        {
            if (query.EmployeeId.HasValue && query.EmployeeId != actorId) return Forbid();
            query = query with { EmployeeId = actorId };
        }
        return await service.ListAttendanceAsync(query, ct);
    }
}
