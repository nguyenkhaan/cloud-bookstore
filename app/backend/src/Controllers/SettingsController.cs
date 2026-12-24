using backend.src.Configurations;
using System.Diagnostics;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using backend.src.Data;
using backend.src.Dto.Settings;
using backend.src.Infrastructure;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Controllers;

[ApiController]
[Route("api/settings")]
public sealed class SettingsController(SystemSettingsService settingsService) : ControllerBase
{
    [HttpGet("my-permissions")]
    [Authorize]
    [ProducesResponseType<IReadOnlyList<string>>(StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<string>>> GetMyPermissions(CancellationToken cancellationToken)
    {
        var role = User.FindFirstValue("role");
        return Ok(await settingsService.GetGrantedPermissionCodesAsync(role, cancellationToken));
    }

    [HttpGet("history/{group}")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<IReadOnlyList<SettingsHistoryItemDto>>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<IReadOnlyList<SettingsHistoryItemDto>>> GetHistory(string group, CancellationToken cancellationToken)
        => Ok(await settingsService.GetHistoryAsync(group, cancellationToken));

    private const string AllStaffRoles =
        $"{nameof(RoleName.ADMIN)},{nameof(RoleName.INVENTORY_MANAGER)},{nameof(RoleName.CASHIER)}";

    private Guid? CurrentActorId
    {
        get
        {
            var claim = User.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? User.FindFirstValue(ClaimTypes.NameIdentifier);
            return Guid.TryParse(claim, out var id) ? id : null;
        }
    }

    #region SCR-SYS-01: Rental Policy
    [HttpGet("rental-policy")]
    [Permission(AllStaffRoles)]
    [ProducesResponseType<RentalPolicyConfigDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<RentalPolicyConfigDto>> GetRentalPolicy(CancellationToken cancellationToken)
    {
        var result = await settingsService.GetRentalPolicyAsync(cancellationToken);
        return Ok(result);
    }

    [HttpPut("rental-policy")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<RentalPolicyConfigDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<RentalPolicyConfigDto>> UpdateRentalPolicy(
        [FromBody] UpdateRentalPolicyRequest request,
        CancellationToken cancellationToken)
    {
        if (request.MaxExtensions < 0 || request.ExtensionDaysPerTime <= 0 || request.GracePeriodHours < 0 || request.LatePenaltyRatePct <= 0)
        {
            return BadRequest(new { message = "Tham số chính sách thuê không hợp lệ." });
        }

        var result = await settingsService.UpdateRentalPolicyAsync(request, CurrentActorId, cancellationToken);
        return Ok(result);
    }
    #endregion

    #region Buyback Policy
    [HttpGet("buyback-policy")]
    [Permission(AllStaffRoles)]
    [ProducesResponseType<BuybackPolicyConfigDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<BuybackPolicyConfigDto>> GetBuybackPolicy(CancellationToken cancellationToken)
        => Ok(await settingsService.GetBuybackPolicyAsync(cancellationToken));

    [HttpPut("buyback-policy")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<BuybackPolicyConfigDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<BuybackPolicyConfigDto>> UpdateBuybackPolicy(
        [FromBody] UpdateBuybackPolicyRequest request,
        CancellationToken cancellationToken)
        => Ok(await settingsService.UpdateBuybackPolicyAsync(request, CurrentActorId, cancellationToken));
    #endregion

    #region SCR-SYS-02: Membership Policy
    [HttpGet("membership-policy")]
    [Permission(AllStaffRoles)]
    [ProducesResponseType<MembershipPolicyConfigDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<MembershipPolicyConfigDto>> GetMembershipPolicy(CancellationToken cancellationToken)
    {
        var result = await settingsService.GetMembershipPolicyAsync(cancellationToken);
        return Ok(result);
    }

    [HttpPost("membership-policy/preview")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<MembershipPolicyImpactPreviewDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<MembershipPolicyImpactPreviewDto>> PreviewMembershipPolicyImpact(
        [FromBody] PreviewMembershipPolicyRequest request,
        CancellationToken cancellationToken)
    {
        if (request.Tiers == null || request.Tiers.Count == 0)
        {
            return BadRequest(new { message = "Danh sách phân hạng thành viên không được rỗng." });
        }

        var result = await settingsService.PreviewMembershipPolicyImpactAsync(request, cancellationToken);
        return Ok(result);
    }

    [HttpPut("membership-policy")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<MembershipPolicyConfigDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<MembershipPolicyConfigDto>> UpdateMembershipPolicy(
        [FromBody] UpdateMembershipPolicyRequest request,
        CancellationToken cancellationToken)
    {
        if (request.Tiers == null || request.Tiers.Count == 0)
        {
            return BadRequest(new { message = "Danh sách phân hạng thành viên không được rỗng." });
        }

        var result = await settingsService.UpdateMembershipPolicyAsync(request, CurrentActorId, cancellationToken);
        return Ok(result);
    }
    #endregion

    #region SCR-SYS-03: RBAC Matrix
    [HttpGet("rbac-matrix")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<RbacMatrixConfigDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<RbacMatrixConfigDto>> GetRbacMatrix(CancellationToken cancellationToken)
    {
        var result = await settingsService.GetRbacMatrixAsync(cancellationToken);
        return Ok(result);
    }

    [HttpPut("rbac-matrix")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<RbacMatrixConfigDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<RbacMatrixConfigDto>> UpdateRbacMatrix(
        [FromBody] UpdateRbacMatrixRequest request,
        CancellationToken cancellationToken)
    {
        if (request.Items == null || request.Items.Count == 0)
        {
            return BadRequest(new { message = "Dữ liệu ma trận phân quyền không được rỗng." });
        }

        var result = await settingsService.UpdateRbacMatrixAsync(request, CurrentActorId, cancellationToken);
        return Ok(result);
    }
    #endregion

    #region SCR-SYS-04: Integrations
    [HttpGet("integrations")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<IntegrationsConfigDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<IntegrationsConfigDto>> GetIntegrations(CancellationToken cancellationToken)
    {
        var result = await settingsService.GetIntegrationsAsync(cancellationToken);
        return Ok(result);
    }

    [HttpPut("integrations")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<IntegrationsConfigDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<IntegrationsConfigDto>> UpdateIntegrations(
        [FromBody] UpdateIntegrationsRequest request,
        CancellationToken cancellationToken)
    {
        var result = await settingsService.UpdateIntegrationsAsync(request, CurrentActorId, cancellationToken);
        return Ok(result);
    }

    [HttpPost("integrations/test-isbn")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<IntegrationTestResultDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<IntegrationTestResultDto>> TestIsbnIntegration(
        [FromBody] TestIsbnIntegrationRequest? request,
        [FromServices] BookMetadataLookupService metadataLookupService,
        CancellationToken cancellationToken)
    {
        var sampleIsbn = string.IsNullOrWhiteSpace(request?.Isbn) ? "9780140449136" : request.Isbn.Trim();
        var sw = Stopwatch.StartNew();
        try
        {
            var lookup = await metadataLookupService.LookupByIsbnAsync(sampleIsbn, cancellationToken);
            sw.Stop();
            var matched = lookup.Candidates.FirstOrDefault();
            var success = matched is not null;
            var provider = lookup.Source?.ToString() ?? "Google Books / Open Library";
            var message = success
                ? $"Tra cứu ISBN {sampleIsbn} thành công qua {provider}: \"{matched!.Title}\"."
                : lookup.WarningMessage ?? $"Không tìm thấy dữ liệu cho ISBN {sampleIsbn}.";
            return Ok(new IntegrationTestResultDto(success, provider, message, sw.ElapsedMilliseconds));
        }
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
        {
            sw.Stop();
            return Ok(new IntegrationTestResultDto(false, "Google Books / Open Library", $"Kiểm tra ISBN thất bại: {ex.Message}", sw.ElapsedMilliseconds));
        }
    }

    [HttpPost("integrations/test-smtp")]
    [Authorize(Roles = nameof(RoleName.ADMIN))]
    [ProducesResponseType<IntegrationTestResultDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<IntegrationTestResultDto>> TestSmtpIntegration(
        [FromBody] TestSmtpIntegrationRequest? request,
        [FromServices] EmailService emailService,
        [FromServices] AppDbContext dbContext,
        CancellationToken cancellationToken)
    {
        var recipient = request?.RecipientEmail?.Trim();
        if (string.IsNullOrWhiteSpace(recipient) && CurrentActorId is Guid actorId)
        {
            recipient = await dbContext.Employees.AsNoTracking()
                .Where(e => e.Id == actorId)
                .Select(e => e.Email)
                .FirstOrDefaultAsync(cancellationToken);
        }

        if (string.IsNullOrWhiteSpace(recipient))
        {
            return BadRequest(new { message = "Vui lòng cung cấp email người nhận để gửi email kiểm thử." });
        }

        var sw = Stopwatch.StartNew();
        var sent = await emailService.SendTestEmailAsync(recipient, cancellationToken);
        sw.Stop();
        return Ok(new IntegrationTestResultDto(
            sent,
            "SMTP Mail Server",
            sent
                ? $"Đã gửi email kiểm thử thành công tới {recipient}."
                : $"Không thể gửi email kiểm thử tới {recipient}. Vui lòng kiểm tra lại cấu hình SMTP/Mailpit.",
            sw.ElapsedMilliseconds));
    }
    #endregion
}
