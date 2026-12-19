using System.Data.Common;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using backend.src.Controllers;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.PaymentDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Npgsql;
using Xunit;

namespace backend.Tests.Services;

public sealed class PaymentWebhookTests
{
    private const string PostgresConnectionVariable = "CLOUDBOOK_PAYMENTS_TEST_POSTGRES";

    [PostgresFact]
    public async Task Casso_batch_matches_qr_reference_committed_between_item_transactions()
    {
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable(PostgresConnectionVariable))
        {
            Database = $"payments_tests_{Guid.NewGuid():N}", Pooling = false
        };
        var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(connection.ConnectionString).Options;
        await using var committedDb = new AppDbContext(options);
        await committedDb.Database.EnsureCreatedAsync();
        try
        {
            var betweenItems = new BeforeSecondTransaction();
            var batchOptions = new DbContextOptionsBuilder<AppDbContext>(options).AddInterceptors(betweenItems).Options;
            await using var fixture = await PaymentFixture.CreateAsync(new AppDbContext(batchOptions));
            var payment = await fixture.PendingAsync();
            fixture.Db.ChangeTracker.Clear();
            const string replacementReference = "CB261220A1B2C3D4";
            var originalReference = Assert.IsType<string>(payment.QrReference);
            Assert.NotEqual(replacementReference, originalReference);
            betweenItems.Update = async ct =>
            {
                var firstEvent = await committedDb.PaymentWebhookEvents.SingleAsync(ct);
                Assert.Equal(PaymentWebhookMismatchReason.UNDERPAID, firstEvent.MismatchReason);
                var committedPayment = await committedDb.Payments.SingleAsync(ct);
                Assert.Equal(originalReference, committedPayment.QrReference);
                committedPayment.QrReference = replacementReference;
                await committedDb.SaveChangesAsync(ct);
            };

            var body = JsonSerializer.Serialize(new
            {
                data = new[]
                {
                    new { id = "old-qr", amount = payment.Amount - 1, accountNo = payment.AccountNo, content = originalReference },
                    new { id = "replacement-qr", amount = payment.Amount, accountNo = payment.AccountNo, content = replacementReference }
                }
            });
            var controller = Controller(fixture, body);
            fixture.Http.HttpContext!.Request.Headers["secure-token"] = PaymentFixture.ApiKey;
            Assert.IsType<OkObjectResult>((await controller.Receive("casso", default)).Result);

            var matched = await committedDb.PaymentWebhookEvents.SingleAsync(item => item.ExternalEventId == "replacement-qr");
            Assert.Equal(PaymentWebhookOutcome.MATCHED, matched.ProcessingOutcome);
            Assert.Null(matched.ReconciliationStatus);
            Assert.Equal(payment.Id, matched.PaymentId);
            Assert.Equal(PaymentStatus.SUCCEEDED, (await committedDb.Payments.AsNoTracking().SingleAsync()).Status);
            Assert.Equal(SaleInvoiceStatus.PAID, (await committedDb.SaleInvoices.SingleAsync()).Status);
        }
        finally
        {
            await committedDb.Database.EnsureDeletedAsync();
        }
    }

    private sealed class BeforeSecondTransaction : DbTransactionInterceptor
    {
        internal Func<CancellationToken, Task>? Update { get; set; }
        private int transactions;

        public override async ValueTask<InterceptionResult<DbTransaction>> TransactionStartingAsync(
            DbConnection connection, TransactionStartingEventData eventData, InterceptionResult<DbTransaction> result,
            CancellationToken cancellationToken = default)
        {
            if (Update is { } update && ++transactions == 2) await update(cancellationToken);
            return result;
        }
    }

    private sealed class PostgresFactAttribute : FactAttribute
    {
        public PostgresFactAttribute()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(PostgresConnectionVariable)))
                Skip = $"Set {PostgresConnectionVariable} to run this PostgreSQL test.";
        }
    }

    [Theory]
    [InlineData("sepay", "hmac")]
    [InlineData("casso", "hmac")]
    [InlineData("generic", "hmac")]
    [InlineData("sepay", "apikey")]
    [InlineData("casso", "generic-hmac")]
    [InlineData("casso", "secure-token")]
    public async Task Provider_authentication_accepts_valid_credentials(string provider, string authentication)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync();
        var body = provider switch
        {
            "sepay" => JsonSerializer.Serialize(new { id = 42, transferType = "in", transferAmount = pending.Amount, accountNumber = "0123456789", content = pending.QrReference }),
            "casso" => JsonSerializer.Serialize(new { data = new[] { new { id = 42, amount = pending.Amount, accountNo = "0123456789", description = pending.QrReference } } }),
            _ => JsonSerializer.Serialize(new { id = 42, direction = "IN", amount = pending.Amount, accountNo = "0123456789", content = pending.QrReference })
        };
        var controller = Controller(fixture, body);
        if (authentication is "hmac" or "generic-hmac") fixture.Http.HttpContext!.Request.Headers[provider == "casso" && authentication == "hmac" ? "X-Casso-Signature" : "X-Webhook-Signature"] = Sign(Encoding.UTF8.GetBytes(body));
        else if (authentication == "secure-token") fixture.Http.HttpContext!.Request.Headers["secure-token"] = PaymentFixture.ApiKey;
        else fixture.Http.HttpContext!.Request.Headers.Authorization = "Apikey " + PaymentFixture.ApiKey;
        var result = await controller.Receive(provider, default);
        Assert.Equal("MATCHED", Assert.IsType<PaymentWebhookAckResponse>(Assert.IsType<OkObjectResult>(result.Result).Value).Outcome);
        await fixture.AssertSettledAsync(pending.Id);
    }

    [Fact]
    public async Task Hmac_authenticates_exact_bytes_before_utf8_bom_is_removed()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var json = Encoding.UTF8.GetBytes("{\"id\":\"exact-bytes\",\"direction\":\"OUT\",\"amount\":75000,\"content\":\"Kệ sách\"}");
        byte[] raw = [0xEF, 0xBB, 0xBF, ..json];
        var controller = Controller(fixture, raw);
        fixture.Http.HttpContext!.Request.Headers["X-Webhook-Signature"] = Sign(json);
        Assert.IsType<UnauthorizedResult>((await controller.Receive("generic", default)).Result);
        Assert.Empty(await fixture.Db.PaymentWebhookEvents.ToListAsync());
        controller = Controller(fixture, raw);
        fixture.Http.HttpContext.Request.Headers["X-Webhook-Signature"] = Sign(raw);
        var result = await controller.Receive("generic", default);
        Assert.Equal("IGNORED_OUTBOUND", Assert.IsType<PaymentWebhookAckResponse>(Assert.IsType<OkObjectResult>(result.Result).Value).Outcome);
        Assert.Equal("Kệ sách", (await fixture.Db.PaymentWebhookEvents.SingleAsync()).TransferContent);
    }

    [Theory]
    [InlineData("generic", "Authorization", "Apikey ")]
    [InlineData("generic", "secure-token", "")]
    [InlineData("generic", "X-Casso-Signature", "signature")]
    [InlineData("sepay", "secure-token", "")]
    [InlineData("sepay", "Authorization", "")]
    [InlineData("sepay", "Authorization", "Bearer ")]
    [InlineData("sepay", "Authorization", "apikey ")]
    [InlineData("sepay", "Authorization", "Apikey  ")]
    [InlineData("sepay", "X-Casso-Signature", "signature")]
    [InlineData("casso", "Authorization", "Apikey ")]
    public async Task Provider_rejects_valid_secret_in_disallowed_header_or_format(string provider, string header, string prefix)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        const string body = "{\"id\":\"wrong-header\",\"direction\":\"OUT\",\"transferType\":\"out\",\"transferAmount\":100,\"amount\":-100}";
        var controller = Controller(fixture, body);
        fixture.Http.HttpContext!.Request.Headers[header] = prefix == "signature" ? Sign(Encoding.UTF8.GetBytes(body)) : prefix + PaymentFixture.ApiKey;
        Assert.IsType<UnauthorizedResult>((await controller.Receive(provider, default)).Result);
        Assert.Empty(await fixture.Db.PaymentWebhookEvents.ToListAsync());
    }

    [Theory]
    [InlineData("generic", "{\"id\":\"event\",\"amount\":75000,\"transferType\":\"in\"}")]
    [InlineData("sepay", "{\"id\":\"event\",\"transferAmount\":75000,\"direction\":\"IN\"}")]
    [InlineData("sepay", "{\"id\":\"event\",\"transferAmount\":75000,\"transferType\":\"unknown\"}")]
    [InlineData("generic", "{\"id\":\"event\",\"direction\":\"IN\",\"amount\":\"invalid\"}")]
    [InlineData("sepay", "{\"id\":\"event\",\"transferType\":\"in\",\"transferAmount\":12.5}")]
    [InlineData("casso", "{\"data\":[{\"id\":\"event\",\"amount\":{}}]}")]
    [InlineData("generic", "{\"id\":\"event\",\"direction\":\"IN\",\"amount\":9223372036854775808}")]
    [InlineData("generic", "{\"id\":\"event\",\"direction\":\"IN\",\"amount\":100,\"accountNo\":[]}")]
    [InlineData("generic", "{\"id\":\"event\",\"direction\":\"OUT\",\"amount\":100")]
    [InlineData("generic", "[]")]
    [InlineData("sepay", "null")]
    [InlineData("casso", "{\"data\":[{\"id\":\"valid-first\",\"amount\":75000},false]}")]
    public async Task Authenticated_invalid_payload_returns_bad_request_without_persisting_any_event(string provider, string body)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var controller = Controller(fixture, body);
        fixture.Http.HttpContext!.Request.Headers["X-Webhook-Signature"] = Sign(Encoding.UTF8.GetBytes(body));
        await Assert.ThrowsAsync<BadRequestException>(() => controller.Receive(provider, default));
        Assert.Empty(await fixture.Db.PaymentWebhookEvents.ToListAsync());
    }

    [Fact]
    public async Task Chunked_request_body_is_bounded_even_without_content_length()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var controller = Controller(fixture, new byte[256 * 1024 + 1]);
        Assert.Equal(413, Assert.IsType<StatusCodeResult>((await controller.Receive("generic", default)).Result).StatusCode);
        Assert.Empty(await fixture.Db.PaymentWebhookEvents.ToListAsync());
    }

    [Theory]
    [InlineData("sepay", false)]
    [InlineData("casso", false)]
    [InlineData("generic", false)]
    [InlineData("sepay", true)]
    [InlineData("casso", true)]
    [InlineData("generic", true)]
    public async Task Missing_or_invalid_credentials_return_unauthorized_without_event(string provider, bool invalid)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var controller = Controller(fixture, "{\"id\":\"unauthorized\"}");
        if (invalid)
        {
            fixture.Http.HttpContext!.Request.Headers.Authorization = "Apikey wrong";
            fixture.Http.HttpContext.Request.Headers["X-Webhook-Signature"] = "invalid-signature";
            fixture.Http.HttpContext.Request.Headers["X-Casso-Signature"] = "invalid-signature";
        }
        Assert.IsType<UnauthorizedResult>((await controller.Receive(provider, default)).Result);
        Assert.Empty(await fixture.Db.PaymentWebhookEvents.ToListAsync());
    }

    [Theory]
    [InlineData("sepay")]
    [InlineData("casso")]
    [InlineData("generic")]
    public async Task Unconfigured_provider_credentials_return_service_unavailable(string provider)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        fixture.Db.SystemSettings.RemoveRange(await fixture.Db.SystemSettings.Where(item => item.Key == "integrations.config_json").ToArrayAsync());
        await fixture.Db.SaveChangesAsync();
        await Assert.ThrowsAsync<ServiceUnavailableException>(() => Controller(fixture, "{}").Receive(provider, default));
    }

    [Fact]
    public async Task Unsupported_provider_returns_bad_request()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        Assert.IsType<BadRequestObjectResult>((await Controller(fixture, "{}").Receive("unknown", default)).Result);
        await Assert.ThrowsAsync<BadRequestException>(() => fixture.Payments.ProcessWebhookAsync("unknown", new("event", "in", 1, null, null, null), default));
    }

    [Theory]
    [InlineData("out", 75_000)]
    [InlineData("debit", 75_000)]
    [InlineData("in", -75_000)]
    [InlineData("in", 0)]
    public async Task Non_credit_transfers_are_recorded_without_mutating_payments(string direction, long amount)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync();
        var result = await fixture.Payments.ProcessWebhookAsync("sepay", Event(pending) with { TransferType = direction, Amount = amount }, default);
        Assert.Equal("IGNORED_OUTBOUND", result.Outcome);
        Assert.Null(result.PaymentId);
        var unchanged = await fixture.Payments.GetPaymentByIdAsync(pending.Id, default);
        Assert.Equal(pending.Status, unchanged.Status);
        Assert.Equal(pending.Amount, unchanged.Amount);
        Assert.Equal(pending.QrReference, unchanged.QrReference);
        Assert.Equal(pending.PaidAt, unchanged.PaidAt);
        Assert.Equal(pending.BankReference, unchanged.BankReference);
        Assert.Equal(PaymentWebhookOutcome.IGNORED_OUTBOUND, (await fixture.Db.PaymentWebhookEvents.SingleAsync()).ProcessingOutcome);
        Assert.Equal(SaleInvoiceStatus.DRAFT, (await fixture.Db.SaleInvoices.FindAsync(fixture.InvoiceId))!.Status);
    }

    [Fact]
    public async Task Exact_inbound_match_settles_sale_once_and_duplicate_does_not_double_spend()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync();
        var request = Event(pending);
        var matched = await fixture.Payments.ProcessWebhookAsync("sepay", request, default);
        Assert.Equal("MATCHED", matched.Outcome);
        Assert.False(matched.Duplicate);
        await fixture.AssertSettledAsync(pending.Id);
        Assert.Equal("BANK-REF-001", (await fixture.Db.Payments.FindAsync(pending.Id))!.BankReference);
        var replay = await fixture.Payments.ProcessWebhookAsync("sepay", request, default);
        Assert.True(replay.Duplicate);
        Assert.Equal("DUPLICATE", replay.Outcome);
        Assert.Equal(matched.EventId, replay.EventId);
        await fixture.AssertSettledAsync(pending.Id);
        Assert.Equal(PaymentWebhookOutcome.MATCHED, (await fixture.Db.PaymentWebhookEvents.SingleAsync()).ProcessingOutcome);
        Assert.Contains(await fixture.Db.AuditLogs.ToListAsync(), item => item.Action == "PAYMENT_WEBHOOK_RECEIVED" && item.ActorId == null);
    }

    [Theory]
    [InlineData(PaymentWebhookMismatchReason.REFERENCE_NOT_FOUND)]
    [InlineData(PaymentWebhookMismatchReason.ACCOUNT_MISMATCH)]
    [InlineData(PaymentWebhookMismatchReason.UNDERPAID)]
    [InlineData(PaymentWebhookMismatchReason.OVERPAID)]
    [InlineData(PaymentWebhookMismatchReason.EXPIRED_LATE)]
    [InlineData(PaymentWebhookMismatchReason.INVALID_PAYMENT_STATE)]
    [InlineData(PaymentWebhookMismatchReason.ALREADY_SETTLED)]
    public async Task Every_mismatch_persists_pending_reconciliation_and_system_audit(PaymentWebhookMismatchReason reason)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync();
        var request = Event(pending);
        var payment = (await fixture.Db.Payments.FindAsync(pending.Id))!;
        switch (reason)
        {
            case PaymentWebhookMismatchReason.REFERENCE_NOT_FOUND: request = request with { Reference = "CB261216NOTFOUND" }; break;
            case PaymentWebhookMismatchReason.ACCOUNT_MISMATCH: request = request with { AccountNo = "9999999999" }; break;
            case PaymentWebhookMismatchReason.UNDERPAID: request = request with { Amount = pending.Amount - 1 }; break;
            case PaymentWebhookMismatchReason.OVERPAID: request = request with { Amount = pending.Amount + 1 }; break;
            case PaymentWebhookMismatchReason.EXPIRED_LATE: fixture.Clock.Advance(TimeSpan.FromMinutes(16)); break;
            case PaymentWebhookMismatchReason.INVALID_PAYMENT_STATE: payment.Status = PaymentStatus.CANCELLED; break;
            case PaymentWebhookMismatchReason.ALREADY_SETTLED: payment.Status = PaymentStatus.SUCCEEDED; break;
        }
        await fixture.Db.SaveChangesAsync();
        var originalStatus = payment.Status;
        var result = await fixture.Payments.ProcessWebhookAsync("generic", request, default);
        Assert.Equal("RECONCILIATION_REQUIRED", result.Outcome);
        Assert.Equal(reason.ToString(), result.MismatchReason);
        fixture.Db.ChangeTracker.Clear();
        var stored = await fixture.Db.PaymentWebhookEvents.SingleAsync();
        Assert.Equal(reason, stored.MismatchReason);
        Assert.Equal(PaymentReconciliationStatus.PENDING, stored.ReconciliationStatus);
        Assert.Equal(originalStatus, (await fixture.Db.Payments.FindAsync(pending.Id))!.Status);
        Assert.Equal(SaleInvoiceStatus.DRAFT, (await fixture.Db.SaleInvoices.FindAsync(fixture.InvoiceId))!.Status);
        Assert.Equal(BookCopyStatus.AVAILABLE, (await fixture.Db.BookCopies.FindAsync(fixture.Ids.CopyBothId))!.Status);
        var audit = await fixture.Db.AuditLogs.SingleAsync(item => item.Action == "PAYMENT_WEBHOOK_RECEIVED");
        Assert.Null(audit.ActorId);
        Assert.Contains(reason.ToString(), audit.AfterData);
        var queued = Assert.Single((await fixture.Payments.GetReconciliationsAsync("PENDING", 1, 25, default)).Items);
        Assert.Equal(stored.Id, queued.EventId);
    }

    [Theory]
    [InlineData(PaymentReconciliationAction.APPROVE_AND_SETTLE)]
    [InlineData(PaymentReconciliationAction.MARK_RESOLVED)]
    [InlineData(PaymentReconciliationAction.IGNORE)]
    public async Task Admin_resolution_updates_event_and_audit_and_only_approval_settles(PaymentReconciliationAction action)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync();
        var mismatch = await fixture.Payments.ProcessWebhookAsync("sepay", Event(pending) with { Amount = pending.Amount - 1 }, default);
        var result = await fixture.Payments.ResolveReconciliationAsync(mismatch.EventId, new(action, "  Ngân hàng đã xác minh  "), default);
        Assert.Equal(action == PaymentReconciliationAction.IGNORE ? "IGNORED" : "RESOLVED", result.Status);
        Assert.Equal(fixture.Ids.EmployeeId, result.ResolvedBy);
        Assert.Equal(fixture.Clock.GetUtcNow().UtcDateTime, result.ResolvedAt);
        Assert.Equal("Ngân hàng đã xác minh", result.ResolutionNote);
        if (action == PaymentReconciliationAction.APPROVE_AND_SETTLE) await fixture.AssertSettledAsync(pending.Id);
        else
        {
            Assert.Equal(PaymentStatus.PENDING, (await fixture.Db.Payments.FindAsync(pending.Id))!.Status);
            Assert.Equal(SaleInvoiceStatus.DRAFT, (await fixture.Db.SaleInvoices.FindAsync(fixture.InvoiceId))!.Status);
        }
        var audit = await fixture.Db.AuditLogs.SingleAsync(item => item.Action == "PAYMENT_RECONCILIATION_RESOLVED");
        Assert.Equal(fixture.Ids.EmployeeId, audit.ActorId);
        Assert.Equal(result.ResolutionNote, audit.Reason);
        Assert.Empty((await fixture.Payments.GetReconciliationsAsync("PENDING", 1, 25, default)).Items);
        await Assert.ThrowsAsync<ConflictException>(() => fixture.Payments.ResolveReconciliationAsync(mismatch.EventId, new(action, "Duplicate resolution"), default));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("ALL")]
    [InlineData("PENDING")]
    [InlineData("RESOLVED")]
    [InlineData("IGNORED")]
    public async Task Reconciliation_queue_excludes_matched_and_outbound_events(string? status)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync();
        var request = Event(pending);
        await fixture.Payments.ProcessWebhookAsync("sepay", request with { ExternalEventId = "outbound", TransferType = "out" }, default);
        var retained = new Dictionary<Guid, string>();
        foreach (var resolution in new[] { PaymentReconciliationAction.MARK_RESOLVED, PaymentReconciliationAction.IGNORE })
        {
            var mismatch = await fixture.Payments.ProcessWebhookAsync("sepay", request with { ExternalEventId = resolution.ToString(), Amount = pending.Amount - 1 }, default);
            var resolved = await fixture.Payments.ResolveReconciliationAsync(mismatch.EventId, new(resolution, "Queue filtering verification"), default);
            retained.Add(resolved.EventId, resolved.Status!);
        }
        var unresolved = await fixture.Payments.ProcessWebhookAsync("sepay", request with { ExternalEventId = "unresolved", Amount = pending.Amount + 1 }, default);
        retained.Add(unresolved.EventId, "PENDING");
        await fixture.Payments.ProcessWebhookAsync("sepay", request with { ExternalEventId = "matched" }, default);
        fixture.Db.ChangeTracker.Clear();
        var queue = await fixture.Payments.GetReconciliationsAsync(status, 1, 25, default);
        Assert.Equal(status == "ALL" ? 3 : 1, queue.TotalCount);
        Assert.Equal(1, queue.PendingCount);
        Assert.Equal(queue.TotalCount, queue.Items.Count);
        foreach (var item in queue.Items)
        {
            Assert.True(retained.ContainsKey(item.EventId));
            Assert.Equal(retained[item.EventId], item.Status);
            if (status != "ALL") Assert.Equal(status ?? "PENDING", item.Status);
        }
        Assert.Equal(5, await fixture.Db.PaymentWebhookEvents.CountAsync());
        Assert.Equal(2, await fixture.Db.PaymentWebhookEvents.CountAsync(item => item.ReconciliationStatus == null));
    }

    [Theory]
    [InlineData("raised-total", "UNDERPAID")]
    [InlineData("lowered-total", "OVERPAID")]
    [InlineData("removed-lines", "INVALID_PAYMENT_STATE")]
    [InlineData("unavailable-copy", "INVALID_PAYMENT_STATE")]
    [InlineData("rental-only-copy", "INVALID_PAYMENT_STATE")]
    public async Task Deterministic_source_conflict_persists_reconciliation_and_does_not_settle(string fault, string reason)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync();
        var invoice = (await fixture.Db.SaleInvoices.FindAsync(fixture.InvoiceId))!;
        var line = await fixture.Db.SaleInvoiceLines.SingleAsync();
        var copy = (await fixture.Db.BookCopies.FindAsync(fixture.Ids.CopyBothId))!;
        switch (fault)
        {
            case "raised-total": line.FinalPrice++; invoice.TotalPayable++; break;
            case "lowered-total": line.FinalPrice--; invoice.TotalPayable--; break;
            case "removed-lines": await fixture.Sales.RemoveSaleLineAsync(invoice.Id, line.Id, new AuditLogContext(fixture.Ids.EmployeeId, null)); break;
            case "unavailable-copy": copy.Status = BookCopyStatus.RENTED; break;
            case "rental-only-copy": copy.Availability = BookChannelAvailability.RENTAL_ONLY; break;
        }
        await fixture.Db.SaveChangesAsync();
        var expectedCopyStatus = copy.Status;
        var expectedTotal = invoice.TotalPayable;
        var request = Event(pending);
        var result = await fixture.Payments.ProcessWebhookAsync("generic", request, default);
        Assert.Equal("RECONCILIATION_REQUIRED", result.Outcome);
        Assert.Equal(reason, result.MismatchReason);
        fixture.Db.ChangeTracker.Clear();
        var replay = await fixture.Payments.ProcessWebhookAsync("generic", request, default);
        Assert.True(replay.Duplicate);
        Assert.Equal(result.EventId, replay.EventId);
        Assert.Equal(result.EventId, Assert.Single((await fixture.Payments.GetReconciliationsAsync(null, 1, 25, default)).Items).EventId);
        Assert.Equal(PaymentStatus.PENDING, (await fixture.Db.Payments.FindAsync(pending.Id))!.Status);
        invoice = (await fixture.Db.SaleInvoices.FindAsync(fixture.InvoiceId))!;
        Assert.Equal(SaleInvoiceStatus.DRAFT, invoice.Status);
        Assert.Equal(expectedTotal, invoice.TotalPayable);
        Assert.Equal(expectedCopyStatus, (await fixture.Db.BookCopies.FindAsync(fixture.Ids.CopyBothId))!.Status);
        Assert.Equal(950_000, (await fixture.Db.Customers.FindAsync(fixture.Ids.RegularCustomerId))!.EligibleSpend);
        var audit = await fixture.Db.AuditLogs.SingleAsync(item => item.Action == "PAYMENT_WEBHOOK_RECEIVED");
        Assert.Null(audit.ActorId);
        Assert.Equal(result.EventId, audit.EntityId);
    }

    [Fact]
    public async Task Unmatched_webhook_retains_bounded_memo_reference_and_separate_bank_transaction_id()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var memo = "Chuyen khoan cb261216notfound " + new string('x', 510);
        var result = await fixture.Payments.ProcessWebhookAsync("generic", new("memo", "in", 100, "0123456789", $" {memo} ", "BANK-REF"), default);
        Assert.Equal("REFERENCE_NOT_FOUND", result.MismatchReason);
        var item = Assert.Single((await fixture.Payments.GetReconciliationsAsync(null, 1, 25, default)).Items);
        Assert.Null(item.PaymentId);
        Assert.Equal(memo[..500], item.TransferContent);
        Assert.Equal("CB261216NOTFOUND", item.ExtractedQrReference);
        Assert.Equal("BANK-REF", item.BankReference);
    }

    [Fact]
    public async Task Queue_can_reach_older_pending_events_beyond_first_two_hundred()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var now = fixture.Clock.GetUtcNow().UtcDateTime;
        fixture.Db.PaymentWebhookEvents.AddRange(Enumerable.Range(0, 403).Select(index => new PaymentWebhookEventModel
        {
            Provider = "generic", ExternalEventId = $"queue-{index}", ReceivedAt = now.AddSeconds(index),
            ProcessingOutcome = PaymentWebhookOutcome.RECONCILIATION_REQUIRED,
            ReconciliationStatus = index < 202 ? PaymentReconciliationStatus.PENDING : PaymentReconciliationStatus.RESOLVED,
            MismatchReason = PaymentWebhookMismatchReason.REFERENCE_NOT_FOUND
        }));
        await fixture.Db.SaveChangesAsync();
        var all = await fixture.Payments.GetReconciliationsAsync("ALL", 1, 200, default);
        Assert.Equal(403, all.TotalCount);
        Assert.Equal(202, all.PendingCount);
        Assert.All(all.Items, item => Assert.Equal("RESOLVED", item.Status));
        var older = await fixture.Payments.GetReconciliationsAsync(null, 2, 200, default);
        Assert.Equal(202, older.TotalCount);
        Assert.Equal(new[] { "queue-1", "queue-0" }, older.Items.Select(item => item.ExternalEventId));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Reconciliation_requires_a_reason_without_mutating_event(string reason)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync();
        var mismatch = await fixture.Payments.ProcessWebhookAsync("sepay", Event(pending) with { Amount = pending.Amount + 1 }, default);
        await Assert.ThrowsAsync<BadRequestException>(() => fixture.Payments.ResolveReconciliationAsync(mismatch.EventId, new(PaymentReconciliationAction.APPROVE_AND_SETTLE, reason), default));
        Assert.Equal(PaymentReconciliationStatus.PENDING, (await fixture.Db.PaymentWebhookEvents.SingleAsync()).ReconciliationStatus);
        Assert.DoesNotContain(await fixture.Db.AuditLogs.ToListAsync(), item => item.Action == "PAYMENT_RECONCILIATION_RESOLVED");
    }

    private static PaymentWebhookRequest Event(PaymentDetailResponse payment) => new("bank-event-001", "in", payment.Amount, "0123456789", payment.QrReference, "BANK-REF-001");

    private static PaymentWebhooksController Controller(PaymentFixture fixture, string body)
        => Controller(fixture, Encoding.UTF8.GetBytes(body));

    private static string Sign(byte[] body)
        => "sha256=" + Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(PaymentFixture.Secret), body));

    private static PaymentWebhooksController Controller(PaymentFixture fixture, byte[] body)
    {
        fixture.Http.HttpContext!.Request.Body = new MemoryStream(body);
        return new(fixture.Payments, fixture.Settings) { ControllerContext = new() { HttpContext = fixture.Http.HttpContext } };
    }
}
