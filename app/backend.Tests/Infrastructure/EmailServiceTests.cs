using System.ComponentModel.DataAnnotations;
using System.Net;
using System.Text;
using System.Text.Json;
using backend.src.Configurations;
using backend.src.Infrastructure;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace backend.Tests.Infrastructure;

public sealed class EmailServiceTests
{
    private const string FakeApiKey = "re_test_secret_key_12345";

    [Fact]
    public void EmailSettings_with_Resend_passes_validation_without_SmtpHost_or_SmtpPort()
    {
        var settings = new EmailSettings
        {
            Provider = "Resend",
            FromAddress = "no-reply@phamhoangthai.site",
            FromName = "Cloud Bookstore",
            ResendApiKey = FakeApiKey,
            FrontendBaseUrl = "https://cloud-bookstore-iota.vercel.app"
        };

        var results = new List<ValidationResult>();
        var isValid = Validator.TryValidateObject(settings, new ValidationContext(settings), results, validateAllProperties: true);

        Assert.True(isValid, string.Join("; ", results.Select(r => r.ErrorMessage)));
    }

    [Theory]
    [InlineData("Resend", "", "smtp.example.com", 587)]
    [InlineData("Smtp", "", "", 587)]
    [InlineData("Smtp", "", "smtp.example.com", 0)]
    [InlineData("UnknownProvider", "re_key", "smtp.example.com", 587)]
    public void EmailSettings_invalid_provider_configuration_fails_validation(
        string provider,
        string resendApiKey,
        string smtpHost,
        int smtpPort)
    {
        var settings = new EmailSettings
        {
            Provider = provider,
            FromAddress = "no-reply@phamhoangthai.site",
            FromName = "Cloud Bookstore",
            ResendApiKey = resendApiKey,
            SmtpHost = smtpHost,
            SmtpPort = smtpPort,
            FrontendBaseUrl = "https://cloud-bookstore-iota.vercel.app"
        };

        var results = new List<ValidationResult>();
        var isValid = Validator.TryValidateObject(settings, new ValidationContext(settings), results, validateAllProperties: true);

        Assert.False(isValid);
        Assert.NotEmpty(results);
    }

    [Fact]
    public async Task SendAccountVerificationEmailAsync_posts_expected_payload_to_Resend_and_retries_transient_429()
    {
        var attempts = 0;
        string? authScheme = null;
        string? authParameter = null;
        Uri? requestUri = null;
        string? capturedBody = null;

        var handler = new StubHandler(async (request, ct) =>
        {
            attempts++;
            requestUri = request.RequestUri;
            authScheme = request.Headers.Authorization?.Scheme;
            authParameter = request.Headers.Authorization?.Parameter;
            capturedBody = await request.Content!.ReadAsStringAsync(ct);

            if (attempts == 1)
            {
                return new HttpResponseMessage(HttpStatusCode.TooManyRequests)
                {
                    Content = new StringContent("{\"message\":\"rate limited\"}", Encoding.UTF8, "application/json")
                };
            }

            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("{\"id\":\"email_123\"}", Encoding.UTF8, "application/json")
            };
        });

        using var httpClient = new HttpClient(handler)
        {
            BaseAddress = new Uri("https://api.resend.com/")
        };
        var service = CreateResendService(httpClient);

        await service.SendAccountVerificationEmailAsync("staff@cloud.io", "Thu Ngan", "tok+1/2");

        Assert.Equal(2, attempts);
        Assert.Equal("https://api.resend.com/emails", requestUri?.ToString());
        Assert.Equal("Bearer", authScheme);
        Assert.Equal(FakeApiKey, authParameter);

        using var json = JsonDocument.Parse(capturedBody!);
        var root = json.RootElement;
        Assert.Equal("Cloud Bookstore <no-reply@phamhoangthai.site>", root.GetProperty("from").GetString());
        Assert.Equal("staff@cloud.io", root.GetProperty("to")[0].GetString());
        Assert.Equal("Xác thực tài khoản Cloud Bookstore", root.GetProperty("subject").GetString());
        Assert.Contains("tok%2B1%2F2", root.GetProperty("html").GetString());
        Assert.Contains("https://cloud-bookstore-iota.vercel.app/verify-register?token=tok%2B1%2F2", root.GetProperty("text").GetString());
    }

    [Fact]
    public async Task SendTestEmailAsync_returns_false_when_Resend_rejects_request()
    {
        var handler = new StubHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.BadRequest)
        {
            Content = new StringContent("{\"message\":\"invalid from domain\"}", Encoding.UTF8, "application/json")
        }));

        using var httpClient = new HttpClient(handler)
        {
            BaseAddress = new Uri("https://api.resend.com/")
        };
        var service = CreateResendService(httpClient);

        var result = await service.SendTestEmailAsync("admin@cloud.io");

        Assert.False(result);
    }

    private static EmailService CreateResendService(HttpClient httpClient)
    {
        var settings = Options.Create(new EmailSettings
        {
            Provider = "Resend",
            FromAddress = "no-reply@phamhoangthai.site",
            FromName = "Cloud Bookstore",
            ResendApiKey = FakeApiKey,
            ResendBaseUrl = "https://api.resend.com/",
            FrontendBaseUrl = "https://cloud-bookstore-iota.vercel.app",
            VerifyEmailPath = "/verify-register",
            ResetPasswordPath = "/reset-password"
        });

        return new EmailService(settings, NullLogger<EmailService>.Instance, new SingleClientFactory(httpClient));
    }

    private sealed class SingleClientFactory(HttpClient client) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => client;
    }

    private sealed class StubHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> responder)
        : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => responder(request, cancellationToken);
    }
}
