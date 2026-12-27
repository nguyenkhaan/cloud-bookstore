using backend.src.Data;
using backend.src.Dto.EditionDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Helpers;

/// <summary>
/// Counter-facing availability (BOOK-004/BOOK-006): counts only copies the POS would accept when scanned,
/// so every listed copy can be added to a sale or rental at lookup time.
/// </summary>
public static class EditionAvailabilityHelper
{
    public const string ChannelSale = "SALE";
    public const string ChannelRental = "RENTAL";
    public const int MinSearchLength = 2;

    /// <summary>
    /// AVAILABLE, priced, and not held by an active sale line or an open rental line
    /// (a copy scanned into another counter's draft stays AVAILABLE but is rejected by the POS).
    /// </summary>
    private static IQueryable<BookCopyModel> UnheldPricedAvailableCopies(AppDbContext dbContext) =>
        dbContext.BookCopies.AsNoTracking().Where(c =>
            c.Status == BookCopyStatus.AVAILABLE &&
            c.SellingPrice > 0 &&
            !dbContext.SaleInvoiceLines.Any(l => l.CopyId == c.Id && l.Status == SaleInvoiceLineStatus.ACTIVE) &&
            !dbContext.RentalLines.Any(l => l.CopyId == c.Id &&
                (l.Status == RentalLineStatus.PENDING_DEPOSIT || l.Status == RentalLineStatus.RENTING)));

    /// <summary>
    /// Copies the POS would accept for the channel, matched by CopyBarcode, title/volume/author or ISBN.
    /// Barcode prefix matches come first so a partially typed CopyBarcode surfaces its copy at the top.
    /// </summary>
    public static async Task<IReadOnlyList<AvailableCopySearchItemResponse>> SearchCopiesAsync(
        AppDbContext dbContext,
        AvailableCopySearchQuery query,
        CancellationToken cancellationToken = default)
    {
        var channel = NormalizeChannel(query.Channel);
        var term = query.Search?.Trim() ?? string.Empty;
        if (term.Length < MinSearchLength) return [];

        var lowered = term.ToLower();
        var isbnTerm = term.Replace("-", "").Replace(" ", "");

        var copies = ForChannel(UnheldPricedAvailableCopies(dbContext), channel);
        var rows = from c in copies
                   join e in dbContext.Editions.AsNoTracking() on c.EditionId equals e.Id
                   join t in dbContext.Titles.AsNoTracking() on e.TitleId equals t.Id
                   where c.CopyBarcode.ToLower().Contains(lowered) ||
                         t.Name.ToLower().Contains(lowered) ||
                         (t.VolumeLabel != null && t.VolumeLabel.ToLower().Contains(lowered)) ||
                         (t.Author != null && t.Author.ToLower().Contains(lowered)) ||
                         (isbnTerm.Length > 0 && e.Isbn != null && e.Isbn.Replace("-", "").Replace(" ", "").Contains(isbnTerm))
                   select new { Copy = c, Edition = e, Title = t };

        var page = await rows
            .OrderByDescending(x => x.Copy.CopyBarcode.ToLower().StartsWith(lowered))
            .ThenBy(x => x.Title.Name)
            .ThenBy(x => x.Title.VolumeLabel)
            .ThenBy(x => x.Copy.CopyBarcode)
            .Take(query.Limit)
            .ToListAsync(cancellationToken);
        if (page.Count == 0) return [];

        var editionIds = page.Select(x => x.Edition.Id).Distinct().ToList();
        var ready = UnheldPricedAvailableCopies(dbContext);
        var counts = await dbContext.Editions.AsNoTracking()
            .Where(e => editionIds.Contains(e.Id))
            .Select(e => new
            {
                e.Id,
                Sale = ready.Count(c => c.EditionId == e.Id && c.Availability != BookChannelAvailability.RENTAL_ONLY),
                Rental = ready.Count(c => c.EditionId == e.Id &&
                                          c.Availability != BookChannelAvailability.SALE_ONLY &&
                                          c.RentalRate > 0)
            })
            .ToDictionaryAsync(x => x.Id, cancellationToken);

        return page.Select(x => new AvailableCopySearchItemResponse(
            x.Copy.Id,
            x.Copy.CopyBarcode,
            x.Copy.ShelfCode,
            x.Copy.ConditionGrade,
            x.Copy.Availability,
            x.Copy.SellingPrice,
            x.Copy.RentalRate,
            CanSell: x.Copy.Availability != BookChannelAvailability.RENTAL_ONLY,
            CanRent: x.Copy.Availability != BookChannelAvailability.SALE_ONLY && x.Copy.RentalRate > 0,
            x.Edition.Id,
            x.Title.Name,
            x.Title.VolumeLabel,
            x.Edition.EditionStatement,
            x.Edition.Isbn,
            counts[x.Edition.Id].Sale,
            counts[x.Edition.Id].Rental)).ToList();
    }

