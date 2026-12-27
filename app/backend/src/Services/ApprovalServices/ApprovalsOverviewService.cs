using backend.src.Data;
using backend.src.Dto.ApprovalDto;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services.ApprovalServices;

public class ApprovalsOverviewService(AppDbContext dbContext)
{
    public async Task<ApprovalsOverviewStatsResponse> GetOverviewStatsAsync(CancellationToken cancellationToken = default)
    {
        var buybackPending = await dbContext.StockReceipts
            .AsNoTracking()
            .CountAsync(r => r.SourceType == StockReceiptSourceType.CUSTOMER_BUYBACK &&
                             r.NeedsApproval &&
                             r.Status == ApprovalStatus.PENDING_APPROVAL, cancellationToken);

        var buybackTotal = await dbContext.StockReceipts
            .AsNoTracking()
            .CountAsync(r => r.SourceType == StockReceiptSourceType.CUSTOMER_BUYBACK && r.NeedsApproval, cancellationToken);

        var buybackApproved = await dbContext.StockReceipts
            .AsNoTracking()
            .CountAsync(r => r.SourceType == StockReceiptSourceType.CUSTOMER_BUYBACK &&
                             r.NeedsApproval &&
                             (r.Status == ApprovalStatus.APPROVED || r.Status == ApprovalStatus.COMPLETED), cancellationToken);

        var buybackRejected = await dbContext.StockReceipts
            .AsNoTracking()
            .CountAsync(r => r.SourceType == StockReceiptSourceType.CUSTOMER_BUYBACK &&
                             r.NeedsApproval &&
                             (r.Status == ApprovalStatus.REJECTED || r.Status == ApprovalStatus.CANCELLED), cancellationToken);

        var damagePending = await dbContext.RentalLines
            .AsNoTracking()
            .CountAsync(r => r.DamageNeedsApproval && r.DamageApprovedBy == null && r.DamageApprovalReason == null, cancellationToken);

        var damageTotal = await dbContext.RentalLines
            .AsNoTracking()
            .CountAsync(r => r.DamageNeedsApproval, cancellationToken);

        var damageApproved = await dbContext.RentalLines
            .AsNoTracking()
            .CountAsync(r => r.DamageNeedsApproval && r.DamageApprovedBy != null, cancellationToken);

        var damageRejected = await dbContext.RentalLines
            .AsNoTracking()
            .CountAsync(r => r.DamageNeedsApproval && r.DamageApprovedBy == null && r.DamageApprovalReason != null, cancellationToken);

        var inventoryPending = await dbContext.InventoryAdjustmentRequests
            .AsNoTracking()
            .CountAsync(r => r.Status == InventoryAdjustmentStatus.PENDING_APPROVAL, cancellationToken);

        var inventoryTotal = await dbContext.InventoryAdjustmentRequests
            .AsNoTracking()
            .CountAsync(cancellationToken);

        var inventoryApproved = await dbContext.InventoryAdjustmentRequests
            .AsNoTracking()
            .CountAsync(r => r.Status == InventoryAdjustmentStatus.APPROVED || r.Status == InventoryAdjustmentStatus.APPLIED, cancellationToken);

        var inventoryRejected = await dbContext.InventoryAdjustmentRequests
            .AsNoTracking()
            .CountAsync(r => r.Status == InventoryAdjustmentStatus.REJECTED || r.Status == InventoryAdjustmentStatus.CANCELLED, cancellationToken);

        var approvalRequestCounts = await dbContext.ApprovalRequests
            .AsNoTracking()
            .GroupBy(a => a.Status)
            .Select(g => new { Status = g.Key, Count = g.Count() })
            .ToListAsync(cancellationToken);

        var reversalPending = approvalRequestCounts.Where(x => x.Status == ApprovalStatus.PENDING_APPROVAL).Sum(x => x.Count);
        var reversalApproved = approvalRequestCounts.Where(x => x.Status is ApprovalStatus.APPROVED or ApprovalStatus.COMPLETED).Sum(x => x.Count);
        var reversalRejected = approvalRequestCounts.Where(x => x.Status is ApprovalStatus.REJECTED or ApprovalStatus.CANCELLED).Sum(x => x.Count);
        var reversalTotal = approvalRequestCounts.Sum(x => x.Count);

        var cashVariancePending = await dbContext.CashSessions.AsNoTracking().CountAsync(x => x.Status == CashSessionStatus.PENDING_VARIANCE_APPROVAL, cancellationToken);
        var cashVarianceApproved = await dbContext.CashSessions.AsNoTracking().CountAsync(x => x.VarianceDecision == CashVarianceDecision.APPROVED, cancellationToken);
        var cashVarianceRejected = await dbContext.CashSessions.AsNoTracking().CountAsync(x => x.VarianceDecision == CashVarianceDecision.REJECTED, cancellationToken);
        var cashAdjustmentCounts = await dbContext.CashSessionAdjustments.AsNoTracking().GroupBy(x => x.Status)
            .Select(x => new { Status = x.Key, Count = x.Count() }).ToListAsync(cancellationToken);
        var cashPending = cashVariancePending + cashAdjustmentCounts.Where(x => x.Status == CashAdjustmentStatus.PENDING_APPROVAL).Sum(x => x.Count);
        var cashApproved = cashVarianceApproved + cashAdjustmentCounts.Where(x => x.Status == CashAdjustmentStatus.APPROVED).Sum(x => x.Count);
        var cashRejected = cashVarianceRejected + cashAdjustmentCounts.Where(x => x.Status == CashAdjustmentStatus.REJECTED).Sum(x => x.Count);
        var totalPending = buybackPending + damagePending + inventoryPending + reversalPending + cashPending;
        var totalAll = buybackTotal + damageTotal + inventoryTotal + reversalTotal + cashPending + cashApproved + cashRejected;
        var totalApproved = buybackApproved + damageApproved + inventoryApproved + reversalApproved + cashApproved;
        var totalRejected = buybackRejected + damageRejected + inventoryRejected + reversalRejected + cashRejected;

        return new ApprovalsOverviewStatsResponse(
            totalAll,
            totalPending,
            totalApproved,
            totalRejected,
            buybackPending,
            damagePending,
            inventoryPending,
            reversalPending,
            cashPending
        );
    }
}
