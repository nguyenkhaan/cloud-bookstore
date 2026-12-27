using backend.src.Data;
using backend.src.Dto.Common;
using backend.src.Dto.RentalDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Helpers;

internal static class RentalQueryHelper
{
    internal sealed record CopyDisplayRow(
        Guid Id,
        string CopyBarcode,
        string TitleName,
        string? VolumeLabel,
        ConditionGrade ConditionGrade,
        Guid? EditionId = null);

    internal sealed record DetailQuerySpec(Guid SlipId, short? PreviewDays, DateTime NowUtc);

    internal sealed record ReturnQuoteHeader(
        Guid SlipId,
        string SlipNo,
        Guid CustomerId,
        string CustomerName,
        MembershipTierName TierName,
        DateTime ActivatedAt,
        DateTime EvaluatedAt);

    internal static async Task<PagedResult<RentalListItemResponse>> GetPagedAsync(
        AppDbContext dbContext,
        SystemSettingsService systemSettingsService,
        RentalQuery query,
        DateTime nowUtc,
        CancellationToken cancellationToken)
    {
        var page = Math.Max(1, query.Page);
        var pageSize = Math.Clamp(query.PageSize, 1, 100);
        var slipsQuery = await ApplyFiltersAsync(dbContext, query, nowUtc, cancellationToken);

        var totalCount = await slipsQuery.CountAsync(cancellationToken);
        var slips = await slipsQuery
            .OrderByDescending(s => s.CreatedAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        if (slips.Count == 0)
        {
            return new PagedResult<RentalListItemResponse>([], totalCount, page, pageSize);
        }

        var slipIds = slips.Select(s => s.Id).ToArray();
        var customerIds = slips.Select(s => s.CustomerId).Distinct().ToArray();
        var tierIds = slips.Select(s => s.TierId).Distinct().ToArray();

        var customers = await dbContext.Customers.AsNoTracking()
            .Where(c => customerIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, cancellationToken);
        var tiers = await dbContext.MembershipTiers.AsNoTracking()
            .Where(t => tierIds.Contains(t.Id))
            .ToDictionaryAsync(t => t.Id, cancellationToken);
        var linesBySlip = (await dbContext.RentalLines.AsNoTracking()
                .Where(l => slipIds.Contains(l.SlipId))
                .ToListAsync(cancellationToken))
            .GroupBy(l => l.SlipId)
            .ToDictionary(g => g.Key, g => g.ToList());

        var policy = await systemSettingsService.GetRentalPolicyAsync(cancellationToken);

        var items = slips.Select(slip => RentalResponseMapper.MapListItem(
            slip,
            customers.GetValueOrDefault(slip.CustomerId),
            tiers.GetValueOrDefault(slip.TierId),
            linesBySlip.GetValueOrDefault(slip.Id) ?? [],
            policy.MaxExtensions,
            nowUtc)).ToList();

        return new PagedResult<RentalListItemResponse>(items, totalCount, page, pageSize);
    }

    internal static async Task<RentalDetailResponse> BuildDetailResponseAsync(
        AppDbContext dbContext,
        SystemSettingsService systemSettingsService,
        DetailQuerySpec spec,
        CancellationToken cancellationToken)
    {
        if (spec.PreviewDays is <= 0)
        {
            throw new BadRequestException("Số ngày xem trước (previewDays) phải lớn hơn 0.");
        }

        var slip = await dbContext.RentalSlips.AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == spec.SlipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{spec.SlipId}'.");

        var customer = await dbContext.Customers.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng của phiếu thuê '{slip.SlipNo}'.");

        var tier = await RentalValidator.RequireTierAsync(dbContext, slip.TierId, cancellationToken);
        var lines = await dbContext.RentalLines.AsNoTracking()
            .Where(l => l.SlipId == slip.Id)
            .OrderBy(l => l.Id)
            .ToListAsync(cancellationToken);

        var copyMeta = await LoadCopyDisplayMapAsync(dbContext, lines.Select(l => l.CopyId), cancellationToken);
        var extensions = await LoadExtensionsAsync(dbContext, lines.Select(l => l.Id), cancellationToken);
        var employeeNames = await LoadEmployeeNamesAsync(dbContext, slip.CreatedBy, extensions, cancellationToken);
        var payments = await LoadSlipPaymentsAsync(dbContext, slip.Id, cancellationToken);
        var heldBookCount = await RentalValidator.CountHeldBooksAsync(dbContext, customer.Id, cancellationToken);
        var policy = await systemSettingsService.GetRentalPolicyAsync(cancellationToken);

        var effectiveLines = RentalResponseMapper.SelectEffectiveLines(slip.Status, lines);
        var lineById = lines.ToDictionary(l => l.Id);

        var lineResponses = effectiveLines
            .Select(line => RentalResponseMapper.MapLineItem(slip.Status, line, copyMeta.GetValueOrDefault(line.CopyId), spec.NowUtc))
            .ToList();

        var extensionResponses = extensions
            .Select(ext => RentalResponseMapper.MapExtensionItem(ext, lineById, copyMeta, employeeNames))
            .ToList();

        var totalDeposit = effectiveLines.Sum(l => l.DepositAmount);
        var previewFee = spec.PreviewDays.HasValue
            ? effectiveLines.Sum(l => RentalPricingHelper.CalculateDiscountedFee(spec.PreviewDays.Value, l.DailyRate, l.RentDiscountPct))
            : (long?)null;

        var hasRequiredIdentity = !string.IsNullOrWhiteSpace(customer.NationalId) &&
                                  !string.IsNullOrWhiteSpace(customer.Address);
        var draftHeldCount = slip.Status is RentalSlipStatus.DRAFT or RentalSlipStatus.AWAITING_DEPOSIT
            ? effectiveLines.Count
            : 0;

        return new RentalDetailResponse(
            slip.Id,
            slip.SlipNo,
            slip.Status,
            slip.RentDate,
            slip.CreatedAt,
            slip.ActivatedAt,
            slip.ClosedAt,
            slip.CreatedBy,
            employeeNames.GetValueOrDefault(slip.CreatedBy, string.Empty),
            new RentalCustomerSummaryResponse(
                customer.Id,
                customer.FullName,
                customer.Phone,
                customer.NationalId,
                customer.Address,
                customer.IsFlagged,
                customer.FlagReason,
                customer.EligibleSpend),
            new RentalTierSnapshotResponse(
                tier.Id,
                tier.Name,
                tier.MaxBooks,
                tier.MaxRentalDays,
                tier.RentDiscountPct,
                heldBookCount,
                Math.Max(0, tier.MaxBooks - heldBookCount - draftHeldCount)),
            lineResponses,
            extensionResponses,
            payments.Select(RentalResponseMapper.MapPayment).ToList(),
            totalDeposit,
            totalDeposit > RentalPricingHelper.IdentityVerificationThresholdVnd,
            hasRequiredIdentity,
            effectiveLines.Sum(l => l.BaseRentFee),
            effectiveLines.Sum(l => l.ExtensionFeeTotal),
            spec.PreviewDays,
            previewFee,
            lineResponses.Any(l => l.IsOverdue),
            new RentalPolicySnapshotResponse(
                policy.DepositRatePct,
                policy.MaxExtensions,
                policy.ExtensionDaysPerTime,
                policy.GracePeriodHours,
                policy.LatePenaltyRatePct,
                policy.DamagePenalties));
    }

    internal static async Task<ReturnSettlementResponse> BuildSettledReturnResponseAsync(
        AppDbContext dbContext,
        Guid slipId,
        Guid returnId,
        PaymentModel payment,
        CancellationToken cancellationToken)
    {
        var slip = await dbContext.RentalSlips.AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");
        var bookReturn = await dbContext.Returns.AsNoTracking()
            .FirstOrDefaultAsync(r => r.Id == returnId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy chứng từ trả sách với ID '{returnId}'.");
        var customer = await dbContext.Customers.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng của phiếu thuê '{slip.SlipNo}'.");
        var previousTier = await RentalValidator.RequireTierAsync(dbContext, slip.TierId, cancellationToken);
        var currentTier = await RentalValidator.RequireTierAsync(dbContext, customer.TierId, cancellationToken);

        var lines = await dbContext.RentalLines.AsNoTracking()
            .Where(l => l.ReturnId == bookReturn.Id)
            .OrderBy(l => l.Id)
            .ToListAsync(cancellationToken);

        var copyMeta = await LoadCopyDisplayMapAsync(dbContext, lines.Select(l => l.CopyId), cancellationToken);
        var activatedAt = slip.ActivatedAt ?? slip.CreatedAt;
        var evaluatedAt = bookReturn.SettledAt ?? bookReturn.ReturnedAt;

        var lineQuotes = lines
            .Select(line => RentalResponseMapper.MapSettledLineQuote(line, copyMeta[line.CopyId], activatedAt, evaluatedAt))
            .ToList();

        var quote = RentalResponseMapper.BuildReturnQuote(
            new ReturnQuoteHeader(slip.Id, slip.SlipNo, customer.Id, customer.FullName, previousTier.Name, activatedAt, evaluatedAt),
            lineQuotes,
            blockingReasons: []);

        return new ReturnSettlementResponse(
            bookReturn.Id,
            bookReturn.ReturnNo,
            slip.Id,
            slip.SlipNo,
            bookReturn.Status,
            bookReturn.ReturnedAt,
            bookReturn.SettledAt ?? bookReturn.ReturnedAt,
            quote,
            RentalResponseMapper.MapPayment(payment),
            customer.EligibleSpend,
            previousTier.Name,
            currentTier.Name,
            previousTier.Id != currentTier.Id);
    }

    internal static async Task<Dictionary<Guid, CopyDisplayRow>> LoadCopyDisplayMapAsync(
        AppDbContext dbContext,
        IEnumerable<Guid> copyIds,
        CancellationToken cancellationToken)
    {
        var distinctIds = copyIds.Distinct().ToArray();
        if (distinctIds.Length == 0)
        {
            return [];
        }

        return await (from copy in dbContext.BookCopies.AsNoTracking()
                      join edition in dbContext.Editions.AsNoTracking() on copy.EditionId equals edition.Id
                      join title in dbContext.Titles.AsNoTracking() on edition.TitleId equals title.Id
                      where distinctIds.Contains(copy.Id)
                      select new CopyDisplayRow(
                          copy.Id,
                          copy.CopyBarcode,
                          title.Name,
                          title.VolumeLabel,
                          copy.ConditionGrade,
                          copy.EditionId))
            .ToDictionaryAsync(x => x.Id, cancellationToken);
    }

    private static async Task<IQueryable<RentalSlipModel>> ApplyFiltersAsync(
        AppDbContext dbContext,
        RentalQuery query,
        DateTime nowUtc,
        CancellationToken cancellationToken)
    {
        var slipsQuery = dbContext.RentalSlips.AsNoTracking().AsQueryable();

        if (query.Status.HasValue)
        {
            slipsQuery = slipsQuery.Where(s => s.Status == query.Status.Value);
        }

        if (query.CustomerId.HasValue)
        {
            slipsQuery = slipsQuery.Where(s => s.CustomerId == query.CustomerId.Value);
        }

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var term = query.Search.Trim().ToLower();
            var normalizedBarcode = BookCopyValidator.NormalizeBarcode(query.Search);

            var matchingCustomerIds = await dbContext.Customers.AsNoTracking()
                .Where(c => c.FullName.ToLower().Contains(term) || c.Phone.ToLower().Contains(term))
                .Select(c => c.Id)
                .ToListAsync(cancellationToken);

            var matchingSlipIdsByCopy = normalizedBarcode is null
                ? []
                : await (from line in dbContext.RentalLines.AsNoTracking()
                         join copy in dbContext.BookCopies.AsNoTracking() on line.CopyId equals copy.Id
                         where copy.CopyBarcode.ToUpper().Contains(normalizedBarcode)
                         select line.SlipId)
                    .Distinct()
                    .ToListAsync(cancellationToken);

            slipsQuery = slipsQuery.Where(s =>
                s.SlipNo.ToLower().Contains(term) ||
                matchingCustomerIds.Contains(s.CustomerId) ||
                matchingSlipIdsByCopy.Contains(s.Id));
        }

        if (query.OverdueOnly == true)
        {
            var overdueSlipIds = await dbContext.RentalLines.AsNoTracking()
                .Where(l => l.Status == RentalLineStatus.RENTING && l.DueAt < nowUtc)
                .Select(l => l.SlipId)
                .Distinct()
                .ToListAsync(cancellationToken);

            slipsQuery = slipsQuery.Where(s => s.Status == RentalSlipStatus.ACTIVE && overdueSlipIds.Contains(s.Id));
        }

        return slipsQuery;
    }

    private static async Task<List<RentalExtensionModel>> LoadExtensionsAsync(
        AppDbContext dbContext,
        IEnumerable<Guid> lineIds,
        CancellationToken cancellationToken)
    {
        var ids = lineIds.ToArray();
        if (ids.Length == 0)
        {
            return [];
        }

        return await dbContext.RentalExtensions.AsNoTracking()
            .Where(e => ids.Contains(e.RentalLineId))
            .OrderBy(e => e.ExtendedAt)
            .ThenBy(e => e.Seq)
            .ToListAsync(cancellationToken);
    }

    private static async Task<Dictionary<Guid, string>> LoadEmployeeNamesAsync(
        AppDbContext dbContext,
        Guid createdBy,
        List<RentalExtensionModel> extensions,
        CancellationToken cancellationToken)
    {
        var ids = extensions.Select(e => e.PerformedBy).Append(createdBy).Distinct().ToArray();
        return await dbContext.Employees.AsNoTracking()
            .Where(e => ids.Contains(e.Id))
            .ToDictionaryAsync(e => e.Id, e => e.FullName, cancellationToken);
    }

    private static async Task<List<PaymentModel>> LoadSlipPaymentsAsync(
        AppDbContext dbContext,
        Guid slipId,
        CancellationToken cancellationToken)
    {
        var returnId = await dbContext.Returns.AsNoTracking()
            .Where(r => r.SlipId == slipId)
            .Select(r => (Guid?)r.Id)
            .FirstOrDefaultAsync(cancellationToken);

        return await dbContext.Payments.AsNoTracking()
            .Where(p => p.RentalSlipId == slipId || (returnId.HasValue && p.ReturnId == returnId.Value))
            .OrderBy(p => p.CreatedAt)
            .ToListAsync(cancellationToken);
    }
}
