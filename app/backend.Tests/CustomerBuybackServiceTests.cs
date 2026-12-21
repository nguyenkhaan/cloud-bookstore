using System.Net;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.BuybackDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests;

public class CustomerBuybackServiceTests
{
    private static AppDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"customer-buyback-tests-{Guid.NewGuid()}")
            .Options;
        return new AppDbContext(options);
    }

    [Fact]
    public async Task CreateAndCompleteBuyback_ValidatesSeller_ChecksLimits_AndGeneratesCopiesAndPayment()
    {
        await using var dbContext = CreateDbContext();
        var roleId = Guid.NewGuid();
        var employeeId = Guid.NewGuid();
        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();
        var cashSession = new CashSessionModel { Id = Guid.NewGuid(), OpenedBy = employeeId, OpeningBalance = 100_000, Status = CashSessionStatus.OPEN };

        dbContext.Roles.Add(new RoleModel { Id = roleId, RoleName = RoleName.CASHIER, IsActive = true });
        dbContext.Employees.Add(new EmployeeModel
        {
            Id = employeeId,
            Email = "cashier@cloud.io",
            FullName = "Cashier Test",
            Password = "hash",
            Phone = "0900000003",
            RoleId = roleId,
            Status = EmployeeStatus.ACTIVE
        });
        dbContext.Titles.Add(new TitleModel { Id = titleId, Name = "Conan - Tập 01", IsActive = true });
        dbContext.Editions.Add(new EditionModel
        {
            Id = editionId,
            TitleId = titleId,
            Isbn = "9786042227211",
            CoverPrice = 150000,
            IsActive = true
        });
        dbContext.CashSessions.Add(cashSession);
        await dbContext.SaveChangesAsync();

        var auditService = new AuditLogService(dbContext);
        var service = new CustomerBuybackService(dbContext, auditService);
        var auditCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.CreateBuybackAsync(
                new CreateCustomerBuybackRequest(
                    SellerName: "",
                    SellerPhone: "0918567890",
                    Lines: [new CreateCustomerBuybackLineRequest(editionId, null, "Conan", ConditionGrade.A, 90000, 130000, 1)]),
                isAdmin: false,
                auditCtx));

        var overLimitPending = await service.CreateBuybackAsync(
            new CreateCustomerBuybackRequest(
                SellerName: "Lê Hoàng Nam",
                SellerPhone: "0918567890",
                ExceedReason: "Ấn bản giới hạn",
                CompleteImmediately: false,
                Lines:
                [
                    new CreateCustomerBuybackLineRequest(
                        editionId,
                        "9786042227211",
                        "Doraemon Tuyển tập đặc biệt",
                        ConditionGrade.B,
                        AgreedBuyPrice: 220000,
                        ExpectedSellingPrice: 300000,
                        Quantity: 1)
                ]),
            isAdmin: false,
            auditCtx);

        Assert.True(overLimitPending.NeedsApproval);
        Assert.Equal(ApprovalStatus.PENDING_APPROVAL, overLimitPending.Status);

        // Non-admin cannot complete an unapproved over-limit buyback (no ManagerPin bypass)
        await Assert.ThrowsAsync<ConflictException>(() => service.CompleteBuybackAsync(
            overLimitPending.Id,
            new CompleteCustomerBuybackRequest(PaymentMethod.CASH),
            isAdmin: false,
            auditCtx));
        Assert.Equal(ApprovalStatus.PENDING_APPROVAL, (await dbContext.StockReceipts.FindAsync(overLimitPending.Id))!.Status);

        // Admin still blocked by insufficient cash drawer balance
        await Assert.ThrowsAsync<ConflictException>(() => service.CompleteBuybackAsync(
            overLimitPending.Id,
            new CompleteCustomerBuybackRequest(PaymentMethod.CASH),
            isAdmin: true,
            auditCtx));
        Assert.Equal(ApprovalStatus.PENDING_APPROVAL, (await dbContext.StockReceipts.FindAsync(overLimitPending.Id))!.Status);

        cashSession.OpeningBalance = 500_000;
        await dbContext.SaveChangesAsync();

        // Admin completes after cash drawer has sufficient funds
        var completed = await service.CompleteBuybackAsync(
            overLimitPending.Id,
            new CompleteCustomerBuybackRequest(PaymentMethod.CASH),
            isAdmin: true,
            auditCtx);

        Assert.Equal(ApprovalStatus.COMPLETED, completed.Status);
        Assert.Equal(1, completed.GeneratedCopyCount);
        Assert.Single(completed.Lines[0].Barcodes);
        Assert.NotNull(completed.PaymentNo);
    }

    [Fact]
    public async Task CreateBuyback_RejectsMissingOrUnknownEditionId_WithoutFallingBackToFirstEdition()
    {
        await using var dbContext = CreateDbContext();
        var roleId = Guid.NewGuid();
        var employeeId = Guid.NewGuid();
        var titleId = Guid.NewGuid();
        var activeEditionId = Guid.NewGuid();
        var inactiveEditionId = Guid.NewGuid();

        dbContext.Roles.Add(new RoleModel { Id = roleId, RoleName = RoleName.CASHIER, IsActive = true });
        dbContext.Employees.Add(new EmployeeModel
        {
            Id = employeeId,
            Email = "cashier2@cloud.io",
            FullName = "Cashier Test 2",
            Password = "hash",
            Phone = "0900000004",
            RoleId = roleId,
            Status = EmployeeStatus.ACTIVE
        });
        dbContext.Titles.Add(new TitleModel { Id = titleId, Name = "Conan - Tập 01", IsActive = true });
        dbContext.Editions.AddRange(
            new EditionModel
            {
                Id = activeEditionId,
                TitleId = titleId,
                Isbn = "9786042227211",
                CoverPrice = 150000,
                IsActive = true
            },
            new EditionModel
            {
                Id = inactiveEditionId,
                TitleId = titleId,
                Isbn = "9786042227299",
                CoverPrice = 150000,
                IsActive = false
            });
        await dbContext.SaveChangesAsync();

        var service = new CustomerBuybackService(dbContext, new AuditLogService(dbContext));
        var auditCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        // Null EditionId must fail even if ISBN & TitleName match an active edition
        await Assert.ThrowsAsync<BadRequestException>(() => service.CreateBuybackAsync(
            new CreateCustomerBuybackRequest(
                SellerName: "Nguyễn Văn A",
                SellerPhone: "0912345678",
                Lines: [new CreateCustomerBuybackLineRequest(null, "9786042227211", "Conan - Tập 01", ConditionGrade.B, 50000, 90000, 1)]),
            isAdmin: false,
            auditCtx));

        // Guid.Empty EditionId must fail
        await Assert.ThrowsAsync<BadRequestException>(() => service.CreateBuybackAsync(
            new CreateCustomerBuybackRequest(
                SellerName: "Nguyễn Văn A",
                SellerPhone: "0912345678",
                Lines: [new CreateCustomerBuybackLineRequest(Guid.Empty, "9786042227211", "Conan - Tập 01", ConditionGrade.B, 50000, 90000, 1)]),
            isAdmin: false,
            auditCtx));

        // Unknown EditionId must fail instead of falling back to editions[0]
        await Assert.ThrowsAsync<BadRequestException>(() => service.CreateBuybackAsync(
            new CreateCustomerBuybackRequest(
                SellerName: "Nguyễn Văn A",
                SellerPhone: "0912345678",
                Lines: [new CreateCustomerBuybackLineRequest(Guid.NewGuid(), "9786042227211", "Conan - Tập 01", ConditionGrade.B, 50000, 90000, 1)]),
            isAdmin: false,
            auditCtx));

        // Inactive EditionId must fail
        await Assert.ThrowsAsync<BadRequestException>(() => service.CreateBuybackAsync(
            new CreateCustomerBuybackRequest(
                SellerName: "Nguyễn Văn A",
                SellerPhone: "0912345678",
                Lines: [new CreateCustomerBuybackLineRequest(inactiveEditionId, "9786042227299", "Conan - Tập 01", ConditionGrade.B, 50000, 90000, 1)]),
            isAdmin: false,
            auditCtx));

        Assert.Empty(await dbContext.StockReceipts.ToListAsync());
    }
}
