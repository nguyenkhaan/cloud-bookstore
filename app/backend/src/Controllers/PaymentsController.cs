using backend.src.Configurations;
using backend.src.Dto.ApprovalDto;
using backend.src.Dto.Common;
using backend.src.Dto.PaymentDto;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace backend.src.Controllers;

[ApiController]
[Route("api/payments")]
public sealed class PaymentsController(PaymentService payments) : ControllerBase
{
    [HttpGet]
    [Permission("ADMIN,CASHIER")]
    [ProducesResponseType<PagedResult<PaymentSummaryResponse>>(StatusCodes.Status200OK)]
    public async Task<ActionResult<PagedResult<PaymentSummaryResponse>>> GetPayments(
        [FromQuery] PaymentQuery query,
        CancellationToken ct)
        => Ok(await payments.GetPaymentsAsync(query, ct));

    [HttpPost]
    [Permission("ADMIN,CASHIER")]
    [ProducesResponseType<PaymentDetailResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<PaymentDetailResponse>(StatusCodes.Status200OK)]
    public async Task<ActionResult<PaymentDetailResponse>> CreatePayment(CreatePaymentRequest request, CancellationToken ct)
    {
        var result = await payments.CreatePaymentAsync(request, ct);
        return result.Created ? StatusCode(StatusCodes.Status201Created, result.Payment) : Ok(result.Payment);
    }

    [HttpGet("{id:guid}")]
    [Permission("ADMIN,CASHIER")]
    public async Task<ActionResult<PaymentDetailResponse>> GetPayment(Guid id, CancellationToken ct)
        => Ok(await payments.GetPaymentByIdAsync(id, ct));

    [HttpPost("{id:guid}/reversal-requests")]
    [Permission("ADMIN,CASHIER")]
    [ProducesResponseType<DisposalReversalApprovalDetailResponse>(StatusCodes.Status201Created)]
    public async Task<ActionResult<DisposalReversalApprovalDetailResponse>> RequestReversal(
        Guid id,
        RequestPaymentReversalRequest request,
        CancellationToken ct)
    {
        var result = await payments.RequestReversalAsync(id, request, ct);
        return StatusCode(StatusCodes.Status201Created, result);
    }

    [HttpPost("{id:guid}/payos-link")]
    [Permission("ADMIN,CASHIER")]
    [ProducesResponseType<PayOsLinkResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<PayOsLinkResponse>> CreatePayOsLink(Guid id, CreatePayOsLinkRequest? request, CancellationToken ct)
        => Ok(await payments.CreatePayOsLinkAsync(id, request ?? new(), ct));

    [HttpPost("{id:guid}/payos-sync")]
    [Permission("ADMIN,CASHIER")]
    [ProducesResponseType<PaymentDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<PaymentDetailResponse>> SyncPayOsPayment(Guid id, CancellationToken ct)
        => Ok(await payments.SyncPayOsPaymentAsync(id, ct));

    [HttpGet("reconciliations")]
    [Authorize(Roles = "ADMIN")]
    [Permission("ADMIN")]
    public async Task<ActionResult<PaymentReconciliationPageResponse>> GetReconciliations(CancellationToken ct,
        [FromQuery] string? status = null, [FromQuery] int page = 1, [FromQuery] int pageSize = 25)
        => Ok(await payments.GetReconciliationsAsync(status, page, pageSize, ct));

    [HttpPost("reconciliations/{eventId:guid}/resolve")]
    [Authorize(Roles = "ADMIN")]
    [Permission("ADMIN")]
    public async Task<ActionResult<PaymentReconciliationItemResponse>> ResolveReconciliation(Guid eventId, ResolvePaymentReconciliationRequest request, CancellationToken ct)
        => Ok(await payments.ResolveReconciliationAsync(eventId, request, ct));
}
