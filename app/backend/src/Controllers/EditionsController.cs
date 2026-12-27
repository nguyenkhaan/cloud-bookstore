using backend.src.Configurations;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.EditionDto;
using backend.src.Dto.UploadDto;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace backend.src.Controllers;

[ApiController]
[Route("api/editions")]
public class EditionsController(
    EditionService editionService,
    BookMetadataLookupService bookMetadataLookupService) : ControllerBase
{
    private const string WriteRoles =
        $"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)}";

    [HttpGet("isbn-lookup/{isbn}")]
    [Permission($"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)},{nameof(RoleName.CASHIER)}")]
    [ProducesResponseType<IsbnLookupResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<IsbnLookupResponse>> LookupEditionByIsbn(
        [FromRoute] string isbn,
        CancellationToken cancellationToken)
    {
        var result = await bookMetadataLookupService.LookupByIsbnAsync(isbn, cancellationToken);
        return Ok(result);
    }

    [HttpGet("stock-alerts")]
    [Permission(WriteRoles)]
    [ProducesResponseType<EditionStockAlertDashboardResponse>(StatusCodes.Status200OK)]
    public async Task<ActionResult<EditionStockAlertDashboardResponse>> GetStockAlerts(
        [FromQuery] EditionStockAlertQuery query,
        CancellationToken cancellationToken)
    {
        var result = await editionService.GetStockAlertsAsync(query, cancellationToken);
        return Ok(result);
    }

    [HttpGet("available-copies")]
    [Permission($"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)},{nameof(RoleName.CASHIER)}")]
    [ProducesResponseType<IReadOnlyList<AvailableCopySearchItemResponse>>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<IReadOnlyList<AvailableCopySearchItemResponse>>> SearchAvailableCopies(
        [FromQuery] AvailableCopySearchQuery query,
        CancellationToken cancellationToken)
    {
        var result = await editionService.SearchAvailableCopiesAsync(query, cancellationToken);
        return Ok(result);
    }

    [HttpGet("{id:guid}/availability")]
    [Permission($"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)},{nameof(RoleName.CASHIER)}")]
    [ProducesResponseType<EditionAvailabilityDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<EditionAvailabilityDetailResponse>> GetEditionAvailability(
        [FromRoute] Guid id,
        [FromQuery] string? channel,
        CancellationToken cancellationToken)
    {
        var result = await editionService.GetEditionAvailabilityAsync(id, channel, cancellationToken);
        return Ok(result);
    }

    [HttpPatch("{id:guid}/thresholds")]
    [Permission(WriteRoles)]
    [ProducesResponseType<EditionStockAlertItemResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<EditionStockAlertItemResponse>> UpdateEditionThresholds(
        [FromRoute] Guid id,
        [FromBody] UpdateEditionThresholdsRequest request,
        CancellationToken cancellationToken)
    {
        var result = await editionService.UpdateEditionThresholdsAsync(
            id,
            request,
            BuildAuditContext(),
            cancellationToken);
        return Ok(result);
    }

    [HttpGet]
    [Permission($"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)},{nameof(RoleName.CASHIER)}")]
    [ProducesResponseType<PagedResult<EditionResponse>>(StatusCodes.Status200OK)]
    public async Task<ActionResult<PagedResult<EditionResponse>>> GetEditions(
        [FromQuery] EditionQuery query,
        CancellationToken cancellationToken)
    {
        var result = await editionService.GetEditionsAsync(query, cancellationToken);
        return Ok(result);
    }

    [HttpGet("{id:guid}")]
    [Permission($"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)},{nameof(RoleName.CASHIER)}")]
    [ProducesResponseType<EditionDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<EditionDetailResponse>> GetEditionById(
        [FromRoute] Guid id,
        CancellationToken cancellationToken)
    {
        var result = await editionService.GetEditionByIdAsync(id, cancellationToken);
        return Ok(result);
    }

    [HttpPost]
    [Permission($"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)}")]
    [ProducesResponseType<EditionResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<EditionResponse>> CreateEdition(
        [FromBody] CreateEditionRequest request,
        CancellationToken cancellationToken)
    {
        var result = await editionService.CreateEditionAsync(request, BuildAuditContext(), cancellationToken);
        return CreatedAtAction(nameof(GetEditionById), new { id = result.Id }, result);
    }

    [HttpPut("{id:guid}")]
    [Permission($"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)}")]
    [ProducesResponseType<EditionResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<EditionResponse>> UpdateEdition(
        [FromRoute] Guid id,
        [FromBody] UpdateEditionRequest request,
        CancellationToken cancellationToken)
    {
        var result = await editionService.UpdateEditionAsync(id, request, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    [HttpPatch("{id:guid}/status")]
    [Permission($"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)}")]
    [ProducesResponseType<EditionResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<EditionResponse>> UpdateEditionStatus(
        [FromRoute] Guid id,
        [FromBody] UpdateEditionStatusRequest request,
        CancellationToken cancellationToken)
    {
        var result = await editionService.UpdateEditionStatusAsync(id, request, cancellationToken);
        return Ok(result);
    }

    [HttpDelete("{id:guid}")]
    [Permission($"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteEdition(
        [FromRoute] Guid id,
        CancellationToken cancellationToken)
    {
        await editionService.DeleteEditionAsync(id, BuildAuditContext(), cancellationToken);
        return NoContent();
    }

    [HttpPut("{id:guid}/image")]
    [Permission(WriteRoles)]
    [ProducesResponseType<EditionResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<EditionResponse>> UpdateEditionImage(
        [FromRoute] Guid id,
        [FromBody] CloudinaryUploadResultRequest request,
        CancellationToken cancellationToken)
    {
        var result = await editionService.UpdateEditionImageAsync(id, request, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    [HttpDelete("{id:guid}/image")]
    [Permission(WriteRoles)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteEditionImage(
        [FromRoute] Guid id,
        CancellationToken cancellationToken)
    {
        await editionService.DeleteEditionImageAsync(id, BuildAuditContext(), cancellationToken);
        return NoContent();
    }

    private AuditLogContext BuildAuditContext()
    {
        var actorClaim = User.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? User.FindFirstValue(ClaimTypes.NameIdentifier);
        return new AuditLogContext(
            Guid.TryParse(actorClaim, out var actorId) ? actorId : null,
            HttpContext.Connection.RemoteIpAddress);
    }
}
