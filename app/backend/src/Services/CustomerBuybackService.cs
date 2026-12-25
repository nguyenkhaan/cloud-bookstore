using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.BuybackDto;
using backend.src.Dto.Common;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services;

public class CustomerBuybackService(
    AppDbContext dbContext,
    AuditLogService auditLogService)
{
    public Task<PagedResult<CustomerBuybackDetailResponse>> GetBuybacksAsync(
        BuybackQuery query,
        CancellationToken cancellationToken = default)
        => CustomerBuybackHelper.GetPagedAsync(dbContext, query, cancellationToken);

    public async Task<CustomerBuybackDetailResponse> GetBuybackByIdAsync(
        Guid id,
        CancellationToken cancellationToken = default)
    {
        var receipt = await dbContext.StockReceipts.AsNoTracking()
            .FirstOrDefaultAsync(
                r => r.Id == id && r.SourceType == StockReceiptSourceType.CUSTOMER_BUYBACK,
                cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thu mua sách cũ với ID '{id}'.");

        return await CustomerBuybackHelper.BuildDetailResponseAsync(dbContext, receipt, cancellationToken);
    }

    public Task<BuybackIsbnLookupResponse> LookupByIsbnAsync(
        string query,
        CancellationToken cancellationToken = default)
        => CustomerBuybackHelper.LookupByIsbnAsync(dbContext, query, cancellationToken);

    public async Task<CustomerBuybackDetailResponse> CreateBuybackAsync(
        CreateCustomerBuybackRequest request,
        bool isAdmin,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var (sellerName, sellerPhone) = CustomerBuybackHelper.ValidateSeller(request.SellerName, request.SellerPhone);
        var resolvedLines = await CustomerBuybackHelper.ValidateAndResolveLinesAsync(dbContext, request.Lines, cancellationToken);
        var customer = await CustomerBuybackHelper.ResolveOrCreateSellerCustomerAsync(
            dbContext,
            sellerName,
            sellerPhone,
            cancellationToken);

        var policy = await BuybackPolicyHelper.ReadAsync(dbContext, cancellationToken);
        var totalAmount = resolvedLines.Sum(l => l.AgreedBuyPrice * l.Quantity);
        var hasOverLimitItem = resolvedLines.Any(l => l.AgreedBuyPrice > policy.SingleItemApprovalLimit);
        var isTotalOverLimit = totalAmount > policy.SlipTotalApprovalLimit;
        var needsApproval = hasOverLimitItem || isTotalOverLimit;

        var isApprovedNow = !needsApproval || isAdmin;

        var now = DateTime.UtcNow;
        var receiptId = Guid.NewGuid();
        var code = await StockReceiptWorkflowHelper.GenerateReceiptCodeAsync(dbContext, "BUY", cancellationToken);

        var receipt = new StockReceiptModel
        {
            Id = receiptId,
            Code = code,
            SourceType = StockReceiptSourceType.CUSTOMER_BUYBACK,
            SellerId = customer.Id,
            Status = isApprovedNow ? ApprovalStatus.APPROVED : ApprovalStatus.PENDING_APPROVAL,
            TotalAmount = totalAmount,
            NeedsApproval = needsApproval,
            ApprovedBy = isApprovedNow && needsApproval ? actorId : null,
            ApprovedAt = isApprovedNow && needsApproval ? now : null,
            Note = string.IsNullOrWhiteSpace(request.ExceedReason)
                ? $"Thu mua sách cũ từ khách {sellerName} ({sellerPhone})"
                : request.ExceedReason.Trim(),
            CreatedBy = actorId,
            CreatedAt = now
        };

        var lineEntities = resolvedLines.Select(l => new StockReceiptLineModel
        {
            Id = Guid.NewGuid(),
            ReceiptId = receiptId,
            EditionId = l.Edition.Id,
            Quantity = l.Quantity,
            UnitCost = l.AgreedBuyPrice,
            ConditionGrade = l.ConditionGrade,
            Availability = BookChannelAvailability.BOTH,
            ConditionNote = l.ConditionNote,
            DisplayTitle = l.TitleName,
            ExpectedSellingPrice = l.ExpectedSellingPrice > 0 ? l.ExpectedSellingPrice : null
        }).ToList();

        dbContext.StockReceipts.Add(receipt);
        dbContext.StockReceiptLines.AddRange(lineEntities);
        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                isApprovedNow ? "BUYBACK_APPROVED" : "BUYBACK_APPROVAL_CREATE",
                CustomerBuybackHelper.ApprovalAuditEntityType,
                receipt.Id,
                null,
                new
                {
                    receipt.Code,
                    SellerName = sellerName,
                    SellerPhone = sellerPhone,
                    receipt.TotalAmount,
                    receipt.NeedsApproval,
                    Status = receipt.Status.ToString()
                },
                receipt.Note,
                effectiveAuditCtx),
            cancellationToken);

        if (request.CompleteImmediately)
        {
            if (receipt.Status == ApprovalStatus.PENDING_APPROVAL)
            {
                throw new ConflictException(
                    "Phiếu thu mua vượt hạn mức đang chờ Admin phê duyệt, chưa thể chi tiền và sinh mã vạch ngay.");
            }

            return await CompleteBuybackAsync(
                receipt.Id,
                new CompleteCustomerBuybackRequest(request.PayoutMethod, receipt.Note),
                isAdmin,
                effectiveAuditCtx,
                cancellationToken);
        }

        return await CustomerBuybackHelper.BuildDetailResponseAsync(dbContext, receipt, cancellationToken);
    }

    public async Task<CustomerBuybackDetailResponse> CompleteBuybackAsync(
        Guid id,
        CompleteCustomerBuybackRequest request,
        bool isAdmin,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);
        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var receipt = await dbContext.StockReceipts
            .FirstOrDefaultAsync(
                r => r.Id == id && r.SourceType == StockReceiptSourceType.CUSTOMER_BUYBACK,
                cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thu mua sách cũ với ID '{id}'.");

        if (receipt.Status == ApprovalStatus.COMPLETED)
        {
            throw new ConflictException($"Phiếu thu mua '{receipt.Code}' đã được chi tiền và sinh mã vạch trước đó.");
        }

        if (receipt.Status is ApprovalStatus.REJECTED or ApprovalStatus.CANCELLED)
        {
            throw new ConflictException($"Phiếu thu mua '{receipt.Code}' đang ở trạng thái {receipt.Status}, không thể chi tiền.");
        }

        if (receipt.Status == ApprovalStatus.PENDING_APPROVAL && !isAdmin)
        {
            throw new ConflictException(
                "Phiếu thu mua có sách vượt hạn mức đang chờ Admin duyệt giá trước khi chi tiền.");
        }

        var lines = await dbContext.StockReceiptLines
            .Where(l => l.ReceiptId == receipt.Id)
            .ToListAsync(cancellationToken);

        var totalCopies = lines.Sum(l => l.Quantity);
        var barcodes = await StockReceiptWorkflowHelper.NextBarcodesAsync(dbContext, totalCopies, cancellationToken);
        var barcodeCursor = 0;
        var now = DateTime.UtcNow;

        var newCopies = new List<BookCopyModel>(totalCopies);
        foreach (var line in lines)
        {
            var (_, encodedSelling) = CustomerBuybackHelper.ParseEncodedConditionNote(line.ConditionNote);
            long? sellingPrice = line.ExpectedSellingPrice is > 0
                ? line.ExpectedSellingPrice.Value
                : (encodedSelling is > 0 ? encodedSelling.Value : null);

            for (var i = 0; i < line.Quantity; i++)
            {
                newCopies.Add(new BookCopyModel
                {
                    Id = Guid.NewGuid(),
                    CopyBarcode = barcodes[barcodeCursor++],
                    EditionId = line.EditionId,
                    ReceiptLineId = line.Id,
                    Availability = line.Availability,
                    Status = BookCopyStatus.PENDING_RECEIPT,
                    ConditionGrade = line.ConditionGrade,
                    ConditionNote = line.ConditionNote,
                    CostPrice = line.UnitCost,
                    SellingPrice = sellingPrice,
                    RentalRate = null,
                    CreatedAt = now
                });
            }
        }

        var openSession = await dbContext.CashSessions.AsNoTracking()
            .Where(s => s.Status == CashSessionStatus.OPEN)
            .OrderByDescending(s => s.OpenedAt)
            .FirstOrDefaultAsync(cancellationToken);

        if (request.PayoutMethod == PaymentMethod.CASH)
        {
            if (openSession is null)
            {
                throw new ConflictException("Chưa có ca két nào đang mở. Vui lòng mở ca két trước khi chi tiền mặt thu mua.");
            }
            openSession = await CashSessionBalanceHelper.LockAsync(dbContext, openSession.Id, cancellationToken);
            if (openSession?.Status != CashSessionStatus.OPEN) throw new ConflictException("Ca két không còn mở.");
            var balance = await CashSessionBalanceHelper.CalculateAsync(dbContext, openSession, cancellationToken);
            CashSessionBalanceHelper.EnsureSufficientBalance(balance.TheoreticalBalance, receipt.TotalAmount);
        }

        var paymentCount = await dbContext.Payments.CountAsync(cancellationToken);
        var paymentNo = $"PAY-BUY-{(paymentCount + 1):D5}";
        paymentNo = paymentNo[..Math.Min(20, paymentNo.Length)];
        while (await dbContext.Payments.AsNoTracking().AnyAsync(p => p.PaymentNo == paymentNo, cancellationToken))
        {
            paymentCount++;
            paymentNo = $"PAY-BUY-{(paymentCount + 1):D5}";
            paymentNo = paymentNo[..Math.Min(20, paymentNo.Length)];
        }

        var payment = new PaymentModel
        {
            Id = Guid.NewGuid(),
            PaymentNo = paymentNo,
            IdempotencyKey = $"buyback-{receipt.Id:N}",
            Direction = PaymentDirection.OUT,
            PaymentType = PaymentType.BUYBACK,
            Method = request.PayoutMethod,
            Amount = receipt.TotalAmount,
            Status = PaymentStatus.SUCCEEDED,
            CashSessionId = request.PayoutMethod == PaymentMethod.CASH ? openSession?.Id : null,
            StockReceiptId = receipt.Id,
            CreatedBy = actorId,
            CreatedAt = now,
            PaidAt = now
        };

        if (receipt.ApprovedBy is null && receipt.NeedsApproval)
        {
            receipt.ApprovedBy = actorId;
            receipt.ApprovedAt = now;
        }

        receipt.Status = ApprovalStatus.COMPLETED;
        receipt.CompletedAt = now;

        dbContext.BookCopies.AddRange(newCopies);
        dbContext.Payments.Add(payment);
        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "BUYBACK_COMPLETED",
                CustomerBuybackHelper.ApprovalAuditEntityType,
                receipt.Id,
                null,
                new
                {
                    receipt.Code,
                    receipt.TotalAmount,
                    PayoutMethod = request.PayoutMethod.ToString(),
                    payment.PaymentNo,
                    GeneratedCopyCount = newCopies.Count,
                    FirstBarcode = newCopies.FirstOrDefault()?.CopyBarcode,
                    LastBarcode = newCopies.LastOrDefault()?.CopyBarcode
                },
                $"Hoàn tất thu mua {receipt.Code}, chi {receipt.TotalAmount:N0}đ và sinh {newCopies.Count} mã CopyBarcode (chờ kho định giá và kích hoạt)",
                effectiveAuditCtx),
            cancellationToken);

        if (transaction is not null) await transaction.CommitAsync(cancellationToken);
        return await CustomerBuybackHelper.BuildDetailResponseAsync(dbContext, receipt, cancellationToken);
    }

    public const string BuybackReversalSourceEntityType = "StockReceipt";
    public const string BuybackReversalRequestType = "ĐẢO_THU_MUA";

    public async Task<ApprovalRequestModel> RequestReversalAsync(
        Guid buybackId,
        RequestBuybackReversalRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(request.Reason))
        {
            throw new BadRequestException("Bắt buộc phải nhập lý do yêu cầu đảo phiếu thu mua.");
        }

        var actorId = await StockReceiptValidator.ResolveActorIdAsync(dbContext, auditContext, cancellationToken);
        var effectiveAuditCtx = new AuditLogContext(actorId, auditContext.IpAddress);

        var receipt = await dbContext.StockReceipts.AsNoTracking()
            .FirstOrDefaultAsync(r => r.Id == buybackId && r.SourceType == StockReceiptSourceType.CUSTOMER_BUYBACK, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thu mua sách cũ với ID '{buybackId}'.");

        if (receipt.Status != ApprovalStatus.COMPLETED)
        {
            throw new ConflictException($"Chỉ có thể yêu cầu đảo phiếu thu mua đã hoàn tất chi tiền (trạng thái hiện tại: {receipt.Status}).");
        }

        var lineIds = await dbContext.StockReceiptLines.AsNoTracking()
            .Where(l => l.ReceiptId == buybackId)
            .Select(l => l.Id)
            .ToListAsync(cancellationToken);

        var copies = lineIds.Count == 0
            ? []
            : await dbContext.BookCopies.AsNoTracking()
                .Where(c => lineIds.Contains(c.ReceiptLineId))
                .ToListAsync(cancellationToken);

        var blockedCopy = copies.FirstOrDefault(c => c.Status is BookCopyStatus.SOLD or BookCopyStatus.RENTED);
        if (blockedCopy is not null)
        {
            throw new ConflictException(
                $"Không thể đảo phiếu thu mua '{receipt.Code}' vì bản sách '{blockedCopy.CopyBarcode}' đang ở trạng thái {blockedCopy.Status}.");
        }

        var hasPending = await dbContext.ApprovalRequests.AsNoTracking()
            .AnyAsync(a =>
                a.SourceEntityType == BuybackReversalSourceEntityType &&
                a.SourceEntityId == buybackId &&
                a.Status == ApprovalStatus.PENDING_APPROVAL, cancellationToken);

        if (hasPending)
        {
            throw new ConflictException($"Phiếu thu mua '{receipt.Code}' đã có yêu cầu đảo đang chờ Admin phê duyệt.");
        }

        var now = DateTime.UtcNow;
        var approval = new ApprovalRequestModel
        {
            Id = Guid.NewGuid(),
            RequestType = BuybackReversalRequestType,
            SourceEntityType = BuybackReversalSourceEntityType,
            SourceEntityId = receipt.Id,
            ReferenceCode = receipt.Code,
            TitleName = $"Đảo phiếu thu mua {receipt.Code} ({copies.Count} bản)",
            Amount = receipt.TotalAmount,
            Reason = request.Reason.Trim(),
            Status = ApprovalStatus.PENDING_APPROVAL,
            RequestedBy = actorId,
            RequestedAt = now
        };

        dbContext.ApprovalRequests.Add(approval);
        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "REVERSAL_CREATED",
                "DISPOSAL_REVERSAL_APPROVAL",
                approval.Id,
                null,
                new { approval.RequestType, approval.ReferenceCode, approval.Amount },
                approval.Reason,
                effectiveAuditCtx),
            cancellationToken);

        return approval;
    }

    public async Task<CustomerBuybackDetailResponse> ExecuteReversalAsync(
        Guid buybackId,
        Guid adminActorId,
        string? reason,
        AuditLogContext auditContext,
        CancellationToken cancellationToken = default)
    {
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(dbContext, cancellationToken);
        var now = DateTime.UtcNow;

        var receipt = await dbContext.StockReceipts
            .FirstOrDefaultAsync(r => r.Id == buybackId && r.SourceType == StockReceiptSourceType.CUSTOMER_BUYBACK, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thu mua sách cũ với ID '{buybackId}'.");

        if (receipt.Status != ApprovalStatus.COMPLETED)
        {
            throw new ConflictException($"Phiếu thu mua '{receipt.Code}' không ở trạng thái COMPLETED nên không thể đảo.");
        }

        var lineIds = await dbContext.StockReceiptLines.AsNoTracking()
            .Where(l => l.ReceiptId == buybackId)
            .Select(l => l.Id)
            .ToListAsync(cancellationToken);

        var copies = lineIds.Count == 0
            ? []
            : await dbContext.BookCopies
                .Where(c => lineIds.Contains(c.ReceiptLineId))
                .ToListAsync(cancellationToken);

        var blockedCopy = copies.FirstOrDefault(c => c.Status is BookCopyStatus.SOLD or BookCopyStatus.RENTED);
        if (blockedCopy is not null)
        {
            throw new ConflictException(
                $"Không thể đảo phiếu thu mua '{receipt.Code}' vì bản sách '{blockedCopy.CopyBarcode}' đang ở trạng thái {blockedCopy.Status}.");
        }

        var originalPayment = await dbContext.Payments.AsNoTracking()
            .Where(p => p.StockReceiptId == buybackId && p.Direction == PaymentDirection.OUT && p.Status == PaymentStatus.SUCCEEDED)
            .OrderByDescending(p => p.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);

        var refundMethod = originalPayment?.Method ?? PaymentMethod.CASH;
        Guid? cashSessionId = null;
        if (refundMethod == PaymentMethod.CASH)
        {
            var openSession = await dbContext.CashSessions.AsNoTracking()
                .Where(s => s.Status == CashSessionStatus.OPEN)
                .OrderByDescending(s => s.OpenedAt)
                .FirstOrDefaultAsync(cancellationToken)
                ?? throw new ConflictException("Chưa có ca két nào đang mở. Vui lòng mở ca két trước khi hoàn tiền mặt đảo phiếu thu mua.");
            cashSessionId = openSession.Id;
        }

        foreach (var copy in copies)
        {
            copy.Status = BookCopyStatus.DISCONTINUED;
        }

        var paymentCount = await dbContext.Payments.CountAsync(cancellationToken);
        var paymentNo = $"PAY-BREV-{(paymentCount + 1):D5}";
        paymentNo = paymentNo[..Math.Min(20, paymentNo.Length)];
        while (await dbContext.Payments.AsNoTracking().AnyAsync(p => p.PaymentNo == paymentNo, cancellationToken))
        {
            paymentCount++;
            paymentNo = $"PAY-BREV-{(paymentCount + 1):D5}";
            paymentNo = paymentNo[..Math.Min(20, paymentNo.Length)];
        }
        var reversalPayment = new PaymentModel
        {
            Id = Guid.NewGuid(),
            PaymentNo = paymentNo,
            IdempotencyKey = $"buyback-reversal-{receipt.Id:N}",
            Direction = PaymentDirection.IN,
            PaymentType = PaymentType.BUYBACK,
            Method = refundMethod,
            Amount = receipt.TotalAmount,
            Status = PaymentStatus.SUCCEEDED,
            CashSessionId = cashSessionId,
            StockReceiptId = receipt.Id,
            CreatedBy = adminActorId,
            CreatedAt = now,
            PaidAt = now
        };

        receipt.Status = ApprovalStatus.CANCELLED;
        dbContext.Payments.Add(reversalPayment);
        await dbContext.SaveChangesAsync(cancellationToken);

        await auditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "BUYBACK_REVERSED",
                CustomerBuybackHelper.ApprovalAuditEntityType,
                receipt.Id,
                new { receipt.Code, Status = ApprovalStatus.COMPLETED.ToString(), receipt.TotalAmount },
                new
                {
                    receipt.Code,
                    Status = receipt.Status.ToString(),
                    ReversalPaymentNo = reversalPayment.PaymentNo,
                    DiscontinuedBarcodes = copies.Select(c => c.CopyBarcode).ToList()
                },
                string.IsNullOrWhiteSpace(reason) ? $"Đảo phiếu thu mua {receipt.Code}" : reason.Trim(),
                new AuditLogContext(adminActorId, auditContext.IpAddress)),
            cancellationToken);

        if (transaction is not null) await transaction.CommitAsync(cancellationToken);
        return await CustomerBuybackHelper.BuildDetailResponseAsync(dbContext, receipt, cancellationToken);
    }
}
