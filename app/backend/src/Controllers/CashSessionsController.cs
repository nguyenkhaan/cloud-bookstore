using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using backend.src.Configurations;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.CashSessionDto;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace backend.src.Controllers;

[ApiController]
[Route("api/cash-sessions")]
[Permission($"{nameof(RoleName.ADMIN)},{nameof(RoleName.CASHIER)}")]
public sealed class CashSessionsController(CashSessionService service) : ControllerBase
{
    private const string StaffRoles = $"{nameof(RoleName.ADMIN)},{nameof(RoleName.CASHIER)}";

    [HttpGet("current")]
    [Permission(StaffRoles)]
    [ProducesResponseType<CurrentCashSessionResponse>(StatusCodes.Status200OK)]
    public async Task<ActionResult<CurrentCashSessionResponse>> GetCurrent(CancellationToken ct) => Ok(await service.GetCurrentAsync(ct));

    [HttpPost]
    [Permission(StaffRoles)]
    [ProducesResponseType<CashSessionDetailResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<CashSessionDetailResponse>> Open([FromBody] OpenCashSessionRequest request, CancellationToken ct)
    {
        var result = await service.OpenAsync(request, Context(), ct);
        return CreatedAtAction(nameof(GetById), new { id = result.Id }, result);
    }

    [HttpGet]
    [Permission(StaffRoles)]
    [ProducesResponseType<CashSessionListResponse>(StatusCodes.Status200OK)]
    public async Task<ActionResult<CashSessionListResponse>> List([FromQuery] CashSessionStatus? status = null,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 20, CancellationToken ct = default) =>
        Ok(await service.ListAsync(status, page, pageSize, ct));

    [HttpGet("{id:guid}")]
    [Permission(StaffRoles)]
    [ProducesResponseType<CashSessionDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<CashSessionDetailResponse>> GetById([FromRoute] Guid id, CancellationToken ct) => Ok(await service.GetByIdAsync(id, ct));

    [HttpGet("{id:guid}/entries")]
    [Permission(StaffRoles)]
    [ProducesResponseType<CashSessionEntriesResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<CashSessionEntriesResponse>> GetEntries([FromRoute] Guid id,
        [FromQuery] string? direction = null, [FromQuery] string? entryType = null,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 20, CancellationToken ct = default) =>
        Ok(await service.GetEntriesAsync(id, direction, entryType, page, pageSize, ct));

    [HttpPost("{id:guid}/close")]
    [Permission(StaffRoles)]
    [ProducesResponseType<CashSessionDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<CashSessionDetailResponse>> Close([FromRoute] Guid id,
        [FromBody] CloseCashSessionRequest request, CancellationToken ct) => Ok(await service.CloseAsync(id, request, Context(), ct));

    [HttpPost("{id:guid}/adjustments")]
    [Permission(StaffRoles)]
    [ProducesResponseType<CashSessionAdjustmentResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<CashSessionAdjustmentResponse>> CreateAdjustment([FromRoute] Guid id,
        [FromBody] CreateCashAdjustmentRequest request, CancellationToken ct)
    {
        var result = await service.CreateAdjustmentAsync(id, request, Context(), ct);
        return CreatedAtAction(nameof(GetById), new { id }, result);
    }

    [HttpGet("adjustments")]
    [Permission(StaffRoles)]
    [ProducesResponseType<CashAdjustmentListResponse>(StatusCodes.Status200OK)]
    public async Task<ActionResult<CashAdjustmentListResponse>> ListAdjustments([FromQuery] CashAdjustmentStatus? status = null,
        [FromQuery] Guid? cashSessionId = null, [FromQuery] int page = 1, [FromQuery] int pageSize = 20, CancellationToken ct = default) =>
        Ok(await service.ListAdjustmentsAsync(status, cashSessionId, page, pageSize, ct));

    [HttpPost("{id:guid}/adjustments/{adjustmentId:guid}/decision")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<CashSessionAdjustmentResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<CashSessionAdjustmentResponse>> DecideAdjustment([FromRoute] Guid id, [FromRoute] Guid adjustmentId,
        [FromBody] CashAdjustmentDecisionRequest request, CancellationToken ct) =>
        Ok(await service.DecideAdjustmentAsync(id, adjustmentId, request, User.IsInRole(nameof(RoleName.ADMIN)), Context(), ct));

    [HttpPost("{id:guid}/variance-approval")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<CashSessionDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<CashSessionDetailResponse>> DecideVariance([FromRoute] Guid id,
        [FromBody] CashVarianceApprovalRequest request, CancellationToken ct) =>
        Ok(await service.DecideVarianceAsync(id, request, User.IsInRole(nameof(RoleName.ADMIN)), Context(), ct));

    private AuditLogContext Context()
    {
        var claim = User.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? User.FindFirstValue(ClaimTypes.NameIdentifier);
        return new(Guid.TryParse(claim, out var id) ? id : null, HttpContext.Connection.RemoteIpAddress,
            Request.Headers.UserAgent.ToString(), HttpContext.TraceIdentifier);
    }

    [NonAction]
    [HttpGet("{id}")]
    public void LegacyGetByIdRoute() { }

    [NonAction]
    [HttpGet("{id}/entries")]
    public void LegacyGetEntriesRoute() { }

    [NonAction]
    [HttpPost("{id}/close")]
    public void LegacyCloseRoute() { }

    [NonAction]
    [HttpPost("{id}/adjustments")]
    public void LegacyCreateAdjustmentRoute() { }

    [NonAction]
    [HttpPost("{id}/adjustments/{adjustmentId}/decision")]
    public void LegacyDecideAdjustmentRoute() { }

    [NonAction]
    [HttpPost("{id}/variance-approval")]
    public void LegacyDecideVarianceRoute() { }
}
