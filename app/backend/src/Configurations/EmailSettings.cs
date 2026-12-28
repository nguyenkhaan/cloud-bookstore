using System.ComponentModel.DataAnnotations;

namespace backend.src.Configurations;

public sealed class EmailSettings : IValidatableObject
{
    public const string SmtpProvider = "Smtp";
    public const string ResendProvider = "Resend";

    [Required]
    public string Provider { get; init; } = SmtpProvider;

    [Required, EmailAddress]
    public string FromAddress { get; init; } = string.Empty;

    [Required]
    public string FromName { get; init; } = string.Empty;

    public string SmtpHost { get; init; } = string.Empty;

    public int SmtpPort { get; init; }

    public bool UseStartTls { get; init; }

    public string? SmtpUsername { get; init; }

    public string? SmtpPassword { get; init; }

    public string? ResendApiKey { get; init; }

    public string ResendBaseUrl { get; init; } = "https://api.resend.com/";

    [Required]
    public string FrontendBaseUrl { get; init; } = string.Empty;

    [Required]
    public string VerifyEmailPath { get; init; } = "/verify-register";

    [Required]
    public string ResetPasswordPath { get; init; } = "/reset-password";

    public bool IsResend => string.Equals(Provider.Trim(), ResendProvider, StringComparison.OrdinalIgnoreCase);

    public bool IsSmtp => string.Equals(Provider.Trim(), SmtpProvider, StringComparison.OrdinalIgnoreCase);

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (IsResend)
        {
            if (string.IsNullOrWhiteSpace(ResendApiKey))
            {
                yield return new ValidationResult(
                    "Email:ResendApiKey is required when Email:Provider is Resend.",
                    [nameof(ResendApiKey)]);
            }

            if (!Uri.TryCreate(ResendBaseUrl, UriKind.Absolute, out var uri) ||
                uri.Scheme is not ("https" or "http") ||
                uri.UserInfo.Length > 0 ||
                uri.Query.Length > 0 ||
                uri.Fragment.Length > 0)
            {
                yield return new ValidationResult(
                    "Email:ResendBaseUrl must be an absolute HTTP(S) URL without userinfo, query, or fragment.",
                    [nameof(ResendBaseUrl)]);
            }

            yield break;
        }

        if (!IsSmtp)
        {
            yield return new ValidationResult(
                "Email:Provider must be either 'Smtp' or 'Resend'.",
                [nameof(Provider)]);
            yield break;
        }

        if (string.IsNullOrWhiteSpace(SmtpHost))
        {
            yield return new ValidationResult(
                "Email:SmtpHost is required when Email:Provider is Smtp.",
                [nameof(SmtpHost)]);
        }

        if (SmtpPort is < 1 or > 65535)
        {
            yield return new ValidationResult(
                "Email:SmtpPort must be between 1 and 65535 when Email:Provider is Smtp.",
                [nameof(SmtpPort)]);
        }
    }
}
