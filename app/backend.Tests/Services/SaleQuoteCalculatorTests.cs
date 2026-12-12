using backend.src.Helpers;
using Xunit;

namespace backend.Tests.Services;

public sealed class SaleQuoteCalculatorTests
{
    [Theory]
    [InlineData(100, 0, 100, 0)]
    [InlineData(100, 5, 95, 5)]
    [InlineData(101, 5, 96, 5)]
    [InlineData(100, 10, 90, 10)]
    public void CalculateUsesServerDiscountAndRoundsFractionalVndUp(long price, decimal discount, long total, long discountAmount)
    {
        var quote = SaleQuoteCalculator.Calculate(price, discount);

        Assert.Equal(total, quote.FinalPrice);
        Assert.Equal(discountAmount, quote.DiscountAmount);
    }
}