    private static IQueryable<BookCopyModel> ForChannel(IQueryable<BookCopyModel> copies, string? channel) => channel switch
    {
        ChannelSale => copies.Where(c => c.Availability != BookChannelAvailability.RENTAL_ONLY),
        ChannelRental => copies.Where(c => c.Availability != BookChannelAvailability.SALE_ONLY && c.RentalRate > 0),
        _ => copies.Where(c => c.Availability != BookChannelAvailability.RENTAL_ONLY ||
                               (c.Availability != BookChannelAvailability.SALE_ONLY && c.RentalRate > 0))
    };

    public static async Task<EditionAvailabilityDetailResponse> GetDetailAsync(
        AppDbContext dbContext,
        Guid editionId,
        string? channel,
        CancellationToken cancellationToken = default)
    {
        var normalizedChannel = NormalizeChannel(channel);

        var row = await (from e in dbContext.Editions.AsNoTracking()
                         where e.Id == editionId
                         join t in dbContext.Titles.AsNoTracking() on e.TitleId equals t.Id
                         select new { Edition = e, Title = t })
            .FirstOrDefaultAsync(cancellationToken)
            ?? throw new NotFoundException($"Ấn bản với ID '{editionId}' không tồn tại.");

        var copies = (await UnheldPricedAvailableCopies(dbContext)
                .Where(c => c.EditionId == editionId)
                .ToListAsync(cancellationToken))
            .Select(c => new AvailableCopyResponse(
                c.Id,
                c.CopyBarcode,
                c.ShelfCode,
                c.ConditionGrade,
                c.Availability,
                c.SellingPrice,
                c.RentalRate,
                CanSell: c.Availability != BookChannelAvailability.RENTAL_ONLY,
                CanRent: c.Availability != BookChannelAvailability.SALE_ONLY && c.RentalRate > 0))
            .Where(c => c.CanSell || c.CanRent)
            .ToList();

        var listed = copies
            .Where(c => normalizedChannel switch
            {
                ChannelSale => c.CanSell,
                ChannelRental => c.CanRent,
                _ => true
            })
            .OrderBy(c => c.ShelfCode ?? string.Empty, StringComparer.Ordinal)
            .ThenBy(c => c.CopyBarcode, StringComparer.Ordinal)
            .ToList();

        return new EditionAvailabilityDetailResponse(
            row.Edition.Id,
            row.Title.Id,
            row.Title.Name,
            row.Title.VolumeLabel,
            row.Title.Author,
            row.Edition.EditionStatement,
            row.Edition.Isbn,
            row.Edition.Publisher,
            row.Edition.PublishYear,
            copies.Count(c => c.CanSell),
            copies.Count(c => c.CanRent),
            listed);
    }

    private static string? NormalizeChannel(string? channel)
    {
        if (string.IsNullOrWhiteSpace(channel)) return null;
        var upper = channel.Trim().ToUpperInvariant();
        return upper is ChannelSale or ChannelRental
            ? upper
            : throw new BadRequestException("Kênh giao dịch (channel) chỉ nhận SALE hoặc RENTAL.");
    }
}
