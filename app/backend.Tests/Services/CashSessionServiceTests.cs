using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.CashSessionDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public sealed class CashSessionServiceTests
{
    private static AppDbContext Db() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase($"cash-session-{Guid.NewGuid()}").Options);

    [Fact]
    public async Task Current_balance_includes_only_successful_cash_and_approved_in_session_adjustments()
    {
        await using var db = Db();
        var employee = new EmployeeModel { Id = Guid.NewGuid(), Email = "cash@test.io", FullName = "Cashier", Phone = "0900000000", Password = "hash", Status = EmployeeStatus.ACTIVE };
        var session = new CashSessionModel { Id = Guid.NewGuid(), OpenedBy = employee.Id, OpeningBalance = 100_000, Status = CashSessionStatus.OPEN };
        db.Employees.Add(employee);
        db.CashSessions.Add(session);
        db.Payments.AddRange(
            new PaymentModel { PaymentNo = "P1", IdempotencyKey = "P1", CashSessionId = session.Id, CreatedBy = employee.Id, Amount = 50_000, Direction = PaymentDirection.IN, Method = PaymentMethod.CASH, PaymentType = PaymentType.SALE, Status = PaymentStatus.SUCCEEDED },
            new PaymentModel { PaymentNo = "P2", IdempotencyKey = "P2", CashSessionId = session.Id, CreatedBy = employee.Id, Amount = 20_000, Direction = PaymentDirection.OUT, Method = PaymentMethod.CASH, PaymentType = PaymentType.BUYBACK, Status = PaymentStatus.SUCCEEDED },
            new PaymentModel { PaymentNo = "P3", IdempotencyKey = "P3", CashSessionId = session.Id, CreatedBy = employee.Id, Amount = 100_000, Direction = PaymentDirection.IN, Method = PaymentMethod.BANK_TRANSFER, PaymentType = PaymentType.SALE, Status = PaymentStatus.SUCCEEDED },
            new PaymentModel { PaymentNo = "P4", IdempotencyKey = "P4", CashSessionId = session.Id, CreatedBy = employee.Id, Amount = 100_000, Direction = PaymentDirection.IN, Method = PaymentMethod.CASH, PaymentType = PaymentType.SALE, Status = PaymentStatus.PENDING });
        db.CashSessionAdjustments.Add(new CashSessionAdjustmentModel { CashSessionId = session.Id, AdjustmentNo = "CA-00000001", RequestedBy = employee.Id, Direction = CashAdjustmentDirection.IN, Amount = 10_000, Reason = "Top up", Status = CashAdjustmentStatus.APPROVED });
        db.CashSessionAdjustments.Add(new CashSessionAdjustmentModel { CashSessionId = session.Id, AdjustmentNo = "CA-00000002", RequestedBy = employee.Id, Direction = CashAdjustmentDirection.OUT, Amount = 999_999, Reason = "Pending", Status = CashAdjustmentStatus.PENDING_APPROVAL });
        await db.SaveChangesAsync();

        var service = new CashSessionService(db, new AuditLogService(db), TimeProvider.System);
        var result = await service.GetByIdAsync(session.Id);

        Assert.Equal(140_000, result.TheoreticalBalance);
        Assert.Equal(50_000, result.CashInTotal);
        Assert.Equal(20_000, result.CashOutTotal);
        Assert.Equal(10_000, result.ApprovedAdjustmentInTotal);
        Assert.Equal(1, result.PendingAdjustmentCount);
    }

    [Fact]
    public async Task Opening_with_negative_balance_is_rejected()
    {
        await using var db = Db();
        var service = new CashSessionService(db, new AuditLogService(db), TimeProvider.System);
        await Assert.ThrowsAsync<BadRequestException>(() => service.OpenAsync(
            new OpenCashSessionRequest(-1), new AuditLogContext(Guid.NewGuid(), null)));
    }
}
