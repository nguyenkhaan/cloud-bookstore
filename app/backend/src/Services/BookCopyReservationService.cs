using backend.src.Data;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace backend.src.Services;

public sealed class BookCopyReservationService(AppDbContext dbContext)
{
    public async Task ClaimAsync(
        PosReservationOwnerType ownerType,
        Guid ownerId,
        IReadOnlyCollection<Guid> copyIds,
        Guid claimedBy,
        DateTimeOffset expiresAt,
        CancellationToken cancellationToken = default)
    {
        ValidateClaim(ownerId, copyIds, claimedBy, expiresAt);
        if (ownerType is not (PosReservationOwnerType.SALE or PosReservationOwnerType.RENTAL))
            throw new ArgumentOutOfRangeException(nameof(ownerType));
        var orderedCopyIds = copyIds.Order().ToArray();
        var transaction = dbContext.Database.CurrentTransaction;
        var ownsTransaction = transaction is null;
        transaction ??= await dbContext.Database.BeginTransactionAsync(cancellationToken);

        try
        {
            var copies = await dbContext.BookCopies
                .FromSqlInterpolated($"SELECT * FROM public.book_copies WHERE \"Id\" = ANY({orderedCopyIds}) ORDER BY \"Id\" FOR UPDATE")
                .AsNoTracking()
                .ToListAsync(cancellationToken);
            if (copies.Count != orderedCopyIds.Length)
                throw new ConflictException("One or more requested copies no longer exist.");

            foreach (var copy in copies)
                ValidateCopy(copy, ownerType);

            foreach (var copyId in orderedCopyIds)
            {
                var updated = await dbContext.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO public.book_copy_reservations
                        ("CopyId", "OwnerType", "OwnerId", "ExpiresAt", "ClaimedBy", "ClaimedAt", "LegacyHold")
                    VALUES
                        ({copyId}, {ownerType.ToString()}, {ownerId}, {expiresAt}, {claimedBy}, now(), false)
                    ON CONFLICT ("CopyId") DO UPDATE SET
                        "OwnerType" = EXCLUDED."OwnerType",
                        "OwnerId" = EXCLUDED."OwnerId",
                        "ExpiresAt" = EXCLUDED."ExpiresAt",
                        "Version" = book_copy_reservations."Version" + 1,
                        "ClaimedBy" = EXCLUDED."ClaimedBy",
                        "ClaimedAt" = now(),
                        "LegacyHold" = false
                    WHERE (book_copy_reservations."OwnerType" = EXCLUDED."OwnerType"
                           AND book_copy_reservations."OwnerId" = EXCLUDED."OwnerId")
                       OR (NOT book_copy_reservations."LegacyHold"
                           AND book_copy_reservations."ExpiresAt" <= now())
                    """, cancellationToken);
                if (updated != 1)
                    throw new ConflictException("A requested copy is reserved by another active POS command.");
            }

            if (ownsTransaction)
                await transaction.CommitAsync(cancellationToken);
        }
        catch
        {
            if (ownsTransaction)
                await transaction.RollbackAsync(cancellationToken);
            throw;
        }
        finally
        {
            if (ownsTransaction)
                await transaction.DisposeAsync();
        }
    }

    public async Task<int> ReleaseOwnerAsync(
        PosReservationOwnerType ownerType,
        Guid ownerId,
        CancellationToken cancellationToken = default)
    {
        if (ownerId == Guid.Empty)
            throw new ConflictException("A valid reservation owner is required.");

        var transaction = dbContext.Database.CurrentTransaction;
        var ownsTransaction = transaction is null;
        transaction ??= await dbContext.Database.BeginTransactionAsync(cancellationToken);
        try
        {
            await LockOwnerAsync(ownerType, ownerId, cancellationToken);
            var paymentIsPending = ownerType switch
            {
                PosReservationOwnerType.SALE => await dbContext.Payments.AnyAsync(
                    payment => payment.SaleInvoiceId == ownerId && payment.Status == PaymentStatus.PENDING,
                    cancellationToken),
                PosReservationOwnerType.RENTAL => await dbContext.Payments.AnyAsync(
                    payment => payment.RentalSlipId == ownerId && payment.Status == PaymentStatus.PENDING,
                    cancellationToken),
                _ => throw new ArgumentOutOfRangeException(nameof(ownerType))
            };
            if (paymentIsPending)
                throw new ConflictException("A pending payment must be confirmed cancelled or expired before releasing its copy reservation.");

            var released = await dbContext.Database.ExecuteSqlInterpolatedAsync($"""
                DELETE FROM public.book_copy_reservations
                WHERE "OwnerType" = {ownerType.ToString()} AND "OwnerId" = {ownerId}
                """, cancellationToken);
            if (ownsTransaction)
                await transaction.CommitAsync(cancellationToken);
            return released;
        }
        catch
        {
            if (ownsTransaction)
                await transaction.RollbackAsync(cancellationToken);
            throw;
        }
        finally
        {
            if (ownsTransaction)
                await transaction.DisposeAsync();
        }
    }

    private async Task LockOwnerAsync(PosReservationOwnerType ownerType, Guid ownerId, CancellationToken cancellationToken)
    {
        var table = ownerType switch
        {
            PosReservationOwnerType.SALE => "sale_invoices",
            PosReservationOwnerType.RENTAL => "rental_slips",
            _ => throw new ArgumentOutOfRangeException(nameof(ownerType))
        };
        var connection = dbContext.Database.GetDbConnection();
        await using var command = connection.CreateCommand();
        command.Transaction = dbContext.Database.CurrentTransaction!.GetDbTransaction();
        command.CommandText = $"SELECT \"Id\" FROM public.{table} WHERE \"Id\" = @ownerId FOR UPDATE";
        var parameter = command.CreateParameter();
        parameter.ParameterName = "ownerId";
        parameter.Value = ownerId;
        command.Parameters.Add(parameter);
        await command.ExecuteScalarAsync(cancellationToken);
    }

    private static void ValidateClaim(Guid ownerId, IReadOnlyCollection<Guid> copyIds, Guid claimedBy, DateTimeOffset expiresAt)
    {
        if (ownerId == Guid.Empty || claimedBy == Guid.Empty)
            throw new ConflictException("A valid owner and staff actor are required to claim copies.");
        if (copyIds.Count == 0 || copyIds.Any(copyId => copyId == Guid.Empty))
            throw new ConflictException("At least one valid physical copy is required.");
        if (copyIds.Count != copyIds.Distinct().Count())
            throw new ConflictException("The same physical copy cannot be claimed twice in one command.");
        if (expiresAt <= DateTimeOffset.UtcNow)
            throw new ConflictException("A copy reservation must expire in the future.");
    }

    private static void ValidateCopy(BookCopyModel copy, PosReservationOwnerType ownerType)
    {
        if (copy.Status != BookCopyStatus.AVAILABLE)
            throw new ConflictException("A requested copy is not available.");

        var allowedChannel = ownerType == PosReservationOwnerType.SALE
            ? copy.Availability is BookChannelAvailability.BOTH or BookChannelAvailability.SALE_ONLY
            : copy.Availability is BookChannelAvailability.BOTH or BookChannelAvailability.RENTAL_ONLY;
        if (!allowedChannel)
            throw new ConflictException("A requested copy is not available for this POS channel.");

        if (copy.SellingPrice is null ||
            (ownerType == PosReservationOwnerType.RENTAL && copy.RentalRate is null))
            throw new ConflictException("A requested copy is missing a required database price.");
    }
}
