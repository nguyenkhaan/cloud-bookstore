using System.Text.Json;
using backend.src.Controllers;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.PaymentDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Infrastructure.PayOs;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Xunit;

namespace backend.Tests.Services;

public sealed class PaymentWebhookTests
{
    [Theory]
    [InlineData("clientId", "")]
    [InlineData("apiKey", "")]
    [InlineData("checksumKey", "")]
    [InlineData("clientId", "********")]
    [InlineData("apiKey", "DEMO-API-KEY")]
    [InlineData("checksumKey", "DEMO-CHECKSUM-KEY")]
    public async Task Webhook_ingress_requires_each_credential_before_processing(string field, string value)
    {
        var full = PaymentFixture.DefaultPayOsOptions;
        var payOsOptions = field switch
        {
            "clientId" => new PayOsOptions { ClientId = value, ApiKey = full.ApiKey, ChecksumKey = full.ChecksumKey, WebhookUrl = full.WebhookUrl },
            "apiKey" => new PayOsOptions { ClientId = full.ClientId, ApiKey = value, ChecksumKey = full.ChecksumKey, WebhookUrl = full.WebhookUrl },
            _ => new PayOsOptions { ClientId = full.ClientId, ApiKey = full.ApiKey, ChecksumKey = value, WebhookUrl = full.WebhookUrl }
        };
        await using var fixture = await PaymentFixture.CreateAsync(payOsOptions: payOsOptions);
        var payment = await fixture.PendingAsync(createLink: false);
        var auditCount = await fixture.Db.AuditLogs.CountAsync();
        var data = JsonSerializer.SerializeToElement(new { orderCode = 42, amount = payment.Amount, paymentLinkId = "test-link", reference = "signed-reference", code = "00" });
        var body = JsonSerializer.SerializeToUtf8Bytes(new { code = "00", success = true, data, signature = PayOsSignatureHelper.ComputeWebhookDataSignature(data, full.ChecksumKey) });
        var context = new DefaultHttpContext();
        using var stream = new MemoryStream(body);
        context.Request.Body = stream;
        var controller = new PaymentWebhooksController(fixture.Payments, fixture.Settings) { ControllerContext = new ControllerContext { HttpContext = context } };

        await Assert.ThrowsAsync<ServiceUnavailableException>(() => controller.ReceivePayOs(default));
        Assert.Equal(0L, stream.Position);
        Assert.Empty(await fixture.Db.PaymentWebhookEvents.ToListAsync());
        Assert.Equal(auditCount, await fixture.Db.AuditLogs.CountAsync());
        Assert.Equal(PaymentStatus.PENDING, (await fixture.Db.Payments.SingleAsync()).Status);
    }

    [Fact]
    public async Task Webhook_ingress_succeeds_when_integrations_config_json_is_corrupted()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var pending = await fixture.PendingAsync();
        var setting = await fixture.Db.SystemSettings.SingleAsync(item => item.Key == "integrations.config_json");
        setting.Description = "dp:v1:corrupted-payload";
        await fixture.Db.SaveChangesAsync();

        var data = JsonSerializer.SerializeToElement(new
        {
            orderCode = pending.PayOsOrderCode!.Value,
            amount = pending.Amount,
            paymentLinkId = pending.PayOsPaymentLinkId,
            reference = "DECOUPLED-REF-001",
            code = "00"
        });
        var body = JsonSerializer.SerializeToUtf8Bytes(new
        {
            code = "00",
            success = true,
            data,
            signature = PayOsSignatureHelper.ComputeWebhookDataSignature(data, PaymentFixture.Secret)
        });
        var context = new DefaultHttpContext();
        context.Request.Body = new MemoryStream(body);
        var controller = new PaymentWebhooksController(fixture.Payments, fixture.Settings) { ControllerContext = new ControllerContext { HttpContext = context } };

