namespace backend.src.Infrastructure.PayOs;

public sealed class PayOsOptions
{
    public string BaseUrl { get; set; } = "https://api-merchant.payos.vn";
    public int TimeoutSeconds { get; set; } = 15;
}
