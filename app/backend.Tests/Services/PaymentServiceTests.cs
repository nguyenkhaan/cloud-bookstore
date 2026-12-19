using System.Security.Claims;
using System.Text;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.PaymentDto;
using backend.src.Dto.SaleDto;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

internal sealed class PaymentFixture : IAsyncDisposable
{
    internal sealed class FixtureHttpContextAccessor : IHttpContextAccessor
    {
        public HttpContext? HttpContext { get; set; } = new DefaultHttpContext();
    }

    internal AppDbContext Db { get; } = SaleServiceTests.CreateDbContext();
    internal SaleServiceTests.MutableTimeProvider Clock { get; }
    internal SaleServiceTests.FixtureIds Ids { get; }
    internal SaleService Sales { get; }
    internal SystemSettingsService Settings { get; }
    internal PaymentService Payments { get; }
    internal FixtureHttpContextAccessor Http { get; } = new();
    internal Guid InvoiceId { get; private set; }
    internal const string ApiKey = "payment-test-api-key";
    internal const string Secret = "payment-test-signing-secret";
    internal static readonly VietQrIntegrationDto Configuration = new("Vietcombank", "0123456789", "NHA SACH TEST", ApiKey, Secret, 15, "https://example.com/webhook", "ready");

    private PaymentFixture()
    {
        (Sales, Clock, Ids) = SaleServiceTests.CreateFixture(Db);
        Http.HttpContext!.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, Ids.EmployeeId.ToString())], "test"));
        Settings = new(Db, Clock, new EphemeralDataProtectionProvider(), new RolePermissionService(Db));
        Payments = new(Db, Settings, Clock, Http, Sales);
    }

    internal static async Task<PaymentFixture> CreateAsync()
    {
        var fixture = new PaymentFixture();
        await fixture.Settings.UpdateIntegrationsAsync(new(VietQr: Configuration, ChangeReason: "Payment verification fixture"), null);
        var actor = new AuditLogContext(fixture.Ids.EmployeeId, null);
        var invoice = await fixture.Sales.CreateSaleAsync(new CreateSaleRequest { CustomerId = fixture.Ids.RegularCustomerId }, actor);
        fixture.InvoiceId = invoice.Id;
        await fixture.Sales.AddSaleLineAsync(invoice.Id, new AddSaleLineRequest { CopyBarcode = "BC00000001" }, actor);
        return fixture;
    }

    internal CreatePaymentRequest Request(PaymentMethod method = PaymentMethod.BANK_TRANSFER) => new("payment-test-key", PaymentDirection.IN, PaymentType.SALE, method, null, 100_000, SaleInvoiceId: InvoiceId);
    internal async Task<PaymentDetailResponse> PendingAsync(bool generateQr = true)
    {
        var result = await Payments.CreatePaymentAsync(Request(), default);
        if (generateQr) await Payments.GenerateVietQrAsync(result.Payment.Id, new(), default);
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

public sealed class PaymentServiceTests
{
    [Fact]
    public async Task Bank_transfer_starts_pending_and_get_returns_authoritative_source()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var payment = await fixture.PendingAsync(false);
        Assert.Equal(PaymentStatus.PENDING, payment.Status);
        Assert.Null(payment.PaidAt);
        Assert.Null(payment.BankReference);
        Assert.Null(payment.QrReference);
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
    public async Task Get_lazily_expires_pending_qr_without_settling_invoice()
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
    public async Task Vietqr_contains_emvco_crc_and_quicklink_and_reuses_unexpired_reference()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync(false);
        var qr = await fixture.Payments.GenerateVietQrAsync(pending.Id, new(), default);
        var replay = await fixture.Payments.GenerateVietQrAsync(pending.Id, new(), default);
        Assert.Equal(qr, replay);
        Assert.StartsWith("000201010212", qr.QrPayload);
        Assert.Contains("A000000727", qr.QrPayload);
        Assert.Contains("5303704", qr.QrPayload);
        Assert.Contains(qr.QrReference, qr.QrPayload);
        Assert.EndsWith(Crc16(qr.QrPayload[..^4]), qr.QrPayload);
        Assert.StartsWith("https://img.vietqr.io/image/970436-0123456789-qr_only.png?", qr.QrImageUrl);
        Assert.Contains($"amount={pending.Amount}", qr.QrImageUrl);
        Assert.Contains(qr.QrReference, qr.QrImageUrl);
        Assert.Equal(fixture.Clock.GetUtcNow().UtcDateTime.AddMinutes(15), qr.QrExpiresAt);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(9)]
    [InlineData(1_234_567)]
    public async Task Vietqr_expiry_uses_postgresql_precision_for_identical_retry_responses(long fractionalTicks)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        fixture.Clock.Advance(TimeSpan.FromTicks(fractionalTicks));
        var pending = await fixture.PendingAsync(false);
        var first = await fixture.Payments.GenerateVietQrAsync(pending.Id, new(), default);
        Assert.Equal(0, first.QrExpiresAt.Ticks % TimeSpan.TicksPerMicrosecond);
        var expected = fixture.Clock.GetUtcNow().UtcDateTime.AddMinutes(15);
        Assert.InRange(expected.Ticks - first.QrExpiresAt.Ticks, 0, TimeSpan.TicksPerMicrosecond - 1);
        fixture.Db.ChangeTracker.Clear();
        var retry = await fixture.Payments.GenerateVietQrAsync(pending.Id, new(), default);
        Assert.Equal(System.Text.Json.JsonSerializer.Serialize(first), System.Text.Json.JsonSerializer.Serialize(retry));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Vietqr_regenerates_on_force_or_expiry(bool force)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync();
        if (!force) fixture.Clock.Advance(TimeSpan.FromMinutes(16));
        var qr = await fixture.Payments.GenerateVietQrAsync(pending.Id, new(force), default);
        Assert.NotEqual(pending.QrReference, qr.QrReference);
        Assert.Equal(PaymentStatus.PENDING, qr.Status);
    }

    [Theory]
    [InlineData(PaymentStatus.SUCCEEDED)]
    [InlineData(PaymentStatus.CANCELLED)]
    public async Task Vietqr_rejects_terminal_payment_states(PaymentStatus status)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync(false);
        (await fixture.Db.Payments.FindAsync(pending.Id))!.Status = status;
        await fixture.Db.SaveChangesAsync();
        await Assert.ThrowsAsync<ConflictException>(() => fixture.Payments.GenerateVietQrAsync(pending.Id, new(), default));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Vietqr_rejects_cash_and_outgoing_payments(bool cash)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync(false);
        var payment = (await fixture.Db.Payments.FindAsync(pending.Id))!;
        if (cash) payment.Method = PaymentMethod.CASH;
        else payment.Direction = PaymentDirection.OUT;
        await fixture.Db.SaveChangesAsync();
        await Assert.ThrowsAsync<BadRequestException>(() => fixture.Payments.GenerateVietQrAsync(pending.Id, new(), default));
    }

    [Fact]
    public async Task Vietqr_rejects_default_demo_configuration()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync(false);
        fixture.Db.SystemSettings.RemoveRange(await fixture.Db.SystemSettings.Where(item => item.Key == "integrations.config_json").ToArrayAsync());
        await fixture.Db.SaveChangesAsync();
        await Assert.ThrowsAsync<ServiceUnavailableException>(() => fixture.Payments.GenerateVietQrAsync(pending.Id, new(), default));
    }

    private static string Crc16(string payload)
    {
        ushort checksum = 0xffff;
        foreach (var character in Encoding.ASCII.GetBytes(payload))
        {
            checksum ^= (ushort)(character << 8);
            for (var bit = 0; bit < 8; bit++) checksum = (ushort)((checksum & 0x8000) != 0 ? (checksum << 1) ^ 0x1021 : checksum << 1);
        }
        return checksum.ToString("X4");
    }
}
