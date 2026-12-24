using System.Net;
using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.EditionDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests;

public class EditionStockAlertTests
{
    private static AppDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"edition-stock-alert-tests-{Guid.NewGuid()}")
            .Options;
        return new AppDbContext(options);
    }

    [Fact]
    public async Task GetStockAlertsAsync_CountsDualChannelAvailabilityAndUpdatesThresholds()
    {
        await using var dbContext = CreateDbContext();
        var auditService = new AuditLogService(dbContext);
        var titleId = Guid.NewGuid();
        var editionId = Guid.NewGuid();
        var receiptLineId = Guid.NewGuid();

        dbContext.Titles.Add(new TitleModel
        {
            Id = titleId,
            Name = "Conan",
            VolumeLabel = "Tập 10",
            IsActive = true
        });
        dbContext.Editions.Add(new EditionModel
        {
            Id = editionId,
            TitleId = titleId,
            Isbn = "9786042093595",
            Publisher = "NXB Kim Đồng",
            PublishYear = 2024,
            CoverPrice = 45000,
            MinStockSale = 2,
            MinStockRental = 3,
            IsActive = true
        });
        dbContext.BookCopies.AddRange(
            new BookCopyModel
            {
                Id = Guid.NewGuid(),
                CopyBarcode = "BC00000001",
                EditionId = editionId,
                ReceiptLineId = receiptLineId,
                Availability = BookChannelAvailability.BOTH,
                Status = BookCopyStatus.AVAILABLE,
                ConditionGrade = ConditionGrade.A
            },
            new BookCopyModel
            {
                Id = Guid.NewGuid(),
                CopyBarcode = "BC00000002",
                EditionId = editionId,
                ReceiptLineId = receiptLineId,
                Availability = BookChannelAvailability.SALE_ONLY,
                Status = BookCopyStatus.AVAILABLE,
                ConditionGrade = ConditionGrade.A
            },
            new BookCopyModel
            {
                Id = Guid.NewGuid(),
                CopyBarcode = "BC00000003",
                EditionId = editionId,
                ReceiptLineId = receiptLineId,
                Availability = BookChannelAvailability.BOTH,
                Status = BookCopyStatus.RENTED,
                ConditionGrade = ConditionGrade.A
            });
        await dbContext.SaveChangesAsync();

        var dashboard = await EditionStockAlertHelper.GetStockAlertsAsync(
            dbContext,
            new EditionStockAlertQuery());

        Assert.Single(dashboard.Items);
        var item = dashboard.Items[0];
        Assert.Equal(2, item.AvailableSale);
        Assert.Equal(1, item.AvailableRental);
        Assert.Equal(1, item.RentedCount);
        Assert.True(item.IsRentalLow);

        var updated = await EditionStockAlertHelper.UpdateThresholdsAsync(
            dbContext,
            auditService,
            editionId,
            new UpdateEditionThresholdsRequest(MinStockSale: 5, MinStockRental: 4),
            new AuditLogContext(Guid.NewGuid(), IPAddress.Loopback));

        Assert.Equal(5, updated.MinStockSale);
        Assert.Equal(4, updated.MinStockRental);
        Assert.True(updated.IsSaleLow);

        await Assert.ThrowsAsync<BadRequestException>(() =>
            EditionStockAlertHelper.UpdateThresholdsAsync(
                dbContext,
                auditService,
                editionId,
                new UpdateEditionThresholdsRequest(MinStockSale: -1, MinStockRental: 2),
                new AuditLogContext(Guid.NewGuid(), IPAddress.Loopback)));
    }

    [Fact]
    public async Task GetStockAlertsAsync_UsesMaxDeficit_SkipsZeroThresholds_NeverFabricatesSupplier_AndCountsPendingCopies()
    {
        await using var dbContext = CreateDbContext();
        var auditService = new AuditLogService(dbContext);
        var titleId = Guid.NewGuid();
        var dualLowEditionId = Guid.NewGuid();
        var saleOnlyEditionId = Guid.NewGuid();
        var unconfiguredEditionId = Guid.NewGuid();
        var unrelatedSupplierId = Guid.NewGuid();
        var realSupplierId = Guid.NewGuid();
        var inactiveSupplierId = Guid.NewGuid();
        var receiptId = Guid.NewGuid();
        var receiptLineId = Guid.NewGuid();

        dbContext.Suppliers.AddRange(
            new SupplierModel { Id = unrelatedSupplierId, Name = "AAA Unrelated Supplier", IsActive = true },
            new SupplierModel { Id = realSupplierId, Name = "NXB Trẻ", IsActive = true },
            new SupplierModel { Id = inactiveSupplierId, Name = "NCC Ngừng Hợp Tác", IsActive = false });

        dbContext.Titles.Add(new TitleModel { Id = titleId, Name = "Doraemon", IsActive = true });
        dbContext.Editions.AddRange(
            new EditionModel
            {
                Id = dualLowEditionId,
                TitleId = titleId,
                Publisher = "NXB Kim Đồng",
                MinStockSale = 5,
                MinStockRental = 3,
                IsActive = true
            },
            new EditionModel
            {
                Id = saleOnlyEditionId,
                TitleId = titleId,
                Publisher = "NXB Kim Đồng",
                MinStockSale = 5,
                MinStockRental = 0,
                IsActive = true
            },
            new EditionModel
            {
                Id = unconfiguredEditionId,
                TitleId = titleId,
                Publisher = "NXB Kim Đồng",
                MinStockSale = 0,
                MinStockRental = 0,
                IsActive = true
            });

        // Older receipt from active supplier + newer receipt from inactive supplier for dualLowEdition
        var oldReceiptId = Guid.NewGuid();
        var oldLineId = Guid.NewGuid();
        dbContext.StockReceipts.AddRange(
            new StockReceiptModel
            {
                Id = oldReceiptId,
                Code = "PN-000001",
                SourceType = StockReceiptSourceType.SUPPLIER,
                SupplierId = realSupplierId,
                Status = ApprovalStatus.COMPLETED,
                TotalAmount = 50000,
                CreatedBy = Guid.NewGuid(),
                CreatedAt = DateTime.UtcNow.AddDays(-5)
            },
            new StockReceiptModel
            {
                Id = receiptId,
                Code = "PN-000002",
                SourceType = StockReceiptSourceType.SUPPLIER,
                SupplierId = inactiveSupplierId,
                Status = ApprovalStatus.COMPLETED,
                TotalAmount = 50000,
                CreatedBy = Guid.NewGuid(),
                CreatedAt = DateTime.UtcNow.AddDays(-1)
            });
        dbContext.StockReceiptLines.AddRange(
            new StockReceiptLineModel { Id = oldLineId, ReceiptId = oldReceiptId, EditionId = dualLowEditionId, Quantity = 2, UnitCost = 25000 },
            new StockReceiptLineModel { Id = receiptLineId, ReceiptId = receiptId, EditionId = dualLowEditionId, Quantity = 2, UnitCost = 25000 });

        // 2 PENDING_RECEIPT copies for dualLowEdition (barcoded, awaiting activation)
        // 6 SALE_ONLY AVAILABLE copies for saleOnlyEdition (0 rental copies, but minStockRental = 0 -> OK!)
        dbContext.BookCopies.AddRange(
            new BookCopyModel
            {
                Id = Guid.NewGuid(), CopyBarcode = "BC-SA-001", EditionId = dualLowEditionId, ReceiptLineId = receiptLineId,
                Status = BookCopyStatus.PENDING_RECEIPT, Availability = BookChannelAvailability.BOTH, ConditionGrade = ConditionGrade.A
            },
            new BookCopyModel
            {
                Id = Guid.NewGuid(), CopyBarcode = "BC-SA-002", EditionId = dualLowEditionId, ReceiptLineId = receiptLineId,
                Status = BookCopyStatus.PENDING_RECEIPT, Availability = BookChannelAvailability.BOTH, ConditionGrade = ConditionGrade.A
            });
        for (var i = 0; i < 6; i++)
        {
            dbContext.BookCopies.Add(new BookCopyModel
            {
                Id = Guid.NewGuid(), CopyBarcode = $"BC-SO-00{i}", EditionId = saleOnlyEditionId, ReceiptLineId = Guid.NewGuid(),
                Status = BookCopyStatus.AVAILABLE, Availability = BookChannelAvailability.SALE_ONLY, ConditionGrade = ConditionGrade.A
            });
        }
        await dbContext.SaveChangesAsync();

        var dashboard = await EditionStockAlertHelper.GetStockAlertsAsync(dbContext, new EditionStockAlertQuery());

        var dualItem = dashboard.Items.Single(i => i.EditionId == dualLowEditionId);
        // PDR-007: BOTH copy serves both channels -> max(5, 3) = 5, NOT 5 + 3 = 8
        Assert.Equal(5, dualItem.SuggestedRestockCount);
        // Falls back to earlier ACTIVE supplier (realSupplierId), skipping inactive supplier
        Assert.Equal(realSupplierId, dualItem.PreferredSupplierId);
        // PENDING_RECEIPT copies count toward pending import
        Assert.Equal(2, dualItem.PendingImportCount);
        Assert.Equal(2, dashboard.PendingImportCopiesCount);

        var saleOnlyItem = dashboard.Items.Single(i => i.EditionId == saleOnlyEditionId);
        Assert.False(saleOnlyItem.IsSaleLow);
        Assert.False(saleOnlyItem.IsRentalLow);
        Assert.Equal("OK", saleOnlyItem.Severity);
        Assert.Equal(0, saleOnlyItem.SuggestedRestockCount);
        // No receipt history -> must be null (NOT fabricated AAA Unrelated Supplier)
        Assert.Null(saleOnlyItem.PreferredSupplierId);

        var unconfiguredItem = dashboard.Items.Single(i => i.EditionId == unconfiguredEditionId);
        Assert.False(unconfiguredItem.IsSaleLow);
        Assert.False(unconfiguredItem.IsRentalLow);
        Assert.Equal("OK", unconfiguredItem.Severity);
        Assert.Equal(0, unconfiguredItem.SuggestedRestockCount);

        // Upper bound threshold guard prevents int32 overflow
        await Assert.ThrowsAsync<BadRequestException>(() =>
            EditionStockAlertHelper.UpdateThresholdsAsync(
                dbContext,
                auditService,
                dualLowEditionId,
                new UpdateEditionThresholdsRequest(MinStockSale: 2_000_000_000, MinStockRental: 1),
                new AuditLogContext(Guid.NewGuid(), IPAddress.Loopback)));

        // UpdateThresholdsAsync returns real pendingImportCount and preferredSupplierId
        var updated = await EditionStockAlertHelper.UpdateThresholdsAsync(
            dbContext,
            auditService,
            dualLowEditionId,
            new UpdateEditionThresholdsRequest(MinStockSale: 6, MinStockRental: 4),
            new AuditLogContext(Guid.NewGuid(), IPAddress.Loopback));
        Assert.Equal(2, updated.PendingImportCount);
        Assert.Equal(realSupplierId, updated.PreferredSupplierId);
    }
}
