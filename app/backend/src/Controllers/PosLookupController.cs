using backend.src.Configurations;
using backend.src.Dto.PosDto;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Mvc;

namespace backend.src.Controllers;

[ApiController]
[Route("api/pos/series")]
public sealed class PosLookupController(PosLookupService posLookupService) : ControllerBase
{
    [HttpGet("{seriesId:guid}/picker")]
    [Permission($"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)},{nameof(RoleName.CASHIER)}")]
    [ProducesResponseType<PosSeriesPickerResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<PosSeriesPickerResponse>> GetSeriesPicker(
        [FromRoute] Guid seriesId,
        [FromQuery] string? mode,
        CancellationToken cancellationToken)
        => Ok(await posLookupService.GetSeriesPickerAsync(seriesId, mode, cancellationToken));
}
