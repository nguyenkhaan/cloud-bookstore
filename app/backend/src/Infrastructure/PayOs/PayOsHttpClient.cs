using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using backend.src.Exceptions;
using backend.src.Helpers;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace backend.src.Infrastructure.PayOs;

public sealed class PayOsHttpClient : IPayOsClient
{
    private const string PaymentRequests = "v2/payment-requests";
    private readonly HttpClient client;
    private readonly ILogger<PayOsHttpClient>? logger;

    [ActivatorUtilitiesConstructor]
    public PayOsHttpClient(HttpClient client, ILogger<PayOsHttpClient>? logger = null)
    {
        this.client = client;
        this.logger = logger;
    }

    public async Task<PayOsCreatePaymentLinkOutput> CreatePaymentLinkAsync(PayOsCredentials credentials,
        PayOsCreatePaymentLinkInput request, CancellationToken ct = default)
    {
        using var body = JsonContent.Create(new
        {
            request.OrderCode, request.Amount, request.Description, request.ReturnUrl, request.CancelUrl,
            expiredAt = request.ExpiredAtUnixSeconds,
            signature = PayOsSignatureHelper.ComputePaymentRequestSignature(request.Amount, request.CancelUrl,
                request.Description, request.OrderCode, request.ReturnUrl, credentials.ChecksumKey)
        });
        var result = await SendAsync<PayOsCreatePaymentLinkOutput>(HttpMethod.Post, PaymentRequests, credentials, body, ct);
        return result ?? throw Unavailable();
    }

    public async Task<bool> CancelPaymentLinkAsync(PayOsCredentials credentials, string paymentLinkIdOrOrderCode,
        string? cancellationReason = null, CancellationToken ct = default)
    {
        using var body = JsonContent.Create(new { cancellationReason });
        try
        {
            var result = await SendAsync<JsonElement>(HttpMethod.Post,
                $"{PaymentRequests}/{Uri.EscapeDataString(paymentLinkIdOrOrderCode)}/cancel", credentials, body, ct);
            return result.ValueKind is not (JsonValueKind.Null or JsonValueKind.Undefined);
        }
        catch (ServiceUnavailableException)
        {
            return false;
        }
    }

    public async Task<PayOsPaymentLinkInfo?> GetPaymentLinkAsync(PayOsCredentials credentials,
        string paymentLinkIdOrOrderCode, CancellationToken ct = default)
    {
        var result = await SendAsync<PaymentLinkData>(HttpMethod.Get,
            $"{PaymentRequests}/{Uri.EscapeDataString(paymentLinkIdOrOrderCode)}", credentials, null, ct);
        return result is null ? null : new(result.Id, result.OrderCode, result.Amount, result.AmountPaid,
            result.AmountRemaining, result.Status);
    }

    private async Task<T?> SendAsync<T>(HttpMethod method, string url, PayOsCredentials credentials,
        HttpContent? content, CancellationToken ct)
    {
        try
        {
            using var request = new HttpRequestMessage(method, url) { Content = content };
            request.Headers.Add("x-client-id", credentials.ClientId);
            request.Headers.Add("x-api-key", credentials.ApiKey);
            using var response = await client.SendAsync(request, ct);
            if (method == HttpMethod.Get && response.StatusCode == HttpStatusCode.NotFound) return default;
            if (!response.IsSuccessStatusCode)
            {
                logger?.LogWarning("PayOS request {Method} {Url} returned HTTP {StatusCode}.", method, url, (int)response.StatusCode);
                throw Unavailable();
            }
            var envelope = await response.Content.ReadFromJsonAsync<Envelope<T>>(cancellationToken: ct);
            if (envelope?.Code != "00")
            {
                logger?.LogWarning("PayOS request {Method} {Url} returned error code {Code}.", method, url, envelope?.Code ?? "<null>");
                throw Unavailable();
            }
            return envelope.Data;
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException or FormatException ||
            exception is OperationCanceledException && !ct.IsCancellationRequested)
        {
            logger?.LogWarning(exception, "PayOS request {Method} {Url} failed due to transport or payload error.", method, url);
            throw Unavailable();
        }
    }

    private static ServiceUnavailableException Unavailable() =>
        new("PayOS hiện không khả dụng.", new InvalidOperationException());

    private sealed record Envelope<T>(string Code, T? Data);
    private sealed record PaymentLinkData(string Id, long OrderCode, long Amount, long AmountPaid,
        long AmountRemaining, string Status);
}
