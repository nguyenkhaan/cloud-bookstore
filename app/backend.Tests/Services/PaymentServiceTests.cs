using System.Security.Claims;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.PaymentDto;
using backend.src.Dto.SaleDto;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Infrastructure.PayOs;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Options;
using Xunit;

namespace backend.Tests.Services;

internal sealed class PaymentFixture : IAsyncDisposable
{
    internal sealed class FixtureHttpContextAccessor : IHttpContextAccessor
    {
        public HttpContext? HttpContext { get; set; } = new DefaultHttpContext();
    }

    internal AppDbContext Db { get; }
    internal SaleServiceTests.MutableTimeProvider Clock { get; }
    internal SaleServiceTests.FixtureIds Ids { get; }
    internal SaleService Sales { get; }
    internal SystemSettingsService Settings { get; }
    internal PaymentService Payments { get; }
    internal FixturePayOsClient Gateway { get; } = new();
    internal FixtureHttpContextAccessor Http { get; } = new();
    internal Guid InvoiceId { get; private set; }
    internal const string ApiKey = "payment-test-api-key";
    internal const string Secret = "payment-test-signing-secret";
    internal static readonly PayOsOptions DefaultPayOsOptions = new()
    {
        ClientId = "client-id",
        ApiKey = ApiKey,
        ChecksumKey = Secret,
        WebhookUrl = "https://example.com/webhook"
    };

    private PaymentFixture(AppDbContext db, PayOsOptions? payOsOptions = null, IConfiguration? configuration = null)
    {
        Db = db;
        (_, Clock, Ids) = SaleServiceTests.CreateFixture(Db);
        Http.HttpContext!.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, Ids.EmployeeId.ToString())], "test"));
        Settings = new(Db, Clock, new EphemeralDataProtectionProvider(), new RolePermissionService(Db), Options.Create(payOsOptions ?? DefaultPayOsOptions));
        Sales = new(Db, new MembershipService(Db), new AuditLogService(Db), Clock, Settings, Gateway);
        Payments = new(Db, Settings, Clock, Http, Sales, new(Db, Http), Gateway, configuration ?? new ConfigurationBuilder().Build());
    }

    internal static async Task<PaymentFixture> CreateAsync(AppDbContext? db = null, PayOsOptions? payOsOptions = null, short expireMinutes = 15, IConfiguration? configuration = null)
    {
        var fixture = new PaymentFixture(db ?? SaleServiceTests.CreateDbContext(), payOsOptions, configuration);
        await fixture.Settings.UpdateIntegrationsAsync(new(PayOs: new(expireMinutes), ChangeReason: "Payment verification fixture"), null);
        var actor = new AuditLogContext(fixture.Ids.EmployeeId, null);
        var invoice = await fixture.Sales.CreateSaleAsync(new CreateSaleRequest { CustomerId = fixture.Ids.RegularCustomerId }, actor);
        fixture.InvoiceId = invoice.Id;
        await fixture.Sales.AddSaleLineAsync(invoice.Id, new AddSaleLineRequest { CopyBarcode = "BC00000001" }, actor);
        return fixture;
    }

    internal CreatePaymentRequest Request(PaymentMethod method = PaymentMethod.BANK_TRANSFER) => new("payment-test-key", PaymentDirection.IN, PaymentType.SALE, method, null, 100_000, SaleInvoiceId: InvoiceId);
    internal async Task<PaymentDetailResponse> PendingAsync(bool createLink = true)
    {
        var result = await Payments.CreatePaymentAsync(Request(), default);
        if (createLink) await Payments.CreatePayOsLinkAsync(result.Payment.Id, new(), default);
        return await Payments.GetPaymentByIdAsync(result.Payment.Id, default);
    }

    internal async Task AssertSettledAsync(Guid paymentId)
    {
        Db.ChangeTracker.Clear();
        var payment = await Db.Payments.SingleAsync(item => item.Id == paymentId);
        var invoice = await Db.SaleInvoices.SingleAsync(item => item.Id == InvoiceId);
        var customer = await Db.Customers.SingleAsync(item => item.Id == Ids.RegularCustomerId);
        Assert.Equal(PaymentStatus.SUCCEEDED, payment.Status);
        Assert.NotNull(payment.PaidAt);
        Assert.Equal(SaleInvoiceStatus.PAID, invoice.Status);
        Assert.False(string.IsNullOrWhiteSpace(invoice.InvoiceNo));
        Assert.Equal(BookCopyStatus.SOLD, (await Db.BookCopies.FindAsync(Ids.CopyBothId))!.Status);
        Assert.Equal(950_000 + payment.Amount, customer.EligibleSpend);
        Assert.Equal(Ids.SilverTierId, customer.TierId);
        Assert.Single(await Db.Payments.ToListAsync());
    }

    public ValueTask DisposeAsync() => Db.DisposeAsync();
}

