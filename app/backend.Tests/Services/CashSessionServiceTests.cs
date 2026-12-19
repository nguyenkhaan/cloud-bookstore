using System.Text.Json;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.CashSessionDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using backend.src.Services.ApprovalServices;
using backend.src.Services.ReportServices;
using backend.src.Dto.ReportDto;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public sealed class CashSessionServiceTests : IAsyncLifetime
{
    private readonly AppDbContext db = new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase($"cash-session-{Guid.NewGuid()}").Options);
    private readonly Guid cashier = Guid.NewGuid();
    private readonly Guid admin = Guid.NewGuid();
    private static readonly DateTimeOffset FixedNow = new(2026, 12, 20, 12, 30, 0, TimeSpan.Zero);
    private CashSessionService Service => new(db, new AuditLogService(db), new FrozenClock());
    private AuditLogContext Cashier => new(cashier, null);
    private AuditLogContext Admin => new(admin, null);

    public async Task InitializeAsync()
    {
        var role = new RoleModel { RoleName = RoleName.CASHIER };
        db.Roles.Add(role);
        db.Employees.AddRange(Employee(cashier, role), Employee(admin, role));
        await db.SaveChangesAsync();
    }

    public Task DisposeAsync() => db.DisposeAsync().AsTask();

    [Fact]
    public async Task Open_assigns_code_utc_time_balance_and_audit_and_current_returns_active_session()
    {
        var opened = await Open();
        Assert.StartsWith("CS-", opened.SessionCode);
        Assert.Equal(FixedNow.UtcDateTime, opened.OpenedAt);
        Assert.Equal(DateTimeKind.Utc, opened.OpenedAt.Kind);
        Assert.Equal(cashier, opened.OpenedBy);
        Assert.Equal(100_000, opened.TheoreticalBalance);
        Assert.Equal(CashSessionStatus.OPEN, opened.Status);
        await AssertAudit("CASH_SESSION_OPEN", opened.Id);
        var current = await Service.GetCurrentAsync();
        Assert.True(current.HasActiveSession);
        Assert.Equal(opened.Id, current.Session?.Id);
        Assert.Null(current.LastClosedSession);
    }

    [Fact]
    public async Task Open_rejects_negative_balance_and_missing_actor()
    {
        await Assert.ThrowsAsync<BadRequestException>(() => Service.OpenAsync(new(-1), Cashier));
        await Assert.ThrowsAsync<UnauthorizedException>(() => Service.OpenAsync(new(0), new(null, null)));
        await Assert.ThrowsAsync<UnauthorizedException>(() => Service.OpenAsync(new(0), new(Guid.Empty, null)));
        Assert.Empty(db.CashSessions);
    }

    [Theory]
    [InlineData(CashSessionStatus.OPEN)]
    [InlineData(CashSessionStatus.PENDING_VARIANCE_APPROVAL)]
    public async Task Open_rejects_an_existing_non_closed_session(CashSessionStatus status)
    {
        var opened = await Open();
        (await db.CashSessions.FindAsync(opened.Id))!.Status = status;
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<ConflictException>(() => Open());
        Assert.Single(db.CashSessions);
    }

    [Fact]
    public async Task Current_returns_no_active_and_latest_closed_session_and_unknown_detail_is_404()
    {
        var empty = await Service.GetCurrentAsync();
        Assert.False(empty.HasActiveSession);
        Assert.Null(empty.Session);
        Assert.Null(empty.LastClosedSession);
        var opened = await Open();
        await Service.CloseAsync(opened.Id, new(100_000), Cashier);
        var current = await Service.GetCurrentAsync();
        Assert.False(current.HasActiveSession);
        Assert.Null(current.Session);
        Assert.Equal(opened.Id, current.LastClosedSession?.Id);
        await Assert.ThrowsAsync<NotFoundException>(() => Service.GetByIdAsync(Guid.NewGuid()));
    }

    [Fact]
    public async Task Balance_excludes_bank_failed_pending_rejected_and_post_close_entries()
    {
        var opened = await Open();
        Payment(opened.Id, 50_000);
        Payment(opened.Id, 20_000, PaymentDirection.OUT);
        Payment(opened.Id, 900_000, method: PaymentMethod.BANK_TRANSFER);
        foreach (var status in Enum.GetValues<PaymentStatus>().Where(status => status != PaymentStatus.SUCCEEDED))
            Payment(opened.Id, 900_000, status: status);
        Adjustment(opened.Id, 10_000, CashAdjustmentStatus.APPROVED);
        Adjustment(opened.Id, 3_000, CashAdjustmentStatus.APPROVED, CashAdjustmentDirection.OUT);
        Adjustment(opened.Id, 800_000, CashAdjustmentStatus.PENDING_APPROVAL);
        Adjustment(opened.Id, 800_000, CashAdjustmentStatus.REJECTED);
        Adjustment(opened.Id, 5_000, CashAdjustmentStatus.APPROVED, postClose: true);
        Adjustment(opened.Id, 2_000, CashAdjustmentStatus.APPROVED, CashAdjustmentDirection.OUT, true);
        await db.SaveChangesAsync();
        var detail = await Service.GetByIdAsync(opened.Id);
        Assert.Equal(137_000, detail.TheoreticalBalance);
        Assert.Equal(50_000, detail.CashInTotal);
        Assert.Equal(20_000, detail.CashOutTotal);
        Assert.Equal(10_000, detail.ApprovedAdjustmentInTotal);
        Assert.Equal(3_000, detail.ApprovedAdjustmentOutTotal);
        Assert.Equal(3_000, detail.PostCloseAdjustmentNet);
        Assert.Equal(1, detail.PendingAdjustmentCount);
    }

    [Fact]
    public async Task Ledger_combines_cash_payments_and_all_adjustments_with_balance_flags_and_stable_pagination()
    {
        var opened = await Open();
        Payment(opened.Id, 30_000);
        Payment(opened.Id, 2_000, PaymentDirection.OUT);
        Payment(opened.Id, 99_000, method: PaymentMethod.BANK_TRANSFER);
        Payment(opened.Id, 99_000, status: PaymentStatus.FAILED);
        var approved = Adjustment(opened.Id, 1_000, CashAdjustmentStatus.APPROVED);
        var pending = Adjustment(opened.Id, 2_000, CashAdjustmentStatus.PENDING_APPROVAL);
        var rejected = Adjustment(opened.Id, 3_000, CashAdjustmentStatus.REJECTED);
        var post = Adjustment(opened.Id, 4_000, CashAdjustmentStatus.APPROVED, postClose: true);
        await db.SaveChangesAsync();
        var ledger = await Service.GetEntriesAsync(opened.Id);
        Assert.Equal(6, ledger.TotalItems);
        Assert.Equal(2, ledger.Items.Count(entry => entry.EntryType == "PAYMENT"));
        Assert.True(ledger.Items.Single(entry => entry.Id == approved.Id).AffectsBalance);
        foreach (var adjustmentId in new[] { pending.Id, rejected.Id, post.Id })
            Assert.False(ledger.Items.Single(entry => entry.Id == adjustmentId).AffectsBalance);
        Assert.True(ledger.Items.Single(entry => entry.Id == post.Id).IsPostClose);
        var incoming = await Service.GetEntriesAsync(opened.Id, "in", "payment");
        Assert.Single(incoming.Items);
        Assert.Equal("IN", incoming.Items[0].Direction);
        Assert.Equal("PAYMENT", incoming.Items[0].EntryType);
        var adjustments = await Service.GetEntriesAsync(opened.Id, entryType: "ADJUSTMENT");
        Assert.Equal(4, adjustments.TotalItems);
        var first = await Service.GetEntriesAsync(opened.Id, pageSize: 2);
        var second = await Service.GetEntriesAsync(opened.Id, page: 2, pageSize: 2);
        Assert.Equal(6, second.TotalItems);
        Assert.Equal(2, second.Page);
        Assert.Equal(2, second.Items.Count);
        Assert.Empty(first.Items.Select(entry => entry.Id).Intersect(second.Items.Select(entry => entry.Id)));
    }

    [Theory]
    [InlineData("SIDEWAYS", null)]
    [InlineData(null, "OTHER")]
    public async Task Ledger_rejects_invalid_filters(string? direction, string? entryType)
    {
        var opened = await Open();
        await Assert.ThrowsAsync<BadRequestException>(() => Service.GetEntriesAsync(opened.Id, direction, entryType));
    }

    [Fact]
    public async Task Ledger_unknown_session_is_404() =>
        await Assert.ThrowsAsync<NotFoundException>(() => Service.GetEntriesAsync(Guid.NewGuid()));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Exact_close_accepts_empty_explanation_and_records_closed_time_and_audit(string? note)
    {
        var opened = await Open();
        var closed = await Service.CloseAsync(opened.Id, new(100_000, note, [new(100_000, 1)]), Cashier);
        Assert.Equal(CashSessionStatus.CLOSED, closed.Status);
        Assert.Equal(FixedNow.UtcDateTime, closed.ClosedAt);
        Assert.Equal(100_000, closed.ClosingExpected);
        Assert.Equal(100_000, closed.ClosingCounted);
        Assert.Equal(0, closed.VarianceAmount);
        Assert.Null(closed.VarianceNote);
        await AssertAudit("CASH_SESSION_CLOSE", opened.Id);
        await Assert.ThrowsAsync<ConflictException>(() => Service.CloseAsync(opened.Id, new(100_000), Cashier));
    }

    [Fact]
    public async Task Close_rejects_denomination_mismatch_and_negative_count()
    {
        var opened = await Open();
        await Assert.ThrowsAsync<BadRequestException>(() => Service.CloseAsync(opened.Id, new(100_000, null, [new(50_000, 1)]), Cashier));
        await Assert.ThrowsAsync<BadRequestException>(() => Service.CloseAsync(opened.Id, new(-1), Cashier));
        Assert.Equal(CashSessionStatus.OPEN, (await Service.GetByIdAsync(opened.Id)).Status);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Variance_requires_nonblank_explanation(string? note)
    {
        var opened = await Open();
        await Assert.ThrowsAsync<BadRequestException>(() => Service.CloseAsync(opened.Id, new(90_000, note), Cashier));
    }

    [Fact]
    public async Task Variance_close_stays_pending_without_closed_time_and_blocks_open_and_adjustment()
    {
        var opened = await Open();
        var pending = await Service.CloseAsync(opened.Id, new(90_000, " Counted shortage "), Cashier);
        Assert.Equal(CashSessionStatus.PENDING_VARIANCE_APPROVAL, pending.Status);
        Assert.Null(pending.ClosedAt);
        Assert.Equal(-10_000, pending.VarianceAmount);
        Assert.Equal("Counted shortage", pending.VarianceNote);
        await AssertAudit("CASH_SESSION_CLOSE_PENDING_VARIANCE", opened.Id);
        await Assert.ThrowsAsync<ConflictException>(() => Open());
        await Assert.ThrowsAsync<ConflictException>(() => Propose(opened.Id));
    }

    [Fact]
    public async Task Pending_adjustment_blocks_close()
    {
        var opened = await Open();
        await Propose(opened.Id);
        await Assert.ThrowsAsync<ConflictException>(() => Service.CloseAsync(opened.Id, new(100_000), Cashier));
    }

    [Theory]
    [InlineData(CashAdjustmentDirection.IN, 200_000)]
    [InlineData(CashAdjustmentDirection.OUT, 100_000)]
    public async Task Proposals_are_pending_audited_and_do_not_change_balance(CashAdjustmentDirection direction, long amount)
    {
        var opened = await Open();
        var adjustment = await Propose(opened.Id, direction, amount);
        Assert.Equal(CashAdjustmentStatus.PENDING_APPROVAL, adjustment.Status);
        Assert.False(adjustment.IsPostClose);
        Assert.StartsWith("CA-", adjustment.AdjustmentNo);
        Assert.Equal(cashier, adjustment.RequestedBy);
        Assert.Equal(FixedNow.UtcDateTime, adjustment.RequestedAt);
        Assert.Equal(100_000, (await Service.GetByIdAsync(opened.Id)).TheoreticalBalance);
        await AssertAudit("CASH_ADJUSTMENT_PROPOSED", adjustment.Id);
    }

    [Fact]
    public async Task Outgoing_proposal_exceeding_balance_is_409_oq008()
    {
        var opened = await Open();
        var error = await Assert.ThrowsAsync<ConflictException>(() => Propose(opened.Id, CashAdjustmentDirection.OUT, 100_001));
        Assert.Contains("vượt quá", error.Message);
        Assert.Empty(db.CashSessionAdjustments);
    }

    [Fact]
    public async Task Idempotent_replay_returns_same_id_but_mismatched_payload_conflicts()
    {
        var opened = await Open();
        var request = new CreateCashAdjustmentRequest(CashAdjustmentDirection.IN, 1000, "Top up", "same-request");
        var first = await Service.CreateAdjustmentAsync(opened.Id, request, Cashier);
        var second = await Service.CreateAdjustmentAsync(opened.Id, request, Cashier);
        Assert.Equal(first.Id, second.Id);
        Assert.Single(db.CashSessionAdjustments);
        Assert.Single(db.AuditLogs.Where(log => log.Action == "CASH_ADJUSTMENT_PROPOSED"));
        await Assert.ThrowsAsync<ConflictException>(() => Service.CreateAdjustmentAsync(opened.Id, request with { Amount = 2000 }, Cashier));
    }

    [Theory]
    [InlineData(0, "reason")]
    [InlineData(-1, "reason")]
    [InlineData(1, "")]
    [InlineData(1, "   ")]
    public async Task Proposal_rejects_nonpositive_amount_and_blank_reason(long amount, string reason)
    {
        var opened = await Open();
        await Assert.ThrowsAsync<BadRequestException>(() => Service.CreateAdjustmentAsync(opened.Id, new(CashAdjustmentDirection.IN, amount, reason), Cashier));
    }

    [Theory]
    [InlineData(false, CashAdjustmentStatus.APPROVED, 110_000, 0)]
    [InlineData(false, CashAdjustmentStatus.REJECTED, 100_000, 0)]
    [InlineData(true, CashAdjustmentStatus.APPROVED, 100_000, 10_000)]
    [InlineData(true, CashAdjustmentStatus.REJECTED, 100_000, 0)]
    public async Task Decision_updates_only_appropriate_balance_and_preserves_closed_snapshot(bool postClose, CashAdjustmentStatus decision, long expectedBalance, long expectedPostNet)
    {
        var opened = await Open();
        if (postClose) await Service.CloseAsync(opened.Id, new(100_000), Cashier);
        var proposal = await Propose(opened.Id);
        Assert.Equal(postClose, proposal.IsPostClose);
        var result = await Service.DecideAdjustmentAsync(opened.Id, proposal.Id, new(decision, "Reviewed receipt"), true, Admin);
        Assert.Equal(decision, result.Status);
        Assert.Equal(admin, result.ReviewedBy);
        Assert.Equal(FixedNow.UtcDateTime, result.ReviewedAt);
        var detail = await Service.GetByIdAsync(opened.Id);
        Assert.Equal(expectedBalance, detail.TheoreticalBalance);
        Assert.Equal(expectedPostNet, detail.PostCloseAdjustmentNet);
        if (postClose)
        {
            Assert.Equal(100_000, detail.ClosingExpected);
            Assert.Equal(100_000, detail.ClosingCounted);
        }
        await AssertAudit($"CASH_ADJUSTMENT_{decision}", proposal.Id);
        await Assert.ThrowsAsync<ConflictException>(() => Service.DecideAdjustmentAsync(opened.Id, proposal.Id, new(decision, "Again"), true, Admin));
    }

    [Fact]
    public async Task Adjustment_approval_rechecks_balance_after_intervening_payout()
    {
        var opened = await Open();
        var proposal = await Propose(opened.Id, CashAdjustmentDirection.OUT, 80_000);
        Payment(opened.Id, 50_000, PaymentDirection.OUT);
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<ConflictException>(() => Service.DecideAdjustmentAsync(opened.Id, proposal.Id, new(CashAdjustmentStatus.APPROVED, "Reviewed"), true, Admin));
        Assert.Equal(CashAdjustmentStatus.PENDING_APPROVAL, (await db.CashSessionAdjustments.FindAsync(proposal.Id))!.Status);
    }

    [Fact]
    public async Task Adjustment_decisions_enforce_sod_role_note_and_decision_validation()
    {
        var opened = await Open();
        var proposal = await Propose(opened.Id);
        var decision = new CashAdjustmentDecisionRequest(CashAdjustmentStatus.APPROVED, "Reviewed");
        await Assert.ThrowsAsync<ForbiddenException>(() => Service.DecideAdjustmentAsync(opened.Id, proposal.Id, decision, true, Cashier));
        await Assert.ThrowsAsync<ForbiddenException>(() => Service.DecideAdjustmentAsync(opened.Id, proposal.Id, decision, false, Admin));
        await Assert.ThrowsAsync<BadRequestException>(() => Service.DecideAdjustmentAsync(opened.Id, proposal.Id, decision with { Note = "   " }, true, Admin));
        await Assert.ThrowsAsync<BadRequestException>(() => Service.DecideAdjustmentAsync(opened.Id, proposal.Id, decision with { Decision = CashAdjustmentStatus.PENDING_APPROVAL }, true, Admin));
    }

    [Fact]
    public async Task Approving_variance_closes_session_and_unlocks_open_and_audits()
    {
        var opened = await Open();
        await Service.CloseAsync(opened.Id, new(90_000, "Shortage"), Cashier);
        var closed = await Service.DecideVarianceAsync(opened.Id, new(CashVarianceDecision.APPROVED, "Verified"), true, Admin);
        Assert.Equal(CashSessionStatus.CLOSED, closed.Status);
        Assert.Equal(FixedNow.UtcDateTime, closed.ClosedAt);
        Assert.Equal(CashVarianceDecision.APPROVED, closed.VarianceDecision);
        Assert.Equal(admin, closed.VarianceApprovedBy);
        await AssertAudit("CASH_SESSION_VARIANCE_APPROVED", opened.Id);
        Assert.Equal(CashSessionStatus.OPEN, (await Open()).Status);
    }

    [Fact]
    public async Task Rejecting_variance_reopens_clears_snapshot_and_preserves_rejected_values_in_audit_before()
    {
        var opened = await Open();
        await Service.CloseAsync(opened.Id, new(90_000, "Shortage"), Cashier);
        var reopened = await Service.DecideVarianceAsync(opened.Id, new(CashVarianceDecision.REJECTED, "Recount"), true, Admin);
        Assert.Equal(CashSessionStatus.OPEN, reopened.Status);
        Assert.Null(reopened.ClosingExpected);
        Assert.Null(reopened.ClosingCounted);
        Assert.Null(reopened.ClosedAt);
        Assert.Null(reopened.ClosedBy);
        Assert.Null(reopened.VarianceSubmittedAt);
        var audit = await AssertAudit("CASH_SESSION_VARIANCE_REJECTED", opened.Id);
        using var before = JsonDocument.Parse(audit.BeforeData!);
        Assert.Equal(100_000, before.RootElement.GetProperty("ClosingExpected").GetInt64());
        Assert.Equal(90_000, before.RootElement.GetProperty("ClosingCounted").GetInt64());
        Assert.Equal("Shortage", before.RootElement.GetProperty("VarianceNote").GetString());
        Assert.Equal(cashier, before.RootElement.GetProperty("ClosedBy").GetGuid());
    }

    [Fact]
    public async Task Variance_decisions_enforce_pending_sod_role_and_note()
    {
        var opened = await Open();
        var request = new CashVarianceApprovalRequest(CashVarianceDecision.APPROVED, "Reviewed");
        await Assert.ThrowsAsync<ConflictException>(() => Service.DecideVarianceAsync(opened.Id, request, true, Admin));
        await Service.CloseAsync(opened.Id, new(90_000, "Shortage"), Cashier);
        await Assert.ThrowsAsync<ForbiddenException>(() => Service.DecideVarianceAsync(opened.Id, request, true, Cashier));
        await Assert.ThrowsAsync<ForbiddenException>(() => Service.DecideVarianceAsync(opened.Id, request, false, Admin));
        await Assert.ThrowsAsync<BadRequestException>(() => Service.DecideVarianceAsync(opened.Id, request with { Note = " " }, true, Admin));
        await Assert.ThrowsAsync<BadRequestException>(() => Service.DecideVarianceAsync(opened.Id, request with { Decision = (CashVarianceDecision)999 }, true, Admin));
    }

    [Fact]
    public async Task Approval_overview_counts_cash_variance_and_adjustments_and_audit_resolves_both_entity_labels()
    {
        var opened = await Open();
        var proposal = await Propose(opened.Id);
        (await db.CashSessions.FindAsync(opened.Id))!.Status = CashSessionStatus.PENDING_VARIANCE_APPROVAL;
        await db.SaveChangesAsync();
        var stats = await new ApprovalsOverviewService(db).GetOverviewStatsAsync();
        Assert.Equal(2, stats.CashSessionPending);
        Assert.Equal(2, stats.PendingCount);
        Assert.Equal(2, stats.TotalCount);
        var logs = await new AuditLogService(db).SearchPagedAsync(new());
        Assert.Equal(opened.SessionCode, logs.Items.Single(log => log.EntityId == opened.Id).EntityLabel);
        Assert.Equal(proposal.AdjustmentNo, logs.Items.Single(log => log.EntityId == proposal.Id).EntityLabel);
    }

    [Fact]
    public async Task Overview_and_deposit_reconciliation_include_approved_in_session_adjustments()
    {
        var opened = await Open();
        var proposal = await Propose(opened.Id, amount: 50_000);
        await Service.DecideAdjustmentAsync(opened.Id, proposal.Id, new(CashAdjustmentStatus.APPROVED, "Verified"), true, Admin);
        var reports = new ReportsService(db, new FrozenClock());
        var overview = await reports.GetOverviewAsync(new DateOnly(2026, 12, 20), "week", null, false);
        var deposits = await reports.GetDepositReconciliationAsync(new DepositReconciliationQuery(new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 20)));
        Assert.Equal(150_000, overview.CashDrawerBalance);
        Assert.Equal(150_000, deposits.SuggestedCashActualBalance);
    }

    private Task<CashSessionDetailResponse> Open() => Service.OpenAsync(new(100_000), Cashier);

    private Task<CashSessionAdjustmentResponse> Propose(Guid sessionId, CashAdjustmentDirection direction = CashAdjustmentDirection.IN, long amount = 10_000) =>
        Service.CreateAdjustmentAsync(sessionId, new(direction, amount, "Cash drawer receipt"), Cashier);

    private async Task<AuditLogModel> AssertAudit(string action, Guid entityId)
    {
        var audit = await db.AuditLogs.SingleAsync(log => log.Action == action && log.EntityId == entityId);
        Assert.NotNull(audit.ActorId);
        Assert.False(string.IsNullOrWhiteSpace(audit.Reason));
        return audit;
    }

    private PaymentModel Payment(Guid sessionId, long amount, PaymentDirection direction = PaymentDirection.IN,
        PaymentMethod method = PaymentMethod.CASH, PaymentStatus status = PaymentStatus.SUCCEEDED)
    {
        var payment = new PaymentModel { PaymentNo = $"P-{Guid.NewGuid():N}"[..20], IdempotencyKey = Guid.NewGuid().ToString(),
            CashSessionId = sessionId, CreatedBy = cashier, Amount = amount, Direction = direction,
            Method = method, PaymentType = PaymentType.SALE, Status = status };
        db.Payments.Add(payment);
        return payment;
    }

    private CashSessionAdjustmentModel Adjustment(Guid sessionId, long amount, CashAdjustmentStatus status,
        CashAdjustmentDirection direction = CashAdjustmentDirection.IN, bool postClose = false)
    {
        var adjustment = new CashSessionAdjustmentModel { CashSessionId = sessionId, AdjustmentNo = $"CA-{Guid.NewGuid():N}"[..23],
            RequestedBy = cashier, Direction = direction, Amount = amount, Reason = "Seed receipt", Status = status, IsPostClose = postClose };
        db.CashSessionAdjustments.Add(adjustment);
        return adjustment;
    }

    private static EmployeeModel Employee(Guid id, RoleModel role) => new() { Id = id, Email = $"{id:N}@test.io", FullName = "Cash Test Employee",
        Phone = "0900000000", Password = "hash", Role = role, RoleId = role.Id, Status = EmployeeStatus.ACTIVE };

    private sealed class FrozenClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => FixedNow;
    }
}
