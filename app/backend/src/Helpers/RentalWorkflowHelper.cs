using backend.src.Data;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace backend.src.Helpers;

internal static class RentalWorkflowHelper
{
    private const int MaxSequentialCodeAttempts = 100;
    private const int MaxCodeLength = 20;

    internal static async Task<IDbContextTransaction?> BeginTransactionIfRelationalAsync(
        AppDbContext dbContext,
        CancellationToken cancellationToken)
        => dbContext.Database.IsRelational()
            ? await dbContext.Database.BeginTransactionAsync(cancellationToken)
            : null;

    internal static Task<Guid?> FindOpenCashSessionIdAsync(
        AppDbContext dbContext,
        PaymentMethod method,
        CancellationToken cancellationToken)
    {
        if (method != PaymentMethod.CASH)
        {
            return Task.FromResult<Guid?>(null);
        }

        return dbContext.CashSessions.AsNoTracking()
            .Where(s => s.Status == CashSessionStatus.OPEN)
            .OrderByDescending(s => s.OpenedAt)
            .Select(s => (Guid?)s.Id)
            .FirstOrDefaultAsync(cancellationToken);
    }

    internal static async Task<PaymentModel?> FindMatchingIdempotentPaymentAsync(
        AppDbContext dbContext,
        IdempotencyLookup lookup,
        CancellationToken cancellationToken)
    {
        var existing = await dbContext.Payments.AsNoTracking()
            .FirstOrDefaultAsync(p => p.IdempotencyKey == lookup.IdempotencyKey, cancellationToken);

        if (existing is null)
        {
            return null;
        }

        var isSameSlip = existing.RentalSlipId == lookup.SlipId;
        var isAllowedType = lookup.AllowedPaymentTypes.Contains(existing.PaymentType);
        var hasRequiredReturn = !lookup.RequireReturnId || existing.ReturnId.HasValue;

        if (isSameSlip && isAllowedType && existing.Status == PaymentStatus.SUCCEEDED && hasRequiredReturn)
        {
            return existing;
        }

        throw new ConflictException("IdempotencyKey đã được sử dụng cho một giao dịch thanh toán khác.");
    }

    internal static async Task<PaymentModel> CreateSucceededPaymentAsync(
        AppDbContext dbContext,
        PaymentCreationSpec spec,
        CancellationToken cancellationToken)
    {
        var openCashSessionId = await FindOpenCashSessionIdAsync(dbContext, spec.Method, cancellationToken);
        var paymentNo = await GeneratePaymentNoAsync(dbContext, spec.NumberTag, cancellationToken);

        var payment = new PaymentModel
        {
            Id = Guid.NewGuid(),
            PaymentNo = paymentNo,
            IdempotencyKey = spec.IdempotencyKey,
            Direction = spec.Direction,
            PaymentType = spec.PaymentType,
            Method = spec.Method,
            Amount = spec.Amount,
            Status = PaymentStatus.SUCCEEDED,
            CashSessionId = openCashSessionId,
            RentalSlipId = spec.RentalSlipId,
            ReturnId = spec.ReturnId,
            CashReceived = spec.Direction == PaymentDirection.IN && spec.Method == PaymentMethod.CASH
                ? (spec.CashReceived ?? spec.Amount)
                : null,
            BankReference = spec.Method == PaymentMethod.BANK_TRANSFER ? spec.BankReference : null,
            CreatedBy = spec.ActorId,
            CreatedAt = spec.OccurredAtUtc,
            PaidAt = spec.OccurredAtUtc
        };

        dbContext.Payments.Add(payment);
        return payment;
    }

    internal static Task<string> GenerateSlipNoAsync(
        AppDbContext dbContext,
        DateTime nowUtc,
        CancellationToken cancellationToken)
    {
        var prefix = $"RENT-{nowUtc:yyyyMMdd}-";
        return GenerateUniqueCodeAsync(
            prefix,
            digits: 4,
            countExisting: () => dbContext.RentalSlips.AsNoTracking().CountAsync(s => s.SlipNo.StartsWith(prefix), cancellationToken),
            exists: candidate => dbContext.RentalSlips.AsNoTracking().AnyAsync(s => s.SlipNo == candidate, cancellationToken),
            fallbackPrefix: "RENT-");
    }

    internal static Task<string> GenerateReturnNoAsync(
        AppDbContext dbContext,
        DateTime nowUtc,
        CancellationToken cancellationToken)
    {
        var prefix = $"RET-{nowUtc:yyyyMMdd}-";
        return GenerateUniqueCodeAsync(
            prefix,
            digits: 4,
            countExisting: () => dbContext.Returns.AsNoTracking().CountAsync(r => r.ReturnNo.StartsWith(prefix), cancellationToken),
            exists: candidate => dbContext.Returns.AsNoTracking().AnyAsync(r => r.ReturnNo == candidate, cancellationToken),
            fallbackPrefix: "RET-");
    }

    internal static Task<string> GeneratePaymentNoAsync(
        AppDbContext dbContext,
        string tag,
        CancellationToken cancellationToken)
    {
        var prefix = $"PAY-{tag}-";
        return GenerateUniqueCodeAsync(
            prefix,
            digits: 6,
            countExisting: () => dbContext.Payments.AsNoTracking().CountAsync(cancellationToken),
            exists: candidate => dbContext.Payments.AsNoTracking().AnyAsync(p => p.PaymentNo == candidate, cancellationToken),
            fallbackPrefix: "PAY-");
    }

    private static async Task<string> GenerateUniqueCodeAsync(
        string prefix,
        int digits,
        Func<Task<int>> countExisting,
        Func<string, Task<bool>> exists,
        string fallbackPrefix)
    {
        var existingCount = await countExisting();
        for (var offset = 1; offset <= MaxSequentialCodeAttempts; offset++)
        {
            var candidate = $"{prefix}{(existingCount + offset).ToString($"D{digits}")}";
            if (candidate.Length > MaxCodeLength)
            {
                candidate = candidate[..MaxCodeLength];
            }

            if (!await exists(candidate))
            {
                return candidate;
            }
        }

        return $"{fallbackPrefix}{Guid.NewGuid():N}"[..MaxCodeLength].ToUpperInvariant();
    }

    internal sealed record IdempotencyLookup(
        string IdempotencyKey,
        Guid SlipId,
        IReadOnlyCollection<PaymentType> AllowedPaymentTypes,
        bool RequireReturnId);

    internal sealed record PaymentCreationSpec(
        string NumberTag,
        string IdempotencyKey,
        PaymentDirection Direction,
        PaymentType PaymentType,
        PaymentMethod Method,
        long Amount,
        Guid RentalSlipId,
        Guid? ReturnId,
        long? CashReceived,
        string? BankReference,
        Guid ActorId,
        DateTime OccurredAtUtc);
}
