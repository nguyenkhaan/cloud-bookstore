using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Encodings.Web;
using System.Text.Json.Serialization;
using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.Extensions.Options;
using MimeKit;
using backend.src.Configurations;

namespace backend.src.Infrastructure;

public class EmailService(
    IOptions<EmailSettings> emailSettings,
    ILogger<EmailService> logger,
    IHttpClientFactory? httpClientFactory = null)
{
    public const string ResendHttpClientName = "Resend";
    private const int MaxResendTransientRetries = 2;

    private readonly EmailSettings settings = emailSettings.Value;
    private static readonly string TemplateDirectory = Path.Combine(
        AppContext.BaseDirectory,
        "src",
        "Templates");

    public virtual Task SendAccountVerificationEmailAsync(
        string recipientEmail,
        string recipientName,
        string token,
        CancellationToken cancellationToken = default)
    {
        var link = CreateActionLink(settings.VerifyEmailPath, token);
        return SendTemplateAsync(
            recipientEmail,
            "Xác thực tài khoản Cloud Bookstore",
            "AccountVerification.html",
            new Dictionary<string, string>
            {
                ["recipientName"] = recipientName,
                ["actionUrl"] = link
            },
            $"Chào {recipientName},\n\nXác thực email: {link}",
            cancellationToken);
    }

    public virtual Task SendPasswordResetEmailAsync(
        string recipientEmail,
        string recipientName,
        string token,
        CancellationToken cancellationToken = default)
    {
        var link = CreateActionLink(settings.ResetPasswordPath, token);
        return SendTemplateAsync(
            recipientEmail,
            "Đặt lại mật khẩu Cloud Bookstore",
            "PasswordReset.html",
            new Dictionary<string, string>
            {
                ["recipientName"] = recipientName,
                ["actionUrl"] = link
            },
            $"Chào {recipientName},\n\nĐặt lại mật khẩu: {link}",
            cancellationToken);
    }

    public virtual Task SendAccountSetupEmailAsync(
        string recipientEmail,
        string recipientName,
        string token,
        CancellationToken cancellationToken = default)
    {
        var link = CreateActionLink(settings.ResetPasswordPath, token);
        return SendTemplateAsync(
            recipientEmail,
            "Thiết lập tài khoản Cloud Bookstore",
            "AccountSetup.html",
            new Dictionary<string, string>
            {
                ["recipientName"] = recipientName,
                ["actionUrl"] = link
            },
            $"Chào {recipientName},\n\nThiết lập mật khẩu tài khoản: {link}",
            cancellationToken);
    }

    public virtual async Task<bool> SendTestEmailAsync(
        string recipientEmail,
        CancellationToken cancellationToken = default)
    {
        try
        {
            await SendTemplateAsync(
                recipientEmail,
                settings.IsResend ? "Cloud Bookstore Resend test" : "Cloud Bookstore Mailpit test",
                "TestEmail.html",
                new Dictionary<string, string> { ["recipientEmail"] = recipientEmail },
                $"Cloud Bookstore đã gửi email thử nghiệm thành công tới {recipientEmail}.",
                cancellationToken);
            return true;
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception, "Test email delivery failed via {Provider}.", settings.Provider);
            return false;
        }
    }

    private async Task SendTemplateAsync(
        string recipientEmail,
        string subject,
        string templateFileName,
        IReadOnlyDictionary<string, string> values,
        string textBody,
        CancellationToken cancellationToken)
    {
        var htmlBody = await File.ReadAllTextAsync(
            Path.Combine(TemplateDirectory, templateFileName),
            cancellationToken);
        foreach (var (name, value) in values)
        {
            htmlBody = htmlBody.Replace(
                $"{{{{{name}}}}}",
                HtmlEncoder.Default.Encode(value),
                StringComparison.Ordinal);
        }

        await SendAsync(recipientEmail, subject, htmlBody, textBody, cancellationToken);
    }

    protected virtual Task SendAsync(
        string recipientEmail,
        string subject,
        string htmlBody,
        string textBody,
        CancellationToken cancellationToken)
    {
        if (settings.IsResend)
        {
            return SendViaResendAsync(recipientEmail, subject, htmlBody, textBody, cancellationToken);
        }

        return SendViaSmtpAsync(recipientEmail, subject, htmlBody, textBody, cancellationToken);
    }

    private async Task SendViaSmtpAsync(
        string recipientEmail,
        string subject,
        string htmlBody,
        string textBody,
        CancellationToken cancellationToken)
    {
        var message = new MimeMessage();
        message.From.Add(new MailboxAddress(settings.FromName, settings.FromAddress));
        message.To.Add(MailboxAddress.Parse(recipientEmail));
        message.Subject = subject;
        message.Body = new BodyBuilder
        {
            HtmlBody = htmlBody,
            TextBody = textBody
        }.ToMessageBody();

        using var smtpClient = new SmtpClient();
        var socketOptions = settings.UseStartTls
            ? SecureSocketOptions.StartTls
            : SecureSocketOptions.None;

        await smtpClient.ConnectAsync(settings.SmtpHost, settings.SmtpPort, socketOptions, cancellationToken);
        if (!string.IsNullOrWhiteSpace(settings.SmtpUsername))
        {
            await smtpClient.AuthenticateAsync(
                settings.SmtpUsername,
                settings.SmtpPassword ?? string.Empty,
                cancellationToken);
        }

        await smtpClient.SendAsync(message, cancellationToken);
        await smtpClient.DisconnectAsync(true, cancellationToken);
        logger.LogInformation("Email sent successfully via SMTP.");
    }

    private async Task SendViaResendAsync(
        string recipientEmail,
        string subject,
        string htmlBody,
        string textBody,
        CancellationToken cancellationToken)
    {
        var apiKey = settings.ResendApiKey?.Trim();
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            throw new InvalidOperationException("Resend API key is not configured.");
        }

        var client = httpClientFactory?.CreateClient(ResendHttpClientName)
            ?? throw new InvalidOperationException("Resend HTTP client factory is not configured.");

        var endpoint = ResolveResendEndpoint(client, settings.ResendBaseUrl);
        var payload = new ResendEmailRequest(
            FormatFrom(settings.FromName, settings.FromAddress),
            [recipientEmail.Trim()],
            subject,
            htmlBody,
            textBody);

        for (var attempt = 0; ; attempt++)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, endpoint);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
            if (!client.DefaultRequestHeaders.UserAgent.Any())
            {
                request.Headers.UserAgent.ParseAdd("CloudBookstore-Api/1.0");
            }
            request.Content = JsonContent.Create(payload);

            using var response = await client.SendAsync(request, cancellationToken);
            if (response.IsSuccessStatusCode)
            {
                logger.LogInformation("Email sent successfully via Resend.");
                return;
            }

            if (attempt < MaxResendTransientRetries && IsRetryableStatusCode(response.StatusCode))
            {
                await Task.Delay(TimeSpan.FromMilliseconds(350 * (attempt + 1)), cancellationToken);
                continue;
            }

            var detail = await ReadErrorDetailAsync(response, cancellationToken);
            var errorMessage = string.IsNullOrEmpty(detail)
                ? $"Resend API returned HTTP {(int)response.StatusCode} ({response.StatusCode})."
                : $"Resend API returned HTTP {(int)response.StatusCode} ({response.StatusCode}): {detail}";
            throw new HttpRequestException(errorMessage, null, response.StatusCode);
        }
    }

    private static Uri ResolveResendEndpoint(HttpClient client, string baseUrl)
    {
        if (client.BaseAddress is not null)
        {
            return new Uri("emails", UriKind.Relative);
        }

        var normalizedBaseUrl = string.IsNullOrWhiteSpace(baseUrl)
            ? "https://api.resend.com/"
            : baseUrl.Trim().TrimEnd('/') + "/";
        return new Uri(new Uri(normalizedBaseUrl, UriKind.Absolute), "emails");
    }

    private static string FormatFrom(string fromName, string fromAddress)
    {
        var address = fromAddress.Trim();
        var sanitizedName = fromName
            .Replace("\r", string.Empty, StringComparison.Ordinal)
            .Replace("\n", string.Empty, StringComparison.Ordinal)
            .Trim();
        if (sanitizedName.Length == 0)
        {
            return address;
        }

        return sanitizedName.IndexOfAny(['"', '<', '>', ',']) >= 0
            ? new MailboxAddress(sanitizedName, address).ToString()
            : $"{sanitizedName} <{address}>";
    }

    private static bool IsRetryableStatusCode(HttpStatusCode statusCode) => statusCode is
        HttpStatusCode.TooManyRequests or
        HttpStatusCode.BadGateway or
        HttpStatusCode.ServiceUnavailable or
        HttpStatusCode.GatewayTimeout;

    private static async Task<string> ReadErrorDetailAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            var body = await response.Content.ReadAsStringAsync(cancellationToken);
            if (string.IsNullOrWhiteSpace(body))
            {
                return string.Empty;
            }

            var normalized = string.Join(' ', body.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
            return normalized.Length > 400 ? normalized[..400] : normalized;
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch
        {
            return string.Empty;
        }
    }

    private string CreateActionLink(string actionPath, string token)
    {
        var baseUri = new Uri(settings.FrontendBaseUrl, UriKind.Absolute);
        var builder = new UriBuilder(baseUri)
        {
            Path = $"{baseUri.AbsolutePath.TrimEnd('/')}/{actionPath.TrimStart('/')}",
            Query = $"token={Uri.EscapeDataString(token)}"
        };
        return builder.Uri.AbsoluteUri;
    }

    private sealed record ResendEmailRequest(
        [property: JsonPropertyName("from")] string From,
        [property: JsonPropertyName("to")] string[] To,
        [property: JsonPropertyName("subject")] string Subject,
        [property: JsonPropertyName("html")] string Html,
        [property: JsonPropertyName("text")] string Text);
}
