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
        // B4: Buyback copies must enter PENDING_RECEIPT (awaiting warehouse pricing) with null RentalRate
        Assert.Equal(BookCopyStatus.PENDING_RECEIPT, completed.Lines[0].CopyStatus);
        var generatedCopy = await dbContext.BookCopies.SingleAsync(c => c.CopyBarcode == completed.Lines[0].Barcodes[0]);
        Assert.Equal(BookCopyStatus.PENDING_RECEIPT, generatedCopy.Status);
        Assert.Equal(300000L, generatedCopy.SellingPrice);
        Assert.Null(generatedCopy.RentalRate);

        // P2: Warehouse can list CUSTOMER_BUYBACK receipt via StockReceiptService and activate after pricing
        var receiptService = new StockReceiptService(dbContext, auditService);
        var buybackList = await receiptService.GetStockReceiptsAsync(new backend.src.Dto.StockReceiptDto.StockReceiptQuery(
            SourceType: StockReceiptSourceType.CUSTOMER_BUYBACK));
        var listed = Assert.Single(buybackList.Items);
        Assert.Equal(completed.Id, listed.Id);
        Assert.Contains("Lê Hoàng Nam", listed.SupplierName);

        var activated = await receiptService.ActivateReceiptCopiesAsync(
            completed.Id,
            new backend.src.Dto.StockReceiptDto.ActivateStockReceiptCopiesRequest(
            [
                new backend.src.Dto.StockReceiptDto.CompleteStockReceiptLinePricingRequest(
                    LineId: completed.Lines[0].Id,
                    SellingPrice: 310000,
                    RentalRate: 15000,
                    Availability: BookChannelAvailability.BOTH)
            ]),
            auditCtx);
        Assert.Equal(BookCopyStatus.AVAILABLE, activated.Lines[0].CopyStatus);
        Assert.Equal(310000L, activated.Lines[0].SellingPrice);
        Assert.Equal(15000L, activated.Lines[0].RentalRate);
    }

    [Fact]
    public async Task CreateAndCompleteBuyback_WithoutExpectedSellingPrice_DoesNotFabricateSellingOrRentalPrices()
    {
        await using var dbContext = CreateDbContext();
        var roleId = Guid.NewGuid();
        var employeeId = Guid.NewGuid();
        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();

        dbContext.Roles.Add(new RoleModel { Id = roleId, RoleName = RoleName.CASHIER, IsActive = true });
        dbContext.Employees.Add(new EmployeeModel
        {
            Id = employeeId,
            Email = "cashier-b4@cloud.io",
            FullName = "Cashier B4",
            Password = "hash",
            Phone = "0900000005",
            RoleId = roleId,
            Status = EmployeeStatus.ACTIVE
        });
        dbContext.Titles.Add(new TitleModel { Id = titleId, Name = "Doraemon", IsActive = true });
        dbContext.Editions.Add(new EditionModel
        {
            Id = editionId,
            TitleId = titleId,
            Isbn = "9786042227999",
            CoverPrice = 0,
            IsActive = true
        });
        dbContext.CashSessions.Add(new CashSessionModel
        {
            Id = Guid.NewGuid(),
            OpenedBy = employeeId,
            OpeningBalance = 500_000,
            Status = CashSessionStatus.OPEN
        });
        await dbContext.SaveChangesAsync();

        var service = new CustomerBuybackService(dbContext, new AuditLogService(dbContext));
        var auditCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        var completed = await service.CreateBuybackAsync(
            new CreateCustomerBuybackRequest(
                SellerName: "Trần Minh",
                SellerPhone: "0911112222",
                CompleteImmediately: true,
                Lines:
                [
                    new CreateCustomerBuybackLineRequest(
                        editionId,
                        "9786042227999",
                        "Doraemon",
                        ConditionGrade.B,
                        AgreedBuyPrice: 40000,
                        ExpectedSellingPrice: 0,
                        Quantity: 1)
                ]),
            isAdmin: false,
            auditCtx);

        Assert.Equal(ApprovalStatus.COMPLETED, completed.Status);
        Assert.Equal(0L, completed.Lines[0].ExpectedSellingPrice);
        Assert.Equal(BookCopyStatus.PENDING_RECEIPT, completed.Lines[0].CopyStatus);

        var copy = await dbContext.BookCopies.SingleAsync();
        Assert.Equal(BookCopyStatus.PENDING_RECEIPT, copy.Status);
        Assert.Null(copy.SellingPrice);
        Assert.Null(copy.RentalRate);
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
