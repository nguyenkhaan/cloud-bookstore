using System.Net;
using System.Text;
using backend.src.Exceptions;
using backend.src.Infrastructure.PayOs;
using Microsoft.Extensions.Logging;
using Xunit;

namespace backend.Tests.Infrastructure;

public sealed class PayOsHttpClientTests
{
    private const string ClientId = "secret-client-id-9876";
    private const string ApiKey = "secret-api-key-5432";
    private const string ChecksumKey = "secret-checksum-key-1111";

    private static readonly PayOsCredentials Credentials = new(ClientId, ApiKey, ChecksumKey);
    private static readonly PayOsCreatePaymentLinkInput SampleInput = new(
        42, 100_000, "CB0000042", "https://shop.example/return", "https://shop.example/cancel", 1_900_000_000);

    [Theory]
    [InlineData(HttpStatusCode.InternalServerError, "{\"code\":\"99\",\"desc\":\"boom secret-api-key-5432\"}")]
    [InlineData(HttpStatusCode.OK, "{\"code\":\"231\",\"desc\":\"already cancelled\",\"data\":null}")]
    [InlineData(HttpStatusCode.OK, "not-json")]
    public async Task Upstream_errors_throw_generic_unavailable_without_leaking_secrets_in_logs_or_exception(
        HttpStatusCode statusCode, string responseBody)
    {
        var logger = new CapturingLogger<PayOsHttpClient>();
        using var http = new HttpClient(new StubHandler(_ => new HttpResponseMessage(statusCode)
        {
            Content = new StringContent(responseBody, Encoding.UTF8, "application/json")
        }))
        {
            BaseAddress = new Uri("https://api-merchant.payos.vn/")
        };
        var client = new PayOsHttpClient(http, logger);

        var exception = await Assert.ThrowsAsync<ServiceUnavailableException>(() =>
            client.CreatePaymentLinkAsync(Credentials, SampleInput));

        AssertNoSecrets(exception.ToString());
        foreach (var entry in logger.Messages) AssertNoSecrets(entry);
    }

    [Fact]
    public async Task Transport_exception_throws_generic_unavailable_without_leaking_secrets()
    {
        var logger = new CapturingLogger<PayOsHttpClient>();
        using var http = new HttpClient(new StubHandler(_ => throw new HttpRequestException("Connection reset")))
        {
            BaseAddress = new Uri("https://api-merchant.payos.vn/")
        };
        var client = new PayOsHttpClient(http, logger);

        var exception = await Assert.ThrowsAsync<ServiceUnavailableException>(() =>
            client.CreatePaymentLinkAsync(Credentials, SampleInput));

        AssertNoSecrets(exception.ToString());
        Assert.NotEmpty(logger.Messages);
        foreach (var entry in logger.Messages) AssertNoSecrets(entry);
    }

    private static void AssertNoSecrets(string text)
    {
        Assert.DoesNotContain(ClientId, text);
        Assert.DoesNotContain(ApiKey, text);
        Assert.DoesNotContain(ChecksumKey, text);
    }

    private sealed class StubHandler(Func<HttpRequestMessage, HttpResponseMessage> responder) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => Task.FromResult(responder(request));
    }

    private sealed class CapturingLogger<T> : ILogger<T>
    {
        public List<string> Messages { get; } = [];
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
            Func<TState, Exception?, string> formatter)
            => Messages.Add(formatter(state, exception) + (exception?.ToString() ?? ""));
    }
}
