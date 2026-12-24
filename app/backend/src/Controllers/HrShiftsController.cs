using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using backend.src.Configurations;
using backend.src.Dto.Common;
using backend.src.Dto.HrShiftDto;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Mvc;

namespace backend.src.Controllers;

[ApiController]
[Route("api/hr/shifts")]
[Permission("ADMIN,CASHIER,INVENTORY_MANAGER")]
public sealed class HrShiftsController(HrShiftService service) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<PagedResult<ShiftDto>>> List([FromQuery] ShiftQuery query, CancellationToken ct)
    {
        if (!Guid.TryParse(User.FindFirstValue(JwtRegisteredClaimNames.Sub), out var actorId)) return Unauthorized();
        if (!User.IsInRole(nameof(RoleName.ADMIN)))
        {
            if (query.EmployeeId.HasValue && query.EmployeeId != actorId) return Forbid();
            query = query with { EmployeeId = actorId };
        }
        return await service.ListAsync(query, ct);
    }

    [HttpPost]
    [Microsoft.AspNetCore.Authorization.Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<ShiftDto>(StatusCodes.Status201Created)]
    public async Task<ActionResult<ShiftDto>> Create([FromBody] CreateShiftRequest request, CancellationToken ct)
    {
        if (!Guid.TryParse(User.FindFirstValue(JwtRegisteredClaimNames.Sub), out var actorId)) return Unauthorized();
        var shift = await service.CreateAsync(request, new(actorId, HttpContext.Connection.RemoteIpAddress), ct);
        return CreatedAtAction(nameof(List), new { employeeId = shift.EmployeeId, from = shift.WorkDate.ToString("yyyy-MM-dd"),
            to = shift.WorkDate.ToString("yyyy-MM-dd") }, shift);
    }

    [HttpDelete("{id:guid}")]
    [Microsoft.AspNetCore.Authorization.Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        if (!Guid.TryParse(User.FindFirstValue(JwtRegisteredClaimNames.Sub), out var actorId)) return Unauthorized();
        await service.DeleteAsync(id, new(actorId, HttpContext.Connection.RemoteIpAddress), ct);
        return NoContent();
    }

    [HttpGet("publish-status")]
    [ProducesResponseType<RosterPublishStatusDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<RosterPublishStatusDto>> GetPublishStatus([FromQuery] DateOnly weekStart, CancellationToken ct)
        => Ok(await service.GetRosterPublishStatusAsync(weekStart, ct));

    [HttpPost("publish")]
    [Microsoft.AspNetCore.Authorization.Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<RosterPublishStatusDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<RosterPublishStatusDto>> PublishRoster([FromBody] PublishRosterRequest request, CancellationToken ct)
    {
        if (!Guid.TryParse(User.FindFirstValue(JwtRegisteredClaimNames.Sub), out var actorId)) return Unauthorized();
        return Ok(await service.PublishRosterAsync(request.WeekStart, new(actorId, HttpContext.Connection.RemoteIpAddress), ct));
    }

    [HttpPost("{id:guid}/check-in")]
    public Task<ActionResult<ShiftDto>> CheckIn(Guid id, CancellationToken ct) =>
        Punch(id, checkIn: true, ct);

    [HttpPost("{id:guid}/check-out")]
    public Task<ActionResult<ShiftDto>> CheckOut(Guid id, CancellationToken ct) =>
        Punch(id, checkIn: false, ct);

    private async Task<ActionResult<ShiftDto>> Punch(Guid id, bool checkIn, CancellationToken ct)
    {
        if (!Guid.TryParse(User.FindFirstValue(JwtRegisteredClaimNames.Sub), out var actorId)) return Unauthorized();
        return await service.PunchAsync(id, checkIn, new(actorId, HttpContext.Connection.RemoteIpAddress), ct);
    }
}
