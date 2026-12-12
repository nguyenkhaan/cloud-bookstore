namespace backend.src.Helpers;

public static class SaleQuoteCalculator
{
    public static SaleLineQuote Calculate(long listPrice, decimal discountPct)
    {
        if (listPrice < 0 || discountPct is < 0 or > 100)
            throw new ArgumentOutOfRangeException(nameof(discountPct));

        var finalPrice = checked((long)Math.Ceiling(listPrice * (100m - discountPct) / 100m));
        return new SaleLineQuote(listPrice, discountPct, listPrice - finalPrice, finalPrice);
    }
}

public sealed record SaleLineQuote(long ListPrice, decimal DiscountPct, long DiscountAmount, long FinalPrice);
