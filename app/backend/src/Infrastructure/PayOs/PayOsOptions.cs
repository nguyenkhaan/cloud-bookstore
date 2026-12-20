namespace backend.src.Infrastructure.PayOs;

public sealed class PayOsOptions
{
    public string BaseUrl { get; set; } = "https://api-merchant.payos.vn";
    public int TimeoutSeconds { get; set; } = 15;
    public string ClientId { get; set; } = "";
    public string ApiKey { get; set; } = "";
    public string ChecksumKey { get; set; } = "";
    public string WebhookUrl { get; set; } = "";
    public string ReturnUrl { get; set; } = "";
    public string CancelUrl { get; set; } = "";
}
