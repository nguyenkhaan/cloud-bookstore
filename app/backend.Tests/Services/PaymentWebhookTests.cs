using System.Security.Cryptography;
using System.Text;
using backend.src.Controllers;
using backend.src.Dto.PaymentDto;
using backend.src.Exceptions;
using backend.src.Models.Enums;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public sealed class PaymentWebhookTests
{
    [Theory]
    [InlineData("sepay", "hmac")]
    [InlineData("casso", "hmac")]
    [InlineData("generic", "hmac")]
    [InlineData("sepay", "apikey")]
    [InlineData("casso", "apikey")]
    [InlineData("casso", "secure-token")]
    public async Task Provider_authentication_accepts_valid_credentials(string provider, string authentication)
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        const string body = "{\"id\":\"auth-event\",\"transferType\":\"out\",\"transferAmount\":75000}";
        var controller = Controller(fixture, body);
        if (authentication == "hmac") fixture.Http.HttpContext!.Request.Headers[provider == "casso" ? "X-Casso-Signature" : "X-Webhook-Signature"] = "sha256=" + Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(PaymentFixture.Secret), Encoding.UTF8.GetBytes(body)));
        else if (authentication == "secure-token") fixture.Http.HttpContext!.Request.Headers["secure-token"] = PaymentFixture.ApiKey;
        else fixture.Http.HttpContext!.Request.Headers.Authorization = "Apikey " + PaymentFixture.ApiKey;
        var result = await controller.Receive(provider, default);
        Assert.Equal("IGNORED_OUTBOUND", Assert.IsType<PaymentWebhookAckResponse>(Assert.IsType<OkObjectResult>(result.Result).Value).Outcome);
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
        var queued = Assert.Single(await fixture.Payments.GetReconciliationsAsync("PENDING", default));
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
        Assert.Empty(await fixture.Payments.GetReconciliationsAsync("PENDING", default));
        await Assert.ThrowsAsync<ConflictException>(() => fixture.Payments.ResolveReconciliationAsync(mismatch.EventId, new(action, "Duplicate resolution"), default));
    }

    [Theory]
    [InlineData(null)]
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
        var queue = await fixture.Payments.GetReconciliationsAsync(status, default);
        Assert.Equal(status is null ? 3 : 1, queue.Count);
        foreach (var item in queue)
        {
            Assert.True(retained.ContainsKey(item.EventId));
            Assert.Equal(retained[item.EventId], item.Status);
            if (status is not null) Assert.Equal(status, item.Status);
        }
        Assert.Equal(5, await fixture.Db.PaymentWebhookEvents.CountAsync());
        Assert.Equal(2, await fixture.Db.PaymentWebhookEvents.CountAsync(item => item.ReconciliationStatus == null));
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
    {
        fixture.Http.HttpContext!.Request.Body = new MemoryStream(Encoding.UTF8.GetBytes(body));
        return new(fixture.Payments, fixture.Settings) { ControllerContext = new() { HttpContext = fixture.Http.HttpContext } };
    }
}
