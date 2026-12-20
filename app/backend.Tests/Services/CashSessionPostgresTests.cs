using System.Data.Common;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.CashSessionDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Npgsql;
using Xunit;

namespace backend.Tests.Services;

public sealed class CashSessionPostgresTests : IAsyncLifetime
{
    private readonly DbContextOptions<AppDbContext>? options;
    private readonly Guid cashier = Guid.NewGuid();
    private readonly Guid admin = Guid.NewGuid();
    private AuditLogContext Cashier => new(cashier, null);
    private AuditLogContext Admin => new(admin, null);

    public CashSessionPostgresTests()
    {
        var connection = Environment.GetEnvironmentVariable("CLOUDBOOK_AUTH_TEST_POSTGRES");
        if (!string.IsNullOrWhiteSpace(connection))
        {
            var builder = new NpgsqlConnectionStringBuilder(connection) { Database = $"cash_tests_{Guid.NewGuid():N}", Pooling = false };
            options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(builder.ConnectionString).Options;
        }
    }

    public async Task InitializeAsync()
    {
        if (options is null) return;
        await using var db = Db();
        await db.Database.MigrateAsync();
        var role = new RoleModel { RoleName = RoleName.CASHIER };
        db.Roles.Add(role);
        db.Employees.AddRange(Employee(cashier, role), Employee(admin, role));
        await db.SaveChangesAsync();
    }

    public async Task DisposeAsync()
    {
        if (options is null) return;
        await using var db = Db();
        await db.Database.EnsureDeletedAsync();
    }

