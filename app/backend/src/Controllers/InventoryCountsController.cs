using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using backend.src.Configurations;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.InventoryCountDto;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Mvc;

namespace backend.src.Controllers;

[ApiController]
[Route("api/inventory-counts")]
public class InventoryCountsController(InventoryCountService service) : ControllerBase
{
    private const string WarehouseRoles = $"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)}";

    [HttpGet]
    [Permission(WarehouseRoles)]
    [ProducesResponseType<PagedResult<InventoryCountSummaryResponse>>(StatusCodes.Status200OK)]
    public async Task<ActionResult<PagedResult<InventoryCountSummaryResponse>>> GetCounts(
        [FromQuery] InventoryCountQuery query,
        CancellationToken cancellationToken)
    {
        var result = await service.GetPagedAsync(query, cancellationToken);
        return Ok(result);
    }

    [HttpGet("{id:guid}")]
    [Permission(WarehouseRoles)]
    [ProducesResponseType<InventoryCountDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<InventoryCountDetailResponse>> GetCountById(
        [FromRoute] Guid id,
        CancellationToken cancellationToken)
    {
        var result = await service.GetByIdAsync(id, cancellationToken);
        return Ok(result);
    }

    [HttpPost]
    [Permission(WarehouseRoles)]
    [ProducesResponseType<InventoryCountDetailResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<InventoryCountDetailResponse>> CreateCount(
        [FromBody] CreateInventoryCountRequest request,
        CancellationToken cancellationToken)
    {
        var result = await service.CreateAsync(request, BuildAuditContext(), cancellationToken);
        return CreatedAtAction(nameof(GetCountById), new { id = result.Id }, result);
    }

    [HttpPost("{id:guid}/scan")]
    [Permission(WarehouseRoles)]
    [ProducesResponseType<InventoryCountDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<InventoryCountDetailResponse>> ScanCopy(
        [FromRoute] Guid id,
        [FromBody] ScanInventoryCountLineRequest request,
        CancellationToken cancellationToken)
    {
        var result = await service.ScanCopyAsync(id, request, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    [HttpPost("{id:guid}/close")]
    [Permission(WarehouseRoles)]
    [ProducesResponseType<InventoryCountDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<InventoryCountDetailResponse>> CloseCount(
        [FromRoute] Guid id,
        [FromBody] CloseInventoryCountRequest? request,
        CancellationToken cancellationToken)
    {
        var result = await service.CloseAsync(id, request, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    [HttpPost("{id:guid}/cancel")]
    [Permission(WarehouseRoles)]
    [ProducesResponseType<InventoryCountDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<InventoryCountDetailResponse>> CancelCount(
        [FromRoute] Guid id,
        CancellationToken cancellationToken)
    {
        var result = await service.CancelAsync(id, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    private Guid? GetActorId()
    {
        var actorClaim = User.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? User.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.TryParse(actorClaim, out var parsedId) ? parsedId : null;
    }

    private AuditLogContext BuildAuditContext()
        => new(GetActorId(), HttpContext.Connection.RemoteIpAddress);
}