        var action = await controller.ReceivePayOs(default);
        var ok = Assert.IsType<OkObjectResult>(action.Result);
        var ack = Assert.IsType<PaymentWebhookAckResponse>(ok.Value);
        Assert.Equal("MATCHED", ack.Outcome);
        await fixture.AssertSettledAsync(pending.Id);
    }

    [Fact]
    public async Task Webhook_ingress_rejects_duplicate_json_properties_before_signature_verification()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var raw = """{"code":"00","success":true,"data":{"orderCode":1,"amount":100},"data":{"orderCode":2,"amount":200},"signature":"bad"}"""u8.ToArray();
        var context = new DefaultHttpContext();
        context.Request.Body = new MemoryStream(raw);
        var controller = new PaymentWebhooksController(fixture.Payments, fixture.Settings) { ControllerContext = new ControllerContext { HttpContext = context } };

        await Assert.ThrowsAsync<BadRequestException>(() => controller.ReceivePayOs(default));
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
        var result = await fixture.Payments.ProcessPayOsWebhookAsync(Event(pending) with { Success = direction == "in", Amount = amount }, default);
        Assert.Equal("IGNORED_OUTBOUND", result.Outcome);
        Assert.Null(result.PaymentId);
        var unchanged = await fixture.Payments.GetPaymentByIdAsync(pending.Id, default);
        Assert.Equal(pending.Status, unchanged.Status);
        Assert.Equal(pending.Amount, unchanged.Amount);
        Assert.Equal(pending.PayOsOrderCode, unchanged.PayOsOrderCode);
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
        var matched = await fixture.Payments.ProcessPayOsWebhookAsync(request, default);
        Assert.Equal("MATCHED", matched.Outcome);
        Assert.False(matched.Duplicate);
        await fixture.AssertSettledAsync(pending.Id);
        Assert.Equal("BANK-REF-001", (await fixture.Db.Payments.FindAsync(pending.Id))!.BankReference);
        var replay = await fixture.Payments.ProcessPayOsWebhookAsync(request, default);
        Assert.True(replay.Duplicate);
        Assert.Equal("DUPLICATE", replay.Outcome);
        Assert.Equal(matched.EventId, replay.EventId);
        await fixture.AssertSettledAsync(pending.Id);
        Assert.Equal(PaymentWebhookOutcome.MATCHED, (await fixture.Db.PaymentWebhookEvents.SingleAsync()).ProcessingOutcome);
        Assert.Contains(await fixture.Db.AuditLogs.ToListAsync(), item => item.Action == "PAYMENT_WEBHOOK_RECEIVED" && item.ActorId == null);
    }

    [Theory]
    [InlineData(PaymentWebhookMismatchReason.REFERENCE_NOT_FOUND)]
    [InlineData(PaymentWebhookMismatchReason.PAYMENT_LINK_MISMATCH)]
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
            case PaymentWebhookMismatchReason.REFERENCE_NOT_FOUND: request = request with { OrderCode = 123 }; break;
            case PaymentWebhookMismatchReason.PAYMENT_LINK_MISMATCH: request = request with { PaymentLinkId = "unexpected-link" }; break;
            case PaymentWebhookMismatchReason.UNDERPAID: request = request with { Amount = pending.Amount - 1 }; break;
            case PaymentWebhookMismatchReason.OVERPAID: request = request with { Amount = pending.Amount + 1 }; break;
            case PaymentWebhookMismatchReason.EXPIRED_LATE: fixture.Clock.Advance(TimeSpan.FromMinutes(16)); break;
            case PaymentWebhookMismatchReason.INVALID_PAYMENT_STATE: payment.Status = PaymentStatus.CANCELLED; break;
            case PaymentWebhookMismatchReason.ALREADY_SETTLED: payment.Status = PaymentStatus.SUCCEEDED; break;
        }
        await fixture.Db.SaveChangesAsync();
        var originalStatus = payment.Status;
        var result = await fixture.Payments.ProcessPayOsWebhookAsync(request, default);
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
        var mismatch = await fixture.Payments.ProcessPayOsWebhookAsync(Event(pending) with { Amount = pending.Amount - 1 }, default);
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
        await fixture.Payments.ProcessPayOsWebhookAsync(request with { ExternalEventId = "outbound", Success = false }, default);
        var retained = new Dictionary<Guid, string>();
        foreach (var resolution in new[] { PaymentReconciliationAction.MARK_RESOLVED, PaymentReconciliationAction.IGNORE })
        {
            var mismatch = await fixture.Payments.ProcessPayOsWebhookAsync(request with { ExternalEventId = resolution.ToString(), Amount = pending.Amount - 1 }, default);
            var resolved = await fixture.Payments.ResolveReconciliationAsync(mismatch.EventId, new(resolution, "Queue filtering verification"), default);
            retained.Add(resolved.EventId, resolved.Status!);
        }
        var unresolved = await fixture.Payments.ProcessPayOsWebhookAsync(request with { ExternalEventId = "unresolved", Amount = pending.Amount + 1 }, default);
        retained.Add(unresolved.EventId, "PENDING");
        await fixture.Payments.ProcessPayOsWebhookAsync(request with { ExternalEventId = "matched" }, default);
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
        var result = await fixture.Payments.ProcessPayOsWebhookAsync(request, default);
        Assert.Equal("RECONCILIATION_REQUIRED", result.Outcome);
        Assert.Equal(reason, result.MismatchReason);
        fixture.Db.ChangeTracker.Clear();
        var replay = await fixture.Payments.ProcessPayOsWebhookAsync(request, default);
        Assert.True(replay.Duplicate);
        Assert.Equal(result.EventId, replay.EventId);
        Assert.Equal(result.EventId, Assert.Single((await fixture.Payments.GetReconciliationsAsync(null, 1, 25, default)).Items).EventId);
        var expectedPaymentStatus = fault == "removed-lines" ? PaymentStatus.CANCELLED : PaymentStatus.PENDING;
        Assert.Equal(expectedPaymentStatus, (await fixture.Db.Payments.FindAsync(pending.Id))!.Status);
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
        var result = await fixture.Payments.ProcessPayOsWebhookAsync(new("memo", true, "00", 123, 100, $" {memo} ", "0123456789", "BANK-REF", "missing-link", null), default);
        Assert.Equal("REFERENCE_NOT_FOUND", result.MismatchReason);
        var item = Assert.Single((await fixture.Payments.GetReconciliationsAsync(null, 1, 25, default)).Items);
        Assert.Null(item.PaymentId);
        Assert.Equal(memo[..500], item.TransferContent);
        Assert.Equal(123L, item.PayOsOrderCode);
        Assert.Equal("missing-link", item.PayOsPaymentLinkId);
        Assert.Equal("BANK-REF", item.BankReference);
    }

    [Fact]
    public async Task Queue_can_reach_older_pending_events_beyond_first_two_hundred()
    {
        await using var fixture = await PaymentFixture.CreateAsync();
        var now = fixture.Clock.GetUtcNow().UtcDateTime;
        fixture.Db.PaymentWebhookEvents.AddRange(Enumerable.Range(0, 403).Select(index => new PaymentWebhookEventModel
        {
            Provider = "payos", ExternalEventId = $"queue-{index}", ReceivedAt = now.AddSeconds(index),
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
        var mismatch = await fixture.Payments.ProcessPayOsWebhookAsync(Event(pending) with { Amount = pending.Amount + 1 }, default);
        await Assert.ThrowsAsync<BadRequestException>(() => fixture.Payments.ResolveReconciliationAsync(mismatch.EventId, new(PaymentReconciliationAction.APPROVE_AND_SETTLE, reason), default));
        Assert.Equal(PaymentReconciliationStatus.PENDING, (await fixture.Db.PaymentWebhookEvents.SingleAsync()).ReconciliationStatus);
        Assert.DoesNotContain(await fixture.Db.AuditLogs.ToListAsync(), item => item.Action == "PAYMENT_RECONCILIATION_RESOLVED");
    }

    private static PayOsWebhookDataInput Event(PaymentDetailResponse payment) => new("bank-event-001", true, "00",
        payment.PayOsOrderCode!.Value, payment.Amount, "Book payment", "0123456789", "BANK-REF-001", payment.PayOsPaymentLinkId, null);
}
