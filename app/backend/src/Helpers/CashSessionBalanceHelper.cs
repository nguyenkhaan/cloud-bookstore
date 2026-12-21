using backend.src.Data;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Helpers;

public sealed record CashSessionBalance(
    long CashInTotal,
    long CashOutTotal,
    long ApprovedAdjustmentInTotal,
    long ApprovedAdjustmentOutTotal,
    long PostCloseAdjustmentNet,
    long TheoreticalBalance);

public static class CashSessionBalanceHelper
{
    public static string GetSessionCode(Guid id) => $"CS-{id:N}"[..11].ToUpperInvariant();

    public static async Task<CashSessionModel?> LockAsync(
        AppDbContext db,
        Guid id,
        CancellationToken cancellationToken = default)
    {
        if (db.Database.IsRelational())
        {
            return await db.CashSessions
                .FromSqlInterpolated($"SELECT * FROM cash_sessions WHERE \"Id\" = {id} FOR UPDATE")
                .SingleOrDefaultAsync(cancellationToken);
        }

        return await db.CashSessions.SingleOrDefaultAsync(x => x.Id == id, cancellationToken);
    }

    public static async Task<CashSessionBalance> CalculateAsync(
        AppDbContext db,
        CashSessionModel session,
        CancellationToken cancellationToken = default)
    {
        var payments = await db.Payments.AsNoTracking()
            .Where(x => x.CashSessionId == session.Id && x.Method == PaymentMethod.CASH && x.Status == PaymentStatus.SUCCEEDED)
            .GroupBy(x => x.Direction)
            .Select(x => new { Direction = x.Key, Amount = x.Sum(p => p.Amount) })
            .ToListAsync(cancellationToken);
        var adjustments = await db.CashSessionAdjustments.AsNoTracking()
            .Where(x => x.CashSessionId == session.Id && x.Status == CashAdjustmentStatus.APPROVED)
            .GroupBy(x => new { x.Direction, x.IsPostClose })
            .Select(x => new { x.Key.Direction, x.Key.IsPostClose, Amount = x.Sum(a => a.Amount) })
            .ToListAsync(cancellationToken);

        var cashIn = payments.Where(x => x.Direction == PaymentDirection.IN).Select(x => x.Amount).SingleOrDefault();
        var cashOut = payments.Where(x => x.Direction == PaymentDirection.OUT).Select(x => x.Amount).SingleOrDefault();
        var adjustmentIn = adjustments.Where(x => !x.IsPostClose && x.Direction == CashAdjustmentDirection.IN).Select(x => x.Amount).SingleOrDefault();
        var adjustmentOut = adjustments.Where(x => !x.IsPostClose && x.Direction == CashAdjustmentDirection.OUT).Select(x => x.Amount).SingleOrDefault();
        var postCloseIn = adjustments.Where(x => x.IsPostClose && x.Direction == CashAdjustmentDirection.IN).Select(x => x.Amount).SingleOrDefault();
        var postCloseOut = adjustments.Where(x => x.IsPostClose && x.Direction == CashAdjustmentDirection.OUT).Select(x => x.Amount).SingleOrDefault();

        return new(
            cashIn,
            cashOut,
            adjustmentIn,
            adjustmentOut,
            postCloseIn - postCloseOut,
            session.OpeningBalance + cashIn - cashOut + adjustmentIn - adjustmentOut);
    }

    public static void EnsureSufficientBalance(long balance, long amount)
    {
        if (amount > balance)
            throw new Exceptions.ConflictException("Số tiền rút vượt quá tiền lý thuyết trong két. Vui lòng nạp thêm tiền hoặc thanh toán qua chuyển khoản.");
    }
}
