using backend.src.Configurations;
using backend.src.Dto.ApprovalDto;
using backend.src.Models.Enums;
using backend.src.Services.ApprovalServices;
using Microsoft.AspNetCore.Mvc;

namespace backend.src.Controllers;

/// <summary>Admin "Việc cần duyệt" inbox: read-only list across request kinds (spec A2.6).</summary>
[ApiController]
[Route("api/approvals/inbox")]
public class ApprovalsInboxController(ApprovalsInboxService service) : ControllerBase
{
    [HttpGet]
    [Permission(nameof(RoleName.ADMIN))]
    [ProducesResponseType<ApprovalInboxResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<ApprovalInboxResponse>> GetInbox(
        [FromQuery] ApprovalInboxQuery query,
        CancellationToken cancellationToken)
        => Ok(await service.GetInboxAsync(query, cancellationToken));
}
