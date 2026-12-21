using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using backend.src.Configurations;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.RentalDto;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Mvc;

namespace backend.src.Controllers;

[ApiController]
[Route("api/rentals")]
public sealed class RentalsController(RentalService rentalService) : ControllerBase
{
    private const string CounterRoles =
        $"{nameof(RoleName.ADMIN)},{nameof(RoleName.CASHIER)}";

    [HttpGet]
    [Permission(CounterRoles)]
    [ProducesResponseType<PagedResult<RentalListItemResponse>>(StatusCodes.Status200OK)]
    public async Task<ActionResult<PagedResult<RentalListItemResponse>>> GetRentals(
        [FromQuery] RentalQuery query,
        CancellationToken cancellationToken)
    {
        var result = await rentalService.GetRentalsAsync(query, cancellationToken);
        return Ok(result);
    }

    [HttpGet("{id:guid}")]
    [Permission(CounterRoles)]
    [ProducesResponseType<RentalDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<RentalDetailResponse>> GetRentalById(
        [FromRoute] Guid id,
        [FromQuery] short? previewDays,
        CancellationToken cancellationToken)
    {
        var result = await rentalService.GetRentalByIdAsync(id, previewDays, cancellationToken);
        return Ok(result);
    }

    [HttpPost]
    [Permission(CounterRoles)]
    [ProducesResponseType<RentalDetailResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<RentalDetailResponse>> CreateRental(
        [FromBody] CreateRentalRequest request,
        CancellationToken cancellationToken)
    {
        var result = await rentalService.CreateDraftAsync(request, BuildAuditContext(), cancellationToken);
        return CreatedAtAction(nameof(GetRentalById), new { id = result.Id }, result);
    }

    [HttpPost("{id:guid}/lines")]
    [Permission(CounterRoles)]
    [ProducesResponseType<RentalDetailResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<RentalDetailResponse>> AddLine(
        [FromRoute] Guid id,
        [FromBody] AddRentalLineRequest request,
        CancellationToken cancellationToken)
    {
        var result = await rentalService.AddLineAsync(id, request, cancellationToken);
        return CreatedAtAction(nameof(GetRentalById), new { id = result.Id }, result);
    }

    [HttpDelete("{id:guid}/lines/{lineId:guid}")]
    [Permission(CounterRoles)]
    [ProducesResponseType<RentalDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<RentalDetailResponse>> RemoveLine(
        [FromRoute] Guid id,
        [FromRoute] Guid lineId,
        CancellationToken cancellationToken)
    {
        var result = await rentalService.RemoveLineAsync(id, lineId, cancellationToken);
        return Ok(result);
    }

    [HttpPost("{id:guid}/cancel")]
    [Permission(CounterRoles)]
    [ProducesResponseType<RentalDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<RentalDetailResponse>> CancelRental(
        [FromRoute] Guid id,
        [FromBody] CancelRentalRequest? request,
        CancellationToken cancellationToken)
    {
        var result = await rentalService.CancelDraftAsync(id, request, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    [HttpPost("{id:guid}/complete")]
    [Permission(CounterRoles)]
    [ProducesResponseType<RentalDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<RentalDetailResponse>> CompleteRental(
        [FromRoute] Guid id,
        [FromBody] CompleteRentalRequest request,
        CancellationToken cancellationToken)
    {
        var result = await rentalService.CompleteAsync(id, request, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    [HttpPost("{id:guid}/extensions")]
    [Permission(CounterRoles)]
    [ProducesResponseType<RentalDetailResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<RentalDetailResponse>> ExtendRental(
        [FromRoute] Guid id,
        [FromBody] ExtendRentalRequest request,
        CancellationToken cancellationToken)
    {
        var result = await rentalService.ExtendAsync(id, request, BuildAuditContext(), cancellationToken);
        return CreatedAtAction(nameof(GetRentalById), new { id = result.Id }, result);
    }

    [HttpPost("{id:guid}/return-quotes")]
    [Permission(CounterRoles)]
    [ProducesResponseType<ReturnQuoteResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<ReturnQuoteResponse>> QuoteReturn(
        [FromRoute] Guid id,
        [FromBody] ReturnQuoteRequest request,
        CancellationToken cancellationToken)
    {
        var result = await rentalService.QuoteReturnAsync(id, request, cancellationToken);
        return Ok(result);
    }

    [HttpPost("{id:guid}/returns")]
    [Permission(CounterRoles)]
    [ProducesResponseType<ReturnSettlementResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<ReturnSettlementResponse>> SettleReturn(
        [FromRoute] Guid id,
        [FromBody] SettleReturnRequest request,
        CancellationToken cancellationToken)
    {
        var result = await rentalService.SettleReturnAsync(id, request, BuildAuditContext(), cancellationToken);
        return StatusCode(StatusCodes.Status201Created, result);
    }

    private Guid? GetActorId()
    {
        var actorClaim = User.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? User.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.TryParse(actorClaim, out var parsedId) ? parsedId : null;
    }

    private AuditLogContext BuildAuditContext()
        => new(GetActorId(), HttpContext.Connection.RemoteIpAddress);
}
