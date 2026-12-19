namespace backend.src.Helpers;

/// <summary>
/// Authoritative rental pricing, day-block and VND integer rounding calculations (PDR-003, PDR-010).
/// </summary>
public static class RentalPricingHelper
{
    public const long IdentityVerificationThresholdVnd = 1_000_000L;

    public static long RoundVnd(decimal amount)
        => (long)Math.Round(amount, 0, MidpointRounding.AwayFromZero);

    public static long CalculateDiscountedFee(int days, long dailyRate, decimal rentDiscountPct)
    {
        if (days <= 0 || dailyRate <= 0)
        {
            return 0L;
        }

        var discountFactor = 1m - (rentDiscountPct / 100m);
        return Math.Max(0L, RoundVnd(days * dailyRate * discountFactor));
    }

    /// <summary>
    /// Actual held days rounded up in 24-hour blocks, minimum 1 day (PDR-010).
    /// </summary>
    public static short CalculateHeldDays(DateTime activatedAt, DateTime returnedAt)
    {
        var elapsedHours = Math.Max(0d, (returnedAt - activatedAt).TotalHours);
        var days = (int)Math.Ceiling(elapsedHours / 24.0);
        return (short)Math.Clamp(Math.Max(1, days), 1, short.MaxValue);
    }

    /// <summary>
    /// Late days after grace period, rounded up in 24-hour blocks (PDR-010).
    /// </summary>
    public static short CalculateLateDays(DateTime dueAt, DateTime returnedAt, int gracePeriodHours)
    {
        var graceDeadline = dueAt.AddHours(Math.Max(0, gracePeriodHours));
        if (returnedAt <= graceDeadline)
        {
            return 0;
        }

        var overdueHours = (returnedAt - graceDeadline).TotalHours;
        var days = (int)Math.Ceiling(overdueHours / 24.0);
        return (short)Math.Clamp(Math.Max(1, days), 1, short.MaxValue);
    }

    /// <summary>
    /// Late penalty capped at actual selling price snapshot; no membership discount applies (PDR-010).
    /// </summary>
    public static long CalculateLatePenalty(
        short lateDays,
        long dailyRate,
        long bookPriceSnapshot,
        decimal latePenaltyRatePct)
    {
        if (lateDays <= 0 || dailyRate <= 0 || bookPriceSnapshot <= 0 || latePenaltyRatePct <= 0m)
        {
            return 0L;
        }

        var rawPenalty = RoundVnd(lateDays * dailyRate * (latePenaltyRatePct / 100m));
        return Math.Min(bookPriceSnapshot, Math.Max(0L, rawPenalty));
    }
}
