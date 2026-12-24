using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using backend.src.Configurations;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.Common;
using backend.src.Dto.SaleDto;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace backend.src.Controllers;

[ApiController]
[Route("api/sales")]
[Permission($"{nameof(RoleName.ADMIN)},{nameof(RoleName.CASHIER)}")]
public class SalesController(SaleService saleService) : ControllerBase
{
    [HttpGet]
    [ProducesResponseType<PagedResult<SaleInvoiceSummaryResponse>>(StatusCodes.Status200OK)]
    public async Task<ActionResult<PagedResult<SaleInvoiceSummaryResponse>>> GetSales(
        [FromQuery] SaleQuery query,
        CancellationToken cancellationToken)
    {
        var result = await saleService.GetSalesAsync(query, cancellationToken);
        return Ok(result);
    }

    [HttpPost]
    [ProducesResponseType<SaleInvoiceDetailResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<SaleInvoiceDetailResponse>> CreateSale(
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] CreateSaleRequest? request,
        CancellationToken cancellationToken)
    {
        var result = await saleService.CreateSaleAsync(request, BuildAuditContext(), cancellationToken);
        return CreatedAtAction(nameof(GetSaleById), new { id = result.Id }, result);
    }

    [HttpGet("{id:guid}")]
    [ProducesResponseType<SaleInvoiceDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<SaleInvoiceDetailResponse>> GetSaleById(
        [FromRoute] Guid id,
        CancellationToken cancellationToken)
    {
        var result = await saleService.GetSaleByIdAsync(id, cancellationToken);
        return Ok(result);
    }

    [HttpPatch("{id:guid}")]
    [ProducesResponseType<SaleInvoiceDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<SaleInvoiceDetailResponse>> UpdateSaleCustomer(
        [FromRoute] Guid id,
        [FromBody] UpdateSaleCustomerRequest request,
        CancellationToken cancellationToken)
    {
        var result = await saleService.UpdateSaleCustomerAsync(id, request, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    [HttpPost("{id:guid}/lines")]
    [ProducesResponseType<SaleInvoiceDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<SaleInvoiceDetailResponse>> AddSaleLine(
        [FromRoute] Guid id,
        [FromBody] AddSaleLineRequest request,
        CancellationToken cancellationToken)
    {
        var result = await saleService.AddSaleLineAsync(id, request, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    [HttpDelete("{id:guid}/lines/{lineId:guid}")]
    [ProducesResponseType<SaleInvoiceDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<SaleInvoiceDetailResponse>> RemoveSaleLine(
        [FromRoute] Guid id,
        [FromRoute] Guid lineId,
        CancellationToken cancellationToken)
    {
        var result = await saleService.RemoveSaleLineAsync(id, lineId, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    [HttpPost("{id:guid}/cancel")]
    [ProducesResponseType<SaleInvoiceDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<SaleInvoiceDetailResponse>> CancelSale(
        [FromRoute] Guid id,
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] CancelSaleRequest? request,
        CancellationToken cancellationToken)
    {
        var result = await saleService.CancelSaleAsync(id, request, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    [HttpPost("{id:guid}/quote")]
    [ProducesResponseType<SaleQuoteResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<SaleQuoteResponse>> QuoteSale(
        [FromRoute] Guid id,
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] QuoteSaleRequest? request,
        CancellationToken cancellationToken)
    {
        var result = await saleService.QuoteSaleAsync(id, request, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    [HttpPost("{id:guid}/complete")]
    [ProducesResponseType<SaleInvoiceDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<SaleInvoiceDetailResponse>> CompleteSale(
        [FromRoute] Guid id,
        [FromBody] CompleteSaleRequest request,
        CancellationToken cancellationToken)
    {
        var result = await saleService.CompleteSaleAsync(id, request, BuildAuditContext(), cancellationToken);
        return Ok(result);
    }

    [HttpPost("{id:guid}/reversal-requests")]
    [ProducesResponseType(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> RequestReversal(
        [FromRoute] Guid id,
        [FromBody] RequestSaleReversalRequest request,
        CancellationToken cancellationToken)
    {
        var approval = await saleService.RequestReversalAsync(id, request, BuildAuditContext(), cancellationToken);
        return StatusCode(StatusCodes.Status201Created, new
        {
            approval.Id,
            approval.RequestType,
            approval.ReferenceCode,
            approval.Amount,
            approval.Status,
            approval.Reason,
            approval.RequestedAt
        });
    }

    private Guid? GetActorId()
    {
        var actorClaim = User.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? User.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.TryParse(actorClaim, out var parsedId) ? parsedId : null;
    }

    private AuditLogContext BuildAuditContext()
        => new(GetActorId(), HttpContext.Connection.RemoteIpAddress);
}
