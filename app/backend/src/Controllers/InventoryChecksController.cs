using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using backend.src.Configurations;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.InventoryCheckDto;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace backend.src.Controllers;

[ApiController]
[Route("api/inventory-checks")]
[Authorize(Roles = "ADMIN,INVENTORY_MANAGER")]
public class InventoryChecksController(InventoryCheckBatchService service) : ControllerBase
{
    private const string StaffRoles = $"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)}";

    [HttpPost]
    [Permission(StaffRoles)]
    [ProducesResponseType<InventoryCheckBatchResponse>(StatusCodes.Status201Created)]
    public async Task<ActionResult<InventoryCheckBatchResponse>> Create(
        CreateInventoryCheckRequest request, CancellationToken ct)
    {
        var result = await service.CreateAsync(request, Context(), ct);
        return CreatedAtAction(nameof(Get), new { id = result.Id }, result);
    }

    [HttpGet("{id:guid}")]
    [Permission(StaffRoles)]
    [ProducesResponseType<InventoryCheckBatchResponse>(StatusCodes.Status200OK)]
    public async Task<ActionResult<InventoryCheckBatchResponse>> Get(Guid id, CancellationToken ct)
        => Ok(await service.GetAsync(id, ct));

    [HttpPost("{id:guid}/scans")]
    [Permission(StaffRoles)]
    [ProducesResponseType<InventoryCheckBatchResponse>(StatusCodes.Status200OK)]
    public async Task<ActionResult<InventoryCheckBatchResponse>> Scan(
        Guid id, ScanInventoryCheckRequest request, CancellationToken ct)
        => Ok(await service.ScanAsync(id, request, Context(), ct));

    [HttpPost("{id:guid}/complete")]
    [Permission(StaffRoles)]
    [ProducesResponseType<InventoryCheckBatchResponse>(StatusCodes.Status200OK)]
    public async Task<ActionResult<InventoryCheckBatchResponse>> Complete(Guid id, CancellationToken ct)
        => Ok(await service.CompleteAsync(id, Context(), ct));

    [HttpPost("{id:guid}/cancel")]
    [Permission(StaffRoles)]
    [ProducesResponseType<InventoryCheckBatchResponse>(StatusCodes.Status200OK)]
    public async Task<ActionResult<InventoryCheckBatchResponse>> Cancel(Guid id, CancellationToken ct)
        => Ok(await service.CancelAsync(id, Context(), ct));

    private AuditLogContext Context()
    {
        var claim = User.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? User.FindFirstValue(ClaimTypes.NameIdentifier);
        return new(Guid.TryParse(claim, out var id) ? id : null, HttpContext.Connection.RemoteIpAddress);
    }
}
