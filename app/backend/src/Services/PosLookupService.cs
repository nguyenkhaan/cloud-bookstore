using backend.src.Data;
using backend.src.Dto.PosDto;
using backend.src.Exceptions;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services;

public sealed class PosLookupService(AppDbContext dbContext)
{
    public async Task<PosSeriesPickerResponse> GetSeriesPickerAsync(
        Guid seriesId,
        string? mode,
        CancellationToken cancellationToken = default)
    {
        var isSale = string.Equals(mode, "sale", StringComparison.OrdinalIgnoreCase);
        if (!isSale && !string.Equals(mode, "buyback", StringComparison.OrdinalIgnoreCase))
            throw new BadRequestException("mode must be sale or buyback.");

        var series = await dbContext.BookSeries.AsNoTracking()
            .Where(item => item.Id == seriesId && item.IsActive)
            .Select(item => new { item.Id, item.Name })
            .SingleOrDefaultAsync(cancellationToken)
            ?? throw new NotFoundException($"Series '{seriesId}' was not found.");

        var titles = await dbContext.Titles.AsNoTracking()
            .Where(title => title.SeriesId == seriesId && title.IsActive)
            .OrderBy(title => title.Name)
            .Select(title => new PosSeriesPickerTitle(
                title.Id,
                title.Name,
                title.VolumeLabel,
                dbContext.Editions.AsNoTracking()
                    .Where(edition => edition.TitleId == title.Id && edition.IsActive)
                    .OrderBy(edition => edition.PublishYear)
                    .Select(edition => new PosSeriesPickerEdition(
                        edition.Id,
                        edition.Isbn,
                        edition.Publisher,
                        edition.PublishYear,
                        edition.CoverPrice,
                        isSale
                            ? dbContext.BookCopies.AsNoTracking()
                                .Where(copy => copy.EditionId == edition.Id &&
                                    copy.Status == BookCopyStatus.AVAILABLE &&
                                    (copy.Availability == BookChannelAvailability.BOTH || copy.Availability == BookChannelAvailability.SALE_ONLY) &&
                                    copy.SellingPrice != null)
                                .OrderBy(copy => copy.CopyBarcode)
                                .Select(copy => new PosSeriesPickerCopy(copy.CopyBarcode, copy.ConditionGrade, copy.SellingPrice!.Value))
                                .ToList()
                            : new List<PosSeriesPickerCopy>()))
                    .ToList()))
            .ToListAsync(cancellationToken);

        return new PosSeriesPickerResponse(series.Id, series.Name, titles);
    }
}
