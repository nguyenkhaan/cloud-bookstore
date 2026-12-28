using System.Net;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.StockReceiptDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests;

public class StockReceiptServiceTests
{
    private static AppDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"stock-receipt-tests-{Guid.NewGuid()}")
            .Options;
        return new AppDbContext(options);
    }

    private static (StockReceiptService Service, Guid EmployeeId, Guid SupplierId, Guid EditionId) SeedFixture(AppDbContext dbContext)
    {
        var roleId = Guid.NewGuid();
        var employeeId = Guid.NewGuid();
        var supplierId = Guid.NewGuid();
        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();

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
        dbContext.Suppliers.Add(new SupplierModel
        {
            Id = supplierId,
            Name = "NXB Kim Đồng",
            Phone = "02839305247",
            TaxCode = "0100108240",
            IsActive = true
        });
        dbContext.Titles.Add(new TitleModel
        {
            Id = titleId,
            Name = "Doraemon - Tập 01",
            VolumeLabel = "Tập 01",
            IsActive = true
        });
        dbContext.Editions.Add(new EditionModel
        {
            Id = editionId,
            TitleId = titleId,
            Isbn = "9786042223121",
            Publisher = "NXB Kim Đồng",
            PublishYear = 2024,
            CoverPrice = 40000,
            IsActive = true
        });
        dbContext.SaveChanges();

        var auditLogService = new AuditLogService(dbContext);
        var service = new StockReceiptService(dbContext, auditLogService);
        return (service, employeeId, supplierId, editionId);
    }

    [Fact]
    public async Task CreateAndCompleteStockReceipt_GeneratesBookCopiesAndBarcodes()
    {
        await using var dbContext = CreateDbContext();
        var (service, employeeId, supplierId, editionId) = SeedFixture(dbContext);
        var auditCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        var draft = await service.CreateStockReceiptAsync(
            new CreateStockReceiptRequest(
                supplierId,
                "Hóa đơn KD-1026-882",
                [
                    new CreateStockReceiptLineRequest(
                        editionId,
                        Quantity: 5,
                        UnitCost: 25000,
                        ConditionGrade: ConditionGrade.A,
                        Availability: BookChannelAvailability.BOTH)
                ]),
            auditCtx);

        Assert.Equal(ApprovalStatus.DRAFT, draft.Status);
        Assert.Equal(125000L, draft.TotalAmount);
        Assert.Equal(5, draft.TotalCopies);
        Assert.Equal(0, draft.GeneratedCopyCount);

        var completed = await service.CompleteStockReceiptAsync(
            draft.Id,
            new CompleteStockReceiptRequest(
                ActivateImmediately: true,
                Note: "Hoàn tất nhập kho",
                Lines:
                [
                    new CompleteStockReceiptLinePricingRequest(
                        LineId: draft.Lines[0].Id,
                        SellingPrice: 36000,
                        RentalRate: 2500,
                        Availability: BookChannelAvailability.BOTH)
                ]),
            auditCtx);

        Assert.Equal(ApprovalStatus.COMPLETED, completed.Status);
        Assert.Equal(5, completed.GeneratedCopyCount);
        Assert.Single(completed.Lines);
        Assert.Equal(5, completed.Lines[0].Barcodes.Count);
        Assert.Equal(BookCopyStatus.AVAILABLE, completed.Lines[0].CopyStatus);
        Assert.Equal(36000L, completed.Lines[0].SellingPrice);
    }

    [Fact]
    public async Task CreateStockReceipt_WithEmptyLines_ThrowsBadRequestException()
    {
        await using var dbContext = CreateDbContext();
        var (service, employeeId, supplierId, _) = SeedFixture(dbContext);
        var auditCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.CreateStockReceiptAsync(
                new CreateStockReceiptRequest(supplierId, "Phiếu rỗng", []),
                auditCtx));
    }

    [Fact]
    public async Task CompleteStockReceipt_RejectsMissingSellingPriceOrRentalRate_WithoutFabricatedDefaults()
    {
        await using var dbContext = CreateDbContext();
        var (service, employeeId, supplierId, editionId) = SeedFixture(dbContext);
        var auditCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        var draft = await service.CreateStockReceiptAsync(
            new CreateStockReceiptRequest(
                supplierId,
                "Phiếu chưa định giá",
                [
                    new CreateStockReceiptLineRequest(
                        editionId,
                        Quantity: 2,
                        UnitCost: 25000,
                        ConditionGrade: ConditionGrade.A,
                        Availability: BookChannelAvailability.BOTH)
                ]),
            auditCtx);

        // Missing pricing overrides altogether must fail (no 50,000đ / CoverPrice fallback)
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.CompleteStockReceiptAsync(
                draft.Id,
                new CompleteStockReceiptRequest(ActivateImmediately: false, Note: null, Lines: []),
                auditCtx));

        // Missing RentalRate for BOTH availability must fail (no sellingPrice/15 fallback)
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.CompleteStockReceiptAsync(
                draft.Id,
                new CompleteStockReceiptRequest(
                    ActivateImmediately: false,
                    Note: null,
                    Lines:
                    [
                        new CompleteStockReceiptLinePricingRequest(
                            LineId: draft.Lines[0].Id,
                            SellingPrice: 40000,
                            RentalRate: null,
                            Availability: BookChannelAvailability.BOTH)
                    ]),
                auditCtx));

        // SALE_ONLY with explicit SellingPrice and null RentalRate succeeds
        var completedSaleOnly = await service.CompleteStockReceiptAsync(
            draft.Id,
            new CompleteStockReceiptRequest(
                ActivateImmediately: true,
                Note: "Chỉ bán",
                Lines:
                [
                    new CompleteStockReceiptLinePricingRequest(
                        LineId: draft.Lines[0].Id,
                        SellingPrice: 40000,
                        RentalRate: null,
                        Availability: BookChannelAvailability.SALE_ONLY)
                ]),
            auditCtx);

        Assert.Equal(ApprovalStatus.COMPLETED, completedSaleOnly.Status);
        Assert.Equal(40000L, completedSaleOnly.Lines[0].SellingPrice);
        Assert.Null(completedSaleOnly.Lines[0].RentalRate);
        Assert.Equal(BookCopyStatus.AVAILABLE, completedSaleOnly.Lines[0].CopyStatus);
    }

    [Fact]
    public async Task ActivateReceiptCopies_EnforcesSellingPriceAndRentalRateBeforeTransitioningToAvailable()
    {
        await using var dbContext = CreateDbContext();
        var (service, employeeId, supplierId, editionId) = SeedFixture(dbContext);
        var auditCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        // Seed a completed receipt with PENDING_RECEIPT copy lacking rental rate (e.g. from buyback)
        var receiptId = Guid.NewGuid();
        var lineId = Guid.NewGuid();
        var copyId = Guid.NewGuid();
        dbContext.StockReceipts.Add(new StockReceiptModel
        {
            Id = receiptId,
            Code = "BUY-000099",
            SourceType = StockReceiptSourceType.CUSTOMER_BUYBACK,
            Status = ApprovalStatus.COMPLETED,
            TotalAmount = 30000,
            CreatedBy = employeeId,
            CreatedAt = DateTime.UtcNow,
            CompletedAt = DateTime.UtcNow
        });
        dbContext.StockReceiptLines.Add(new StockReceiptLineModel
        {
            Id = lineId,
            ReceiptId = receiptId,
            EditionId = editionId,
            Quantity = 1,
            UnitCost = 30000,
            ConditionGrade = ConditionGrade.B,
            Availability = BookChannelAvailability.BOTH
        });
        dbContext.BookCopies.Add(new BookCopyModel
        {
            Id = copyId,
            CopyBarcode = "BC00000999",
            EditionId = editionId,
            ReceiptLineId = lineId,
            Availability = BookChannelAvailability.BOTH,
            Status = BookCopyStatus.PENDING_RECEIPT,
            ConditionGrade = ConditionGrade.B,
            CostPrice = 30000,
            SellingPrice = null,
            RentalRate = null,
            CreatedAt = DateTime.UtcNow
        });
        await dbContext.SaveChangesAsync();

        // Activating without pricing must fail
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.ActivateReceiptCopiesAsync(receiptId, new ActivateStockReceiptCopiesRequest([]), auditCtx));

        // Activating with SellingPrice only (missing RentalRate for BOTH) must fail
        await Assert.ThrowsAsync<BadRequestException>(() =>
            service.ActivateReceiptCopiesAsync(
                receiptId,
                new ActivateStockReceiptCopiesRequest(
                [
                    new CompleteStockReceiptLinePricingRequest(LineId: lineId, SellingPrice: 55000, RentalRate: null, Availability: BookChannelAvailability.BOTH)
                ]),
                auditCtx));

        // Activating with explicit SellingPrice & RentalRate transitions PENDING_RECEIPT -> AVAILABLE
        var activated = await service.ActivateReceiptCopiesAsync(
            receiptId,
            new ActivateStockReceiptCopiesRequest(
            [
                new CompleteStockReceiptLinePricingRequest(LineId: lineId, SellingPrice: 55000, RentalRate: 4000, Availability: BookChannelAvailability.BOTH)
            ]),
            auditCtx);

        Assert.Equal(BookCopyStatus.AVAILABLE, activated.Lines[0].CopyStatus);
        Assert.Equal(55000L, activated.Lines[0].SellingPrice);
        Assert.Equal(4000L, activated.Lines[0].RentalRate);
    }

    [Fact]
    public async Task CompleteAndCancelStockReceipt_RejectCustomerBuybackReceipts()
    {
        await using var dbContext = CreateDbContext();
        var (service, employeeId, _, editionId) = SeedFixture(dbContext);
        var auditCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        var receiptId = Guid.NewGuid();
        var lineId = Guid.NewGuid();
        dbContext.StockReceipts.Add(new StockReceiptModel
        {
            Id = receiptId,
            Code = "BUY-000101",
            SourceType = StockReceiptSourceType.CUSTOMER_BUYBACK,
            Status = ApprovalStatus.PENDING_APPROVAL,
            TotalAmount = 20000,
            CreatedBy = employeeId,
            CreatedAt = DateTime.UtcNow
        });
        dbContext.StockReceiptLines.Add(new StockReceiptLineModel
        {
            Id = lineId,
            ReceiptId = receiptId,
            EditionId = editionId,
            Quantity = 1,
            UnitCost = 20000,
            ConditionGrade = ConditionGrade.B,
            Availability = BookChannelAvailability.BOTH
        });
        await dbContext.SaveChangesAsync();

        await Assert.ThrowsAsync<ConflictException>(() =>
            service.CompleteStockReceiptAsync(
                receiptId,
                new CompleteStockReceiptRequest(
                    ActivateImmediately: true,
                    Note: null,
                    Lines: [new CompleteStockReceiptLinePricingRequest(LineId: lineId, SellingPrice: 50000, RentalRate: 3000, Availability: BookChannelAvailability.BOTH)]),
                auditCtx));

        await Assert.ThrowsAsync<ConflictException>(() =>
            service.CancelStockReceiptAsync(receiptId, auditCtx));
    }

    [Fact]
    public async Task ActivateReceiptCopies_DoesNotMutateSoldOrRentedCopies_AndRejectsNonCompletedReceipt()
    {
        await using var dbContext = CreateDbContext();
        var (service, employeeId, supplierId, editionId) = SeedFixture(dbContext);
        var auditCtx = new AuditLogContext(employeeId, IPAddress.Loopback);

        var receiptId = Guid.NewGuid();
        var lineId = Guid.NewGuid();
        var soldCopyId = Guid.NewGuid();
        var pendingCopyId = Guid.NewGuid();

        dbContext.StockReceipts.Add(new StockReceiptModel
        {
            Id = receiptId,
            Code = "PN-000201",
            SourceType = StockReceiptSourceType.SUPPLIER,
            SupplierId = supplierId,
            Status = ApprovalStatus.COMPLETED,
            TotalAmount = 50000,
            CreatedBy = employeeId,
            CreatedAt = DateTime.UtcNow,
            CompletedAt = DateTime.UtcNow
        });
        dbContext.StockReceiptLines.Add(new StockReceiptLineModel
        {
            Id = lineId,
            ReceiptId = receiptId,
            EditionId = editionId,
            Quantity = 2,
            UnitCost = 25000,
            ConditionGrade = ConditionGrade.A,
            Availability = BookChannelAvailability.BOTH
        });
        dbContext.BookCopies.AddRange(
            new BookCopyModel
            {
                Id = soldCopyId,
                CopyBarcode = "BC00002001",
                EditionId = editionId,
                ReceiptLineId = lineId,
                Status = BookCopyStatus.SOLD,
                ConditionGrade = ConditionGrade.A,
                Availability = BookChannelAvailability.BOTH,
                CostPrice = 25000,
                SellingPrice = 40000,
                RentalRate = 2000,
                ShelfCode = "A1",
                CreatedAt = DateTime.UtcNow
            },
            new BookCopyModel
            {
                Id = pendingCopyId,
                CopyBarcode = "BC00002002",
                EditionId = editionId,
                ReceiptLineId = lineId,
                Status = BookCopyStatus.PENDING_RECEIPT,
                ConditionGrade = ConditionGrade.A,
                Availability = BookChannelAvailability.BOTH,
                CostPrice = 25000,
                SellingPrice = 40000,
                RentalRate = 2000,
                CreatedAt = DateTime.UtcNow
            });
        await dbContext.SaveChangesAsync();

        // Activating with new pricing must ONLY update PENDING_RECEIPT copy and leave SOLD copy untouched
        await service.ActivateReceiptCopiesAsync(
            receiptId,
            new ActivateStockReceiptCopiesRequest(
            [
                new CompleteStockReceiptLinePricingRequest(
                    LineId: lineId,
                    SellingPrice: 99000,
                    RentalRate: 9000,
                    Availability: BookChannelAvailability.SALE_ONLY,
                    ShelfCode: "Z9")
            ]),
            auditCtx);

        var soldAfter = await dbContext.BookCopies.AsNoTracking().SingleAsync(c => c.Id == soldCopyId);
        var pendingAfter = await dbContext.BookCopies.AsNoTracking().SingleAsync(c => c.Id == pendingCopyId);

        Assert.Equal(40000L, soldAfter.SellingPrice);
        Assert.Equal(2000L, soldAfter.RentalRate);
        Assert.Equal(BookChannelAvailability.BOTH, soldAfter.Availability);
        Assert.Equal("A1", soldAfter.ShelfCode);

        Assert.Equal(BookCopyStatus.AVAILABLE, pendingAfter.Status);
        Assert.Equal(99000L, pendingAfter.SellingPrice);
        Assert.Null(pendingAfter.RentalRate);
        Assert.Equal(BookChannelAvailability.SALE_ONLY, pendingAfter.Availability);

        // Calling activate again when no PENDING_RECEIPT copies remain must fail with ConflictException
        await Assert.ThrowsAsync<ConflictException>(() =>
            service.ActivateReceiptCopiesAsync(
                receiptId,
                new ActivateStockReceiptCopiesRequest([]),
                auditCtx));
    }
}