    [PostgresFact]
    public async Task Unique_index_rejects_duplicate_open_and_pending_sessions_and_service_returns_conflict()
    {
        await using var db = Db();
        var service = Service(db);
        var opened = await service.OpenAsync(new(100_000), Cashier);
        await using (var competing = Db())
        {
            competing.CashSessions.Add(new() { OpenedBy = cashier, OpeningBalance = 0 });
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => competing.SaveChangesAsync());
            var postgres = Assert.IsType<PostgresException>(error.InnerException);
            Assert.Equal(PostgresErrorCodes.UniqueViolation, postgres.SqlState);
            Assert.Equal("uq_cash_single_open", postgres.ConstraintName);
        }
        await Assert.ThrowsAsync<ConflictException>(() => service.OpenAsync(new(0), Cashier));
        await service.CloseAsync(opened.Id, new(90_000, "Shortage"), Cashier);
        await Assert.ThrowsAsync<ConflictException>(() => service.OpenAsync(new(0), Cashier));
        await using var pendingCompetitor = Db();
        pendingCompetitor.CashSessions.Add(new() { OpenedBy = cashier });
        var pendingError = await Assert.ThrowsAsync<DbUpdateException>(() => pendingCompetitor.SaveChangesAsync());
        Assert.Equal("uq_cash_single_open", Assert.IsType<PostgresException>(pendingError.InnerException).ConstraintName);
    }

    [PostgresFact]
    public async Task Concurrent_open_requests_allow_exactly_one_winner()
    {
        await using var first = Db();
        await using var second = Db();
        async Task<bool> Attempt(AppDbContext db)
        {
            try { await Service(db).OpenAsync(new(0), Cashier); return true; }
            catch (ConflictException) { return false; }
        }
        var outcomes = await Task.WhenAll(Attempt(first), Attempt(second));
        Assert.Single(outcomes, succeeded => succeeded);
        await using var verification = Db();
        Assert.Equal(1, await verification.CashSessions.CountAsync());
    }

    [PostgresFact]
    public async Task For_update_executes_in_close_create_adjustment_adjustment_decision_and_both_variance_decisions()
    {
        await using var db = Db();
        var service = Service(db);
        var opened = await service.OpenAsync(new(100_000), Cashier);
        var proposal = await service.CreateAdjustmentAsync(opened.Id, new(CashAdjustmentDirection.IN, 10_000, "Receipt"), Cashier);
        await service.DecideAdjustmentAsync(opened.Id, proposal.Id, new(CashAdjustmentStatus.APPROVED, "Verified"), true, Admin);
        await service.CloseAsync(opened.Id, new(100_000, "Shortage"), Cashier);
        var reopened = await service.DecideVarianceAsync(opened.Id, new(CashVarianceDecision.REJECTED, "Recount"), true, Admin);
        Assert.Equal(CashSessionStatus.OPEN, reopened.Status);
        await service.CloseAsync(opened.Id, new(100_000, "Confirmed shortage"), Cashier);
        var closed = await service.DecideVarianceAsync(opened.Id, new(CashVarianceDecision.APPROVED, "Accepted"), true, Admin);
        Assert.Equal(CashSessionStatus.CLOSED, closed.Status);
        Assert.NotNull(closed.ClosedAt);
        db.ChangeTracker.Clear();
        Assert.Equal(CashSessionStatus.CLOSED, (await service.GetByIdAsync(opened.Id)).Status);
    }

    [PostgresFact]
    public async Task Closing_lock_serializes_a_concurrent_adjustment_without_changing_the_snapshot()
    {
        await using var setup = Db();
        var opened = await Service(setup).OpenAsync(new(100_000), Cashier);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        var gate = new CloseLockGate();
        await using var closer = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>(options!).AddInterceptors(gate).Options);
        await using var writer = Db();
        await writer.Database.OpenConnectionAsync(timeout.Token);
        var writerPid = ((NpgsqlConnection)writer.Database.GetDbConnection()).ProcessID;
        var close = Service(closer).CloseAsync(opened.Id, new(100_000), Cashier, timeout.Token);
        Task<CashSessionAdjustmentResponse>? write = null;
        try
        {
            await gate.LockAcquired.Task.WaitAsync(timeout.Token);
            write = Service(writer).CreateAdjustmentAsync(opened.Id, new(CashAdjustmentDirection.IN, 10_000, "Receipt"), Cashier, timeout.Token);
            while (!await setup.Database.SqlQuery<bool>($"SELECT cardinality(pg_blocking_pids({writerPid})) > 0 AS \"Value\"").SingleAsync(timeout.Token))
            {
                Assert.False(write.IsCompleted, "The writer finished without waiting for the close transaction.");
                await Task.Delay(20, timeout.Token);
            }
        }
        finally
        {
            gate.Release.TrySetResult();
            await Task.WhenAll(close, write ?? Task.CompletedTask);
        }

        var proposal = await write!;
        Assert.True(proposal.IsPostClose);
        await Service(writer).DecideAdjustmentAsync(opened.Id, proposal.Id, new(CashAdjustmentStatus.APPROVED, "Verified"), true, Admin);
        var snapshot = await Service(setup).GetByIdAsync(opened.Id);
        Assert.Equal(CashSessionStatus.CLOSED, snapshot.Status);
        Assert.Equal(100_000, snapshot.ClosingExpected);
        Assert.Equal(100_000, snapshot.ClosingCounted);
        Assert.Equal(100_000, snapshot.TheoreticalBalance);
        Assert.Equal(10_000, snapshot.PostCloseAdjustmentNet);
    }

    [PostgresFact]
    public async Task Ledger_runs_filtered_pagination_against_real_postgres()
    {
        await using var db = Db();
        var service = Service(db);
        var opened = await service.OpenAsync(new(100_000), Cashier);
        var occurredAt = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var paymentIds = new List<Guid>();
        for (var index = 0; index < 8; index++)
        {
            var paymentId = Guid.NewGuid();
            paymentIds.Add(paymentId);
            db.Payments.Add(new() { Id = paymentId, CashSessionId = opened.Id, CreatedBy = cashier, Amount = 1_000,
                Direction = index % 2 == 0 ? PaymentDirection.IN : PaymentDirection.OUT, CreatedAt = occurredAt,
                Method = PaymentMethod.CASH, Status = PaymentStatus.SUCCEEDED, PaymentType = PaymentType.SALE,
                PaymentNo = $"P-{index}", IdempotencyKey = $"pay-{index}" });
        }
        db.Payments.Add(new() { CashSessionId = opened.Id, CreatedBy = cashier, Amount = 9_000, Direction = PaymentDirection.IN,
            Method = PaymentMethod.BANK_TRANSFER, Status = PaymentStatus.SUCCEEDED, PaymentType = PaymentType.SALE,
            PaymentNo = "P-BANK", IdempotencyKey = "bank" });
        await db.SaveChangesAsync();
        var adjustmentIn = await service.CreateAdjustmentAsync(opened.Id, new(CashAdjustmentDirection.IN, 2_000, "Receipt"), Cashier);
        var adjustmentOut = await service.CreateAdjustmentAsync(opened.Id, new(CashAdjustmentDirection.OUT, 3_000, "Receipt"), Cashier);
        await db.CashSessionAdjustments.ExecuteUpdateAsync(updates => updates.SetProperty(item => item.RequestedAt, occurredAt));
        var expected = paymentIds.Append(adjustmentIn.Id).Append(adjustmentOut.Id).OrderDescending().ToArray();
        for (var page = 1; page <= 5; page++)
        {
            var result = await service.GetEntriesAsync(opened.Id, page: page, pageSize: 3);
            Assert.Equal(10, result.TotalItems);
            Assert.Equal(expected.Skip((page - 1) * 3).Take(3), result.Items.Select(item => item.Id));
        }
        var second = await service.GetEntriesAsync(opened.Id, "IN", page: 2, pageSize: 2);
        Assert.Equal(5, second.TotalItems);
        Assert.All(second.Items, item => Assert.Equal("IN", item.Direction));
        var payments = await service.GetEntriesAsync(opened.Id, "OUT", "PAYMENT", page: 2, pageSize: 2);
        Assert.Equal(4, payments.TotalItems);
        Assert.Equal(paymentIds.Where((_, index) => index % 2 == 1).OrderDescending().Skip(2), payments.Items.Select(item => item.Id));
        Assert.All(payments.Items, item => Assert.Equal("PAYMENT", item.EntryType));
        var adjustments = await service.GetEntriesAsync(opened.Id, "OUT", "ADJUSTMENT");
        Assert.Single(adjustments.Items);
        Assert.False(adjustments.Items[0].AffectsBalance);
    }

    [PostgresFact]
    public async Task Adjustment_sequence_allocates_sequential_numbers_and_idempotent_replay_keeps_number()
    {
        await using var db = Db();
        var service = Service(db);
        var opened = await service.OpenAsync(new(0), Cashier);
        var request = new CreateCashAdjustmentRequest(CashAdjustmentDirection.IN, 1000, "Receipt", "unique-receipt");
        var first = await service.CreateAdjustmentAsync(opened.Id, request, Cashier);
        var replay = await service.CreateAdjustmentAsync(opened.Id, request, Cashier);
        var second = await service.CreateAdjustmentAsync(opened.Id, request with { IdempotencyKey = "another-receipt" }, Cashier);
        Assert.Equal("CA-00000001", first.AdjustmentNo);
        Assert.Equal(first.Id, replay.Id);
        Assert.Equal("CA-00000002", second.AdjustmentNo);
    }

    private AppDbContext Db() => new(options!);

    private sealed class CloseLockGate : DbCommandInterceptor
    {
        public TaskCompletionSource LockAcquired { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Release { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(DbCommand command, CommandExecutedEventData eventData,
            DbDataReader result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("FOR UPDATE", StringComparison.Ordinal))
            {
                LockAcquired.TrySetResult();
                await Release.Task.WaitAsync(cancellationToken);
            }
            return result;
        }
    }

    private static CashSessionService Service(AppDbContext db) => new(db, new AuditLogService(db), TimeProvider.System);
    private static EmployeeModel Employee(Guid id, RoleModel role) => new() { Id = id, Role = role, RoleId = role.Id,
        Email = $"{id:N}@test.io", FullName = "Postgres Cashier", Phone = "0900000000", Password = "hash", Status = EmployeeStatus.ACTIVE };

    private sealed class PostgresFactAttribute : FactAttribute
    {
        public PostgresFactAttribute()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("CLOUDBOOK_AUTH_TEST_POSTGRES")))
                Skip = "Set CLOUDBOOK_AUTH_TEST_POSTGRES to execute disposable PostgreSQL integration tests.";
        }
    }
}
