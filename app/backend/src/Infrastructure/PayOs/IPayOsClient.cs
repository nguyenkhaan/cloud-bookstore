namespace backend.src.Infrastructure.PayOs;

public sealed record PayOsCredentials(string ClientId, string ApiKey, string ChecksumKey);

public sealed record PayOsCreatePaymentLinkInput(long OrderCode, long Amount, string Description,
    string ReturnUrl, string CancelUrl, long? ExpiredAtUnixSeconds);

public sealed record PayOsCreatePaymentLinkOutput(long OrderCode, string PaymentLinkId, string CheckoutUrl,
    string Status, string? QrCode = null);

public sealed record PayOsPaymentLinkInfo(string PaymentLinkId, long OrderCode, long Amount, long AmountPaid,
    long AmountRemaining, string Status);

public interface IPayOsClient
{
    Task<PayOsCreatePaymentLinkOutput> CreatePaymentLinkAsync(PayOsCredentials credentials,
        PayOsCreatePaymentLinkInput request, CancellationToken ct = default);

    Task<bool> CancelPaymentLinkAsync(PayOsCredentials credentials, string paymentLinkIdOrOrderCode,
        string? cancellationReason = null, CancellationToken ct = default);

    Task<PayOsPaymentLinkInfo?> GetPaymentLinkAsync(PayOsCredentials credentials, string paymentLinkIdOrOrderCode,
        CancellationToken ct = default);
}