internal sealed class FixturePayOsClient : IPayOsClient
{
    internal List<PayOsCreatePaymentLinkInput> CreateRequests { get; } = [];
    internal List<string> CancelRequests { get; } = [];
    internal HashSet<string> ActiveLinks { get; } = [];
    internal bool FailCancellation { get; set; }
    internal bool FailCreation { get; set; }
    internal bool ReturnInvalidLink { get; set; }
    internal Action? AfterLinkCreated { get; set; }

    public Task<PayOsCreatePaymentLinkOutput> CreatePaymentLinkAsync(PayOsCredentials credentials,
        PayOsCreatePaymentLinkInput request, CancellationToken ct = default)
    {
        CreateRequests.Add(request);
        if (FailCreation) throw new ServiceUnavailableException("Fixture gateway unavailable.", new InvalidOperationException());
        var linkId = $"link-{request.OrderCode}";
        ActiveLinks.Add(linkId);
        AfterLinkCreated?.Invoke();
        return Task.FromResult(new PayOsCreatePaymentLinkOutput(request.OrderCode, linkId,
            ReturnInvalidLink ? "mailto:checkout@example.test" : $"https://checkout.example/{request.OrderCode}", "PENDING"));
    }

    public Task<bool> CancelPaymentLinkAsync(PayOsCredentials credentials, string paymentLinkIdOrOrderCode,
        string? cancellationReason = null, CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();
        CancelRequests.Add(paymentLinkIdOrOrderCode);
        return Task.FromResult(!FailCancellation && ActiveLinks.Remove(paymentLinkIdOrOrderCode));
    }

    public Task<PayOsPaymentLinkInfo?> GetPaymentLinkAsync(PayOsCredentials credentials, string paymentLinkIdOrOrderCode,
        CancellationToken ct = default) => Task.FromResult<PayOsPaymentLinkInfo?>(null);
}

