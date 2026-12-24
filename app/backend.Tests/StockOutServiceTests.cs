using System.Net;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.StockOutDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests;

public class StockOutServiceTests
{
    private static AppDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"stock-out-tests-{Guid.NewGuid()}")
            .Options;
        return new AppDbContext(options);
    }

    private static async Task<(Guid EmployeeId, Guid AvailableCopyId, Guid RentedCopyId)> SeedAsync(AppDbContext dbContext)
    {
        var roleId = Guid.NewGuid();
        var employeeId = Guid.NewGuid();
        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();
        var receiptLineId = Guid.NewGuid();
        var availableCopyId = Guid.NewGuid();
        var rentedCopyId = Guid.NewGuid();

        dbContext.Roles.Add(new RoleModel { Id = roleId, RoleName = RoleName.ADMIN, IsActive = true });
        dbContext.Employees.Add(new EmployeeModel
        {
            Id = employeeId,
            Email = "admin@cloud.io",
            FullName = "Admin Test",
            Password = "hash",
            Phone = "0900000001",
            RoleId = roleId,
            Status = EmployeeStatus.ACTIVE
        });
        dbContext.Titles.Add(new TitleModel { Id = titleId, Name = "Nhà giả kim", IsActive = true });
        dbContext.Editions.Add(new EditionModel
        {
            Id = editionId,
            TitleId = titleId,
            CoverPrice = 65000,
            IsActive = true
        });
        dbContext.BookCopies.AddRange(
            new BookCopyModel
            {
                Id = availableCopyId,
                CopyBarcode = "BC-000003",
                EditionId = editionId,
                ReceiptLineId = receiptLineId,
                Status = BookCopyStatus.AVAILABLE,
                ConditionGrade = ConditionGrade.C,
                CostPrice = 42000,
                SellingPrice = 65000
            },
            new BookCopyModel
            {
                Id = rentedCopyId,
                CopyBarcode = "BC-000005",
                EditionId = editionId,
                ReceiptLineId = receiptLineId,
                Status = BookCopyStatus.RENTED,
                ConditionGrade = ConditionGrade.A,
                CostPrice = 58000,
                SellingPrice = 92000
            });
        await dbContext.SaveChangesAsync();
        return (employeeId, availableCopyId, rentedCopyId);
    }

    [Fact]
    public async Task CreateAndConfirmStockOut_PersistsInDedicatedTables_LocksCopies_AndTransitionsToDisposed()
    {
        await using var dbContext = CreateDbContext();
        var (employeeId, availableCopyId, _) = await SeedAsync(dbContext);

        var auditService = new AuditLogService(dbContext);
        var service = new StockOutService(dbContext, auditService);
        var auditCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        // Rented copy is blocked
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.CreateStockOutAsync(
                new CreateStockOutRequest(
                    "DISPOSAL_DAMAGED",
                    "Sách đang cho thuê không được xuất hủy",
                    null,
                    [new StockOutLineRequest("BC-000005", "Đang thuê")]),
                isAdmin: true,
                auditCtx));

        // Create persists StockOut + StockOutLine + ApprovalRequest and locks copy (B7)
        var created = await service.CreateStockOutAsync(
            new CreateStockOutRequest(
                "DISPOSAL_DAMAGED",
                "Sách bị ẩm sau sự cố rò nước kệ B1",
                "hien-trang-ke-B1.jpg",
                [new StockOutLineRequest("BC-000003", "Ẩm mốc 20 trang")]),
            isAdmin: true,
            auditCtx);

        Assert.Equal(ApprovalStatus.APPROVED, created.Status);
        Assert.Equal(42000L, created.TotalCost);
        Assert.Equal(1, await dbContext.StockOuts.CountAsync());
        Assert.Equal(1, await dbContext.StockOutLines.CountAsync());
        Assert.Equal(1, await dbContext.ApprovalRequests.CountAsync());
        Assert.Equal(BookCopyStatus.INVENTORY_LOCKED, (await dbContext.BookCopies.FindAsync(availableCopyId))!.Status);

        var confirmed = await service.ConfirmStockOutAsync(created.Id, isAdmin: true, auditCtx);
        Assert.Equal(ApprovalStatus.COMPLETED, confirmed.Status);
        Assert.Equal(BookCopyStatus.DISPOSED, (await dbContext.BookCopies.FindAsync(availableCopyId))!.Status);
    }

    [Fact]
    public async Task RejectStockOut_RequiresReason_UnlocksCopiesToPreviousStatus_AndSyncsApprovalRequest()
    {
        await using var dbContext = CreateDbContext();
        var (employeeId, availableCopyId, _) = await SeedAsync(dbContext);

        var service = new StockOutService(dbContext, new AuditLogService(dbContext));
        var auditCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        var pending = await service.CreateStockOutAsync(
            new CreateStockOutRequest(
                "DISPOSAL_DAMAGED",
                "Đề nghị xuất hủy từ kho",
                null,
                [new StockOutLineRequest("BC-000003")]),
            isAdmin: false,
            auditCtx);

        Assert.Equal(ApprovalStatus.PENDING_APPROVAL, pending.Status);
        Assert.Equal(BookCopyStatus.INVENTORY_LOCKED, (await dbContext.BookCopies.FindAsync(availableCopyId))!.Status);

        // Non-admin cannot reject or confirm pending
        await Assert.ThrowsAsync<ForbiddenException>(() =>
            service.RejectStockOutAsync(pending.Id, isAdmin: false, "Từ chối", auditCtx));
        await Assert.ThrowsAsync<ForbiddenException>(() =>
            service.ConfirmStockOutAsync(pending.Id, isAdmin: false, auditCtx));

        // Missing reason fails
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.RejectStockOutAsync(pending.Id, isAdmin: true, "", auditCtx));

        // Admin rejects -> slip REJECTED, approval REJECTED, copy unlocked back to AVAILABLE
        var rejected = await service.RejectStockOutAsync(pending.Id, isAdmin: true, "Sách vẫn còn bán thanh lý được", auditCtx);
        Assert.Equal(ApprovalStatus.REJECTED, rejected.Status);
        Assert.Equal(BookCopyStatus.AVAILABLE, (await dbContext.BookCopies.FindAsync(availableCopyId))!.Status);
        Assert.Equal(ApprovalStatus.REJECTED, (await dbContext.ApprovalRequests.SingleAsync(a => a.SourceEntityId == pending.Id)).Status);
    }

    [Fact]
    public async Task ConfirmStockOut_IsAtomic_DoesNotMutateFirstCopyWhenSecondCopyIsInvalid()
    {
        await using var dbContext = CreateDbContext();
        var (employeeId, firstCopyId, _) = await SeedAsync(dbContext);
        var secondCopyId = Guid.NewGuid();
        var editionId = (await dbContext.BookCopies.FindAsync(firstCopyId))!.EditionId;
        var receiptLineId = (await dbContext.BookCopies.FindAsync(firstCopyId))!.ReceiptLineId;

        dbContext.BookCopies.Add(new BookCopyModel
        {
            Id = secondCopyId,
            CopyBarcode = "BC-000009",
            EditionId = editionId,
            ReceiptLineId = receiptLineId,
            Status = BookCopyStatus.AVAILABLE,
            ConditionGrade = ConditionGrade.B,
            CostPrice = 30000,
            SellingPrice = 50000
        });
        await dbContext.SaveChangesAsync();

        var service = new StockOutService(dbContext, new AuditLogService(dbContext));
        var auditCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        var created = await service.CreateStockOutAsync(
            new CreateStockOutRequest(
                "DISPOSAL_DAMAGED",
                "Xuất hủy 2 cuốn bị rách",
                null,
                [new StockOutLineRequest("BC-000003"), new StockOutLineRequest("BC-000009")]),
            isAdmin: true,
            auditCtx);

        // Simulate second copy being externally mutated out of INVENTORY_LOCKED (e.g. RENTED)
        var secondCopy = (await dbContext.BookCopies.FindAsync(secondCopyId))!;
        secondCopy.Status = BookCopyStatus.RENTED;
        await dbContext.SaveChangesAsync();

        await Assert.ThrowsAsync<ConflictException>(() =>
            service.ConfirmStockOutAsync(created.Id, isAdmin: true, auditCtx));

        // First copy must NOT have been partially committed to DISPOSED
        var firstCopyAfter = await dbContext.BookCopies.AsNoTracking().SingleAsync(c => c.Id == firstCopyId);
        var slipAfter = await dbContext.StockOuts.AsNoTracking().SingleAsync(s => s.Id == created.Id);
        Assert.Equal(BookCopyStatus.INVENTORY_LOCKED, firstCopyAfter.Status);
        Assert.Equal(ApprovalStatus.APPROVED, slipAfter.Status);
    }

    [Fact]
    public async Task CreateStockOut_BlocksPendingReceiptLostAndDiscontinued_ValidatesLengths_AndRejectsUnknownActor()
    {
        await using var dbContext = CreateDbContext();
        var (employeeId, firstCopyId, _) = await SeedAsync(dbContext);
        var editionId = (await dbContext.BookCopies.FindAsync(firstCopyId))!.EditionId;
        var receiptLineId = (await dbContext.BookCopies.FindAsync(firstCopyId))!.ReceiptLineId;

        dbContext.BookCopies.AddRange(
            new BookCopyModel
            {
                Id = Guid.NewGuid(), CopyBarcode = "BC-PEND-01", EditionId = editionId, ReceiptLineId = receiptLineId,
                Status = BookCopyStatus.PENDING_RECEIPT, ConditionGrade = ConditionGrade.A
            },
            new BookCopyModel
            {
                Id = Guid.NewGuid(), CopyBarcode = "BC-LOST-01", EditionId = editionId, ReceiptLineId = receiptLineId,
                Status = BookCopyStatus.LOST, ConditionGrade = ConditionGrade.A
            },
            new BookCopyModel
            {
                Id = Guid.NewGuid(), CopyBarcode = "BC-DISC-01", EditionId = editionId, ReceiptLineId = receiptLineId,
                Status = BookCopyStatus.DISCONTINUED, ConditionGrade = ConditionGrade.A
            });
        await dbContext.SaveChangesAsync();

        var service = new StockOutService(dbContext, new AuditLogService(dbContext));
        var validCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        // Missing/unknown actor must throw UnauthorizedException (never fall back to oldest employee)
        await Assert.ThrowsAsync<UnauthorizedException>(() =>
            service.CreateStockOutAsync(
                new CreateStockOutRequest("DISPOSAL_DAMAGED", "Test", null, [new StockOutLineRequest("BC-000003")]),
                isAdmin: true,
                new AuditLogContext(null, IPAddress.Loopback)));

        // PENDING_RECEIPT, LOST, and DISCONTINUED are blocked from stock-out
        foreach (var blockedCode in new[] { "BC-PEND-01", "BC-LOST-01", "BC-DISC-01" })
        {
            await Assert.ThrowsAsync<ConflictException>(() =>
                service.CreateStockOutAsync(
                    new CreateStockOutRequest("DISPOSAL_DAMAGED", "Xuất thử", null, [new StockOutLineRequest(blockedCode)]),
                    isAdmin: true,
                    validCtx));
        }

        // EvidenceFileName > 255 chars and LineReason > 500 chars fail with BadRequestException
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.CreateStockOutAsync(
                new CreateStockOutRequest("DISPOSAL_DAMAGED", "Xuất thử", new string('a', 256), [new StockOutLineRequest("BC-000003")]),
                isAdmin: true,
                validCtx));

        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.CreateStockOutAsync(
                new CreateStockOutRequest("DISPOSAL_DAMAGED", "Xuất thử", null, [new StockOutLineRequest("BC-000003", new string('b', 501))]),
                isAdmin: true,
                validCtx));
    }
}