public sealed class PaymentServiceTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Failed_rotation_after_successful_remote_cancel_clears_checkout_and_allows_normal_retry(bool invalidLink)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        await AssertFailedRotationAsync(fixture, invalidLink);
    }

    [PaymentsPostgresFact]
    public Task Failed_rotation_persists_expired_retry_state_in_postgres() =>
        PaymentsPostgres.WithDatabaseAsync(async db => await AssertFailedRotationAsync(await PaymentFixture.CreateAsync(db), false));

    [PaymentsPostgresFact]
    public Task Cancelled_finalization_retires_both_remote_links_and_allows_normal_retry() =>
        PaymentsPostgres.WithDatabaseAsync(async db =>
        {
            var fixture = await PaymentFixture.CreateAsync(db);
            var original = await fixture.PendingAsync();
            using var request = new CancellationTokenSource();
            fixture.Gateway.AfterLinkCreated = request.Cancel;

            await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
                fixture.Payments.CreatePayOsLinkAsync(original.Id, new(true), request.Token));

            fixture.Gateway.AfterLinkCreated = null;
            Assert.Equal(2, fixture.Gateway.CreateRequests.Count);
            var untrackedLinkId = $"link-{fixture.Gateway.CreateRequests[1].OrderCode}";
            Assert.Equal(new[] { original.PayOsPaymentLinkId, untrackedLinkId }, fixture.Gateway.CancelRequests);
            Assert.Empty(fixture.Gateway.ActiveLinks);
            var expired = await db.Payments.AsNoTracking().SingleAsync(payment => payment.Id == original.Id);
            Assert.Equal(PaymentStatus.EXPIRED, expired.Status);
            Assert.Null(expired.PayOsOrderCode);
            Assert.Null(expired.PayOsPaymentLinkId);
            Assert.Null(expired.CheckoutUrl);
            Assert.Null(expired.PayOsExpiresAt);

            var fresh = await fixture.Payments.CreatePayOsLinkAsync(original.Id, new());
            Assert.Equal(PaymentStatus.PENDING, fresh.Status);
            Assert.NotEqual(original.CheckoutUrl, fresh.CheckoutUrl);
            Assert.NotEqual(untrackedLinkId, fresh.PayOsPaymentLinkId);
            Assert.Equal(fresh.PayOsPaymentLinkId, Assert.Single(fixture.Gateway.ActiveLinks));
        });

    private static async Task AssertFailedRotationAsync(PaymentFixture fixture, bool invalidLink)
    {
        var original = await fixture.PendingAsync();
        var originalLinkId = Assert.IsType<string>(original.PayOsPaymentLinkId);
        Assert.Contains(originalLinkId, fixture.Gateway.ActiveLinks);
        var request = Assert.Single(fixture.Gateway.CreateRequests);
        Assert.Matches("^[A-Z0-9]{9}$", request.Description);
        Assert.Equal(original.PayOsOrderCode, request.OrderCode);
        fixture.Gateway.FailCreation = !invalidLink;
        fixture.Gateway.ReturnInvalidLink = invalidLink;
        await Assert.ThrowsAsync<ServiceUnavailableException>(() => fixture.Payments.CreatePayOsLinkAsync(original.Id, new(true)));
        Assert.Equal(originalLinkId, Assert.Single(fixture.Gateway.CancelRequests));
        Assert.DoesNotContain(originalLinkId, fixture.Gateway.ActiveLinks);
        fixture.Db.ChangeTracker.Clear();
        var expired = await fixture.Payments.GetPaymentByIdAsync(original.Id, default);
        Assert.Equal(PaymentStatus.EXPIRED, expired.Status);
        Assert.Null(expired.PayOsOrderCode);
        Assert.Null(expired.PayOsPaymentLinkId);
        Assert.Null(expired.CheckoutUrl);
        Assert.Null(expired.PayOsExpiresAt);

        fixture.Gateway.FailCreation = false;
        fixture.Gateway.ReturnInvalidLink = false;
        var replacement = await fixture.Payments.CreatePayOsLinkAsync(original.Id, new());
        Assert.Equal(PaymentStatus.PENDING, replacement.Status);
        Assert.NotEqual(original.CheckoutUrl, replacement.CheckoutUrl);
        Assert.Contains(replacement.PayOsPaymentLinkId, fixture.Gateway.ActiveLinks);
        Assert.Single(fixture.Gateway.CancelRequests);
        Assert.Equal(3, fixture.Gateway.CreateRequests.Count);
    }

    [Theory]
    [InlineData("add", false)]
    [InlineData("remove", true)]
    [InlineData("customer", false)]
    [InlineData("quote", true)]
    public async Task Draft_mutations_cancel_pending_and_expired_attempts_even_when_gateway_does_not_cancel(string edit, bool expired)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var payment = await fixture.PendingAsync();
        var linkId = Assert.IsType<string>(payment.PayOsPaymentLinkId);
        if (expired)
        {
            fixture.Clock.Advance(TimeSpan.FromMinutes(16));
            Assert.Equal(PaymentStatus.EXPIRED, (await fixture.Payments.GetPaymentByIdAsync(payment.Id, default)).Status);
        }
        fixture.Gateway.FailCancellation = true;
        var actor = new AuditLogContext(fixture.Ids.EmployeeId, null);
        switch (edit)
        {
            case "add": await fixture.Sales.AddSaleLineAsync(fixture.InvoiceId, new() { CopyBarcode = "BC00000002" }, actor); break;
            case "remove": await fixture.Sales.RemoveSaleLineAsync(fixture.InvoiceId, Assert.Single(payment.SourceSummary!.Lines).Id, actor); break;
            case "customer": await fixture.Sales.UpdateSaleCustomerAsync(fixture.InvoiceId, new(null), actor); break;
            case "quote":
                await fixture.Sales.QuoteSaleAsync(fixture.InvoiceId, new() { ApplyToDraft = false }, actor);
                Assert.Empty(fixture.Gateway.CancelRequests);
                await fixture.Sales.QuoteSaleAsync(fixture.InvoiceId, new() { ApplyToDraft = true }, actor);
                break;
        }
        fixture.Db.ChangeTracker.Clear();
        Assert.Equal(PaymentStatus.CANCELLED, (await fixture.Payments.GetPaymentByIdAsync(payment.Id, default)).Status);
        Assert.Equal(linkId, Assert.Single(fixture.Gateway.CancelRequests));
        Assert.Contains(linkId, fixture.Gateway.ActiveLinks);
    }

    [PaymentsPostgresFact]
    public Task Same_total_item_replacement_retires_the_old_link_and_blocks_webhook_settlement() =>
        PaymentsPostgres.WithDatabaseAsync(async db =>
        {
            var fixture = await PaymentFixture.CreateAsync(db);
            var payment = await fixture.PendingAsync();
            var originalLine = Assert.Single(payment.SourceSummary!.Lines);
            var replacementCopy = await db.BookCopies.SingleAsync(copy => copy.CopyBarcode == "BC00000002");
            replacementCopy.SellingPrice = originalLine.ListPrice;
            await db.SaveChangesAsync();
            var actor = new AuditLogContext(fixture.Ids.EmployeeId, null);
            await fixture.Sales.AddSaleLineAsync(fixture.InvoiceId, new() { CopyBarcode = replacementCopy.CopyBarcode }, actor);
            var replacement = await fixture.Sales.RemoveSaleLineAsync(fixture.InvoiceId, originalLine.Id, actor);
            Assert.Equal(payment.Amount, replacement.TotalPayable);
            Assert.NotEqual(originalLine.CopyBarcode, Assert.Single(replacement.Lines).CopyBarcode);
            Assert.Equal(payment.PayOsPaymentLinkId, Assert.Single(fixture.Gateway.CancelRequests));
            db.ChangeTracker.Clear();
            Assert.Equal(PaymentStatus.CANCELLED, (await fixture.Payments.GetPaymentByIdAsync(payment.Id, default)).Status);
            await Assert.ThrowsAsync<ConflictException>(() => fixture.Payments.CreatePayOsLinkAsync(payment.Id, new()));
            var webhook = await fixture.Payments.ProcessPayOsWebhookAsync(new("replaced-item-credit", true, "00",
                payment.PayOsOrderCode!.Value, payment.Amount, null, null, "REPLACED-REF", payment.PayOsPaymentLinkId, null));
            Assert.Equal("RECONCILIATION_REQUIRED", webhook.Outcome);
            Assert.Equal("INVALID_PAYMENT_STATE", webhook.MismatchReason);
            Assert.Equal(SaleInvoiceStatus.DRAFT, (await db.SaleInvoices.FindAsync(fixture.InvoiceId))!.Status);
        });

    [Fact]
    public async Task Bank_transfer_starts_pending_and_get_returns_authoritative_source()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var payment = await fixture.PendingAsync(false);
        Assert.Equal(PaymentStatus.PENDING, payment.Status);
        Assert.Null(payment.PaidAt);
        Assert.Null(payment.BankReference);
        Assert.Null(payment.PayOsOrderCode);
        Assert.NotNull(payment.SourceSummary);
        Assert.Equal(fixture.InvoiceId, payment.SourceSummary.SourceId);
        Assert.Equal("DRAFT", payment.SourceSummary.SourceStatus);
        Assert.Equal(payment.Amount, payment.SourceSummary.TotalPayable);
        Assert.Equal("BC00000001", Assert.Single(payment.SourceSummary.Lines).CopyBarcode);
        Assert.Equal(SaleInvoiceStatus.DRAFT, (await fixture.Db.SaleInvoices.FindAsync(fixture.InvoiceId))!.Status);
    }

    [Fact]
    public async Task Replay_returns_original_payment_without_duplicate()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var first = await fixture.Payments.CreatePaymentAsync(fixture.Request(), default);
        var replay = await fixture.Payments.CreatePaymentAsync(fixture.Request(), default);
        Assert.True(first.Created);
        Assert.False(replay.Created);
        Assert.Equal(first.Payment.Id, replay.Payment.Id);
        Assert.Single(await fixture.Db.Payments.ToListAsync());
    }

    [Theory]
    [InlineData("source")]
    [InlineData("amount")]
    [InlineData("method")]
    public async Task Idempotency_key_cannot_be_reused_with_changed_request(string change)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var original = await fixture.PendingAsync(false);
        var request = change switch
        {
            "source" => fixture.Request() with { SaleInvoiceId = Guid.NewGuid() },
            "amount" => fixture.Request() with { Amount = original.Amount + 1 },
            _ => fixture.Request(PaymentMethod.CASH)
        };
        await Assert.ThrowsAsync<ConflictException>(() => fixture.Payments.CreatePaymentAsync(request, default));
        Assert.Single(await fixture.Db.Payments.ToListAsync());
    }

    [Theory]
    [InlineData("none")]
    [InlineData("multiple")]
    [InlineData("mismatch")]
    public async Task Source_must_be_exactly_one_fk_matching_payment_type(string invalid)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var request = invalid switch
        {
            "none" => fixture.Request() with { SaleInvoiceId = null },
            "multiple" => fixture.Request() with { RentalSlipId = Guid.NewGuid() },
            _ => fixture.Request() with { PaymentType = PaymentType.PAYROLL }
        };
        await Assert.ThrowsAsync<BadRequestException>(() => fixture.Payments.CreatePaymentAsync(request, default));
        Assert.Empty(await fixture.Db.Payments.ToListAsync());
    }

    [Fact]
    public async Task Cash_sale_completes_invoice_inventory_and_membership_once()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var created = await fixture.Payments.CreatePaymentAsync(fixture.Request(PaymentMethod.CASH), default);
        Assert.Null(created.Payment.BankReference);
        await fixture.AssertSettledAsync(created.Payment.Id);
        var retry = await fixture.Payments.CreatePaymentAsync(fixture.Request(PaymentMethod.CASH), default);
        Assert.False(retry.Created);
        await fixture.AssertSettledAsync(created.Payment.Id);
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(false, true)]
    [InlineData(true, false)]
    [InlineData(true, true)]
    public async Task Same_sale_cash_fallback_retires_bank_attempt_once_and_late_credit_is_reconciled(bool legacyEndpoint, bool expired)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var bank = await fixture.PendingAsync();
        if (expired)
        {
            fixture.Clock.Advance(TimeSpan.FromMinutes(16));
            Assert.Equal(PaymentStatus.EXPIRED, (await fixture.Payments.GetPaymentByIdAsync(bank.Id, default)).Status);
        }
        var actor = new AuditLogContext(fixture.Ids.EmployeeId, null);
        const string key = "same-sale-cash-fallback";
        if (legacyEndpoint)
        {
            var cash = new CompleteSaleRequest { IdempotencyKey = key, Method = PaymentMethod.CASH, CashReceived = bank.Amount };
            var first = await fixture.Sales.CompleteSaleAsync(fixture.InvoiceId, cash, actor);
            var retry = await fixture.Sales.CompleteSaleAsync(fixture.InvoiceId, cash, actor);
            Assert.Equal(first.InvoiceNo, retry.InvoiceNo);
        }
        else
        {
            var cash = fixture.Request(PaymentMethod.CASH) with { IdempotencyKey = key, CashReceived = bank.Amount };
            var first = await fixture.Payments.CreatePaymentAsync(cash, default);
            var retry = await fixture.Payments.CreatePaymentAsync(cash, default);
            Assert.True(first.Created);
            Assert.False(retry.Created);
            Assert.Equal(first.Payment.Id, retry.Payment.Id);
        }
        fixture.Db.ChangeTracker.Clear();
        Assert.Equal(PaymentStatus.CANCELLED, (await fixture.Payments.GetPaymentByIdAsync(bank.Id, default)).Status);
        var lateCredit = await fixture.Payments.ProcessPayOsWebhookAsync(new("fallback-credit", true, "00", bank.PayOsOrderCode!.Value, bank.Amount, null, null, "LATE-REF", bank.PayOsPaymentLinkId, null));
        Assert.Equal("RECONCILIATION_REQUIRED", lateCredit.Outcome);
        Assert.Equal("INVALID_PAYMENT_STATE", lateCredit.MismatchReason);
        Assert.Equal(PaymentReconciliationStatus.PENDING, (await fixture.Db.PaymentWebhookEvents.SingleAsync()).ReconciliationStatus);
        var payments = await fixture.Db.Payments.ToListAsync();
        Assert.Equal(2, payments.Count);
        Assert.Equal(PaymentMethod.CASH, Assert.Single(payments, payment => payment.Status == PaymentStatus.SUCCEEDED).Method);
        Assert.Equal(SaleInvoiceStatus.PAID, (await fixture.Db.SaleInvoices.FindAsync(fixture.InvoiceId))!.Status);
        Assert.Equal(BookCopyStatus.SOLD, (await fixture.Db.BookCopies.FindAsync(fixture.Ids.CopyBothId))!.Status);
        Assert.Equal(950_000 + bank.Amount, (await fixture.Db.Customers.FindAsync(fixture.Ids.RegularCustomerId))!.EligibleSpend);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Cash_sale_rejects_closed_session_or_insufficient_cash_without_settlement(bool closeSession)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        if (closeSession)
        {
            (await fixture.Db.CashSessions.FindAsync(fixture.Ids.CashSessionId))!.Status = CashSessionStatus.CLOSED;
            await fixture.Db.SaveChangesAsync();
            await Assert.ThrowsAsync<ConflictException>(() => fixture.Payments.CreatePaymentAsync(fixture.Request(PaymentMethod.CASH), default));
        }
        else await Assert.ThrowsAsync<BadRequestException>(() => fixture.Payments.CreatePaymentAsync(fixture.Request(PaymentMethod.CASH) with { CashReceived = 1 }, default));
        Assert.Empty(await fixture.Db.Payments.ToListAsync());
        Assert.Equal(SaleInvoiceStatus.DRAFT, (await fixture.Db.SaleInvoices.FindAsync(fixture.InvoiceId))!.Status);
        Assert.Equal(BookCopyStatus.AVAILABLE, (await fixture.Db.BookCopies.FindAsync(fixture.Ids.CopyBothId))!.Status);
        Assert.Equal(950_000, (await fixture.Db.Customers.FindAsync(fixture.Ids.RegularCustomerId))!.EligibleSpend);
    }

    [Theory]
    [InlineData(499_999, true)]
    [InlineData(500_000, true)]
    [InlineData(500_001, false)]
    public async Task Cash_payout_enforces_theoretical_balance(long amount, bool allowed)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var work = new EmployeeWorkRecordModel { EmployeeId = fixture.Ids.EmployeeId };
        fixture.Db.EmployeeWorkRecords.Add(work);
        await fixture.Db.SaveChangesAsync();
        var request = new CreatePaymentRequest("cash-out", PaymentDirection.OUT, PaymentType.PAYROLL, PaymentMethod.CASH, amount, null, WorkRecordId: work.Id);
        if (allowed)
        {
            var result = await fixture.Payments.CreatePaymentAsync(request, default);
            Assert.Equal(PaymentStatus.SUCCEEDED, result.Payment.Status);
            Assert.Equal(fixture.Ids.CashSessionId, result.Payment.CashSessionId);
            var read = await fixture.Payments.GetPaymentByIdAsync(result.Payment.Id, default);
            Assert.Equal(PaymentType.PAYROLL, read.SourceSummary?.SourceType);
            Assert.Equal(work.Id, read.SourceSummary?.SourceId);
            Assert.Equal(work.PaymentStatus.ToString(), read.SourceSummary?.SourceStatus);
            Assert.Equal(amount, read.SourceSummary?.TotalPayable);
        }
        else
        {
            await Assert.ThrowsAsync<ConflictException>(() => fixture.Payments.CreatePaymentAsync(request, default));
            Assert.Empty(await fixture.Db.Payments.ToListAsync());
        }
    }

    [Fact]
    public async Task Cash_payout_balance_includes_succeeded_cash_receipts_and_prior_payouts()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var receipt = await fixture.Payments.CreatePaymentAsync(fixture.Request(PaymentMethod.CASH), default);
        var work = new EmployeeWorkRecordModel { EmployeeId = fixture.Ids.EmployeeId };
        fixture.Db.EmployeeWorkRecords.Add(work);
        await fixture.Db.SaveChangesAsync();
        var payout = new CreatePaymentRequest("first-payout", PaymentDirection.OUT, PaymentType.PAYROLL, PaymentMethod.CASH, receipt.Payment.Amount, null, WorkRecordId: work.Id);
        await fixture.Payments.CreatePaymentAsync(payout, default);
        await fixture.Payments.CreatePaymentAsync(payout with { IdempotencyKey = "remaining-balance", Amount = 500_000 }, default);
        await Assert.ThrowsAsync<ConflictException>(() => fixture.Payments.CreatePaymentAsync(payout with { IdempotencyKey = "overdrawn", Amount = 1 }, default));
        Assert.Equal(3, await fixture.Db.Payments.CountAsync());
    }

    [Fact]
    public async Task Cash_payout_balance_includes_approved_cash_session_adjustments_only()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var work = new EmployeeWorkRecordModel { EmployeeId = fixture.Ids.EmployeeId };
        fixture.Db.EmployeeWorkRecords.Add(work);
        fixture.Db.CashSessionAdjustments.AddRange(
            new CashSessionAdjustmentModel
            {
                AdjustmentNo = "CA-000001",
                CashSessionId = fixture.Ids.CashSessionId,
                Direction = CashAdjustmentDirection.IN,
                Amount = 200_000,
                Reason = "Nạp thêm quỹ đầu ca",
                Status = CashAdjustmentStatus.APPROVED,
                RequestedBy = fixture.Ids.EmployeeId,
                ReviewedBy = Guid.NewGuid(),
                ReviewedAt = fixture.Clock.GetUtcNow().UtcDateTime
            },
            new CashSessionAdjustmentModel
            {
                AdjustmentNo = "CA-000002",
                CashSessionId = fixture.Ids.CashSessionId,
                Direction = CashAdjustmentDirection.OUT,
                Amount = 50_000,
                Reason = "Chi rút được duyệt",
                Status = CashAdjustmentStatus.APPROVED,
                RequestedBy = fixture.Ids.EmployeeId,
                ReviewedBy = Guid.NewGuid(),
                ReviewedAt = fixture.Clock.GetUtcNow().UtcDateTime
            },
            new CashSessionAdjustmentModel
            {
                AdjustmentNo = "CA-000003",
                CashSessionId = fixture.Ids.CashSessionId,
                Direction = CashAdjustmentDirection.IN,
                Amount = 1_000_000,
                Reason = "Chờ duyệt không được cộng vào số dư",
                Status = CashAdjustmentStatus.PENDING_APPROVAL,
                RequestedBy = fixture.Ids.EmployeeId
            });
        await fixture.Db.SaveChangesAsync();

        // Opening 500_000 + 200_000 (approved IN) - 50_000 (approved OUT) = 650_000
        var over = new CreatePaymentRequest("payout-over", PaymentDirection.OUT, PaymentType.PAYROLL, PaymentMethod.CASH, 650_001, null, WorkRecordId: work.Id);
        await Assert.ThrowsAsync<ConflictException>(() => fixture.Payments.CreatePaymentAsync(over, default));

        var exact = await fixture.Payments.CreatePaymentAsync(over with { IdempotencyKey = "payout-exact", Amount = 650_000 }, default);
        Assert.Equal(PaymentStatus.SUCCEEDED, exact.Payment.Status);
        Assert.Equal(650_000, exact.Payment.Amount);
    }

    [Fact]
    public async Task Get_lazily_expires_pending_link_without_settling_invoice()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync();
        fixture.Clock.Advance(TimeSpan.FromMinutes(16));
        var expired = await fixture.Payments.GetPaymentByIdAsync(pending.Id, default);
        Assert.Equal(PaymentStatus.EXPIRED, expired.Status);
        Assert.True(expired.IsExpired);
        Assert.Null(expired.PaidAt);
        Assert.Equal("DRAFT", expired.SourceSummary!.SourceStatus);
        Assert.Equal(PaymentStatus.EXPIRED, (await fixture.Db.Payments.FindAsync(pending.Id))!.Status);
    }

    [Fact]
    public async Task Create_payos_link_uses_configured_urls_when_allowed_and_falls_back_when_disallowed()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["AuthCookies:AllowedOrigins:0"] = "https://shop.example",
            ["Email:FrontendBaseUrl"] = "https://shop.example"
        }).Build();
        var allowedOptions = new PayOsOptions
        {
            ClientId = "client-id",
            ApiKey = PaymentFixture.ApiKey,
            ChecksumKey = PaymentFixture.Secret,
            ReturnUrl = "https://shop.example/checkout/return?from=payos",
            CancelUrl = "https://evil.example/phish"
        };
        await using var fixture = await PaymentFixture.CreateAsync(payOsOptions: allowedOptions, configuration: config);
        var payment = await fixture.PendingAsync(createLink: false);

        await fixture.Payments.CreatePayOsLinkAsync(payment.Id, new(), default);

        var created = Assert.Single(fixture.Gateway.CreateRequests);
        Assert.StartsWith("https://shop.example/checkout/return?", created.ReturnUrl);
        Assert.Contains("from=payos", created.ReturnUrl);
        Assert.Contains($"paymentId={payment.Id}", created.ReturnUrl);
        Assert.Contains("payosResult=return", created.ReturnUrl);
        Assert.StartsWith("https://shop.example/pos?", created.CancelUrl);
        Assert.DoesNotContain("evil.example", created.CancelUrl);
        Assert.Contains("payosResult=cancel", created.CancelUrl);
    }
}
