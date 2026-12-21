using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.RentalDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Helpers;

internal static class RentalReturnWorkflowHelper
{
    internal sealed record WorkflowDependencies(
        AppDbContext DbContext,
        AuditLogService AuditLogService,
        SystemSettingsService SystemSettingsService,
        MembershipService MembershipService,
        DateTime NowUtc);

    internal static async Task<RentalDetailResponse> ExtendAsync(
        WorkflowDependencies deps,
        Guid slipId,
        ExtendRentalRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken)
    {
        var db = deps.DbContext;
        var actorId = await RentalValidator.ResolveActorIdAsync(db, auditContext, cancellationToken);
        var note = RentalValidator.NormalizeOptionalText(request.Note, "Ghi chú gia hạn");

        var slip = await db.RentalSlips.FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");

        if (slip.Status != RentalSlipStatus.ACTIVE)
        {
            throw new ConflictException(
                $"Chỉ có thể gia hạn phiếu thuê đang ở trạng thái ACTIVE (hiện tại: {slip.Status}).");
        }

        var customer = await db.Customers.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng của phiếu thuê '{slip.SlipNo}'.");

        RentalValidator.EnsureCustomerNotFlagged(customer, ", không thể gia hạn");

        var unpaidAmount = await RentalValidator.CalculateUnpaidObligationAsync(db, customer.Id, cancellationToken);
        if (unpaidAmount > 0)
        {
            throw new ConflictException(
                $"Khách hàng đang có nghĩa vụ chưa thanh toán ({unpaidAmount:N0} VNĐ), không thể gia hạn.");
        }

        var lines = await db.RentalLines
            .Where(l => l.SlipId == slip.Id && l.Status == RentalLineStatus.RENTING)
            .OrderBy(l => l.Id)
            .ToListAsync(cancellationToken);
        if (lines.Count == 0)
        {
            throw new ConflictException($"Phiếu thuê '{slip.SlipNo}' không còn bản sách nào đang cho thuê để gia hạn.");
        }

        var policy = await deps.SystemSettingsService.GetRentalPolicyAsync(cancellationToken);
        if (request.DaysAdded <= 0 || request.DaysAdded > policy.ExtensionDaysPerTime)
        {
            throw new BadRequestException(
                $"Số ngày gia hạn mỗi lần phải từ 1 đến {policy.ExtensionDaysPerTime} ngày.");
        }

        if (lines.Any(l => l.DueAt < deps.NowUtc))
        {
            throw new ConflictException("Phiếu đã quá hạn, không được gia hạn.");
        }

        if (lines.Any(l => l.ExtensionCount >= policy.MaxExtensions))
        {
            throw new ConflictException($"Phiếu đã đạt tối đa {policy.MaxExtensions} lần gia hạn.");
        }

        await using var transaction = await RentalWorkflowHelper.BeginTransactionIfRelationalAsync(db, cancellationToken);

        var auditSnapshots = ApplyExtensionToLines(db, lines, request.DaysAdded, actorId, deps.NowUtc);

        await RentalValidator.SaveChangesHandlingConflictAsync(
            db,
            "Không thể gia hạn do xung đột lượt gia hạn đồng thời. Vui lòng tải lại phiếu và thử lại.",
            cancellationToken);

        if (transaction != null)
        {
            await transaction.CommitAsync(cancellationToken);
        }

        await deps.AuditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "RENTAL_SLIP_EXTEND",
                RentalService.AuditEntityType,
                slip.Id,
                null,
                new { slip.SlipNo, request.DaysAdded, Lines = auditSnapshots },
                note ?? $"Gia hạn phiếu thuê {slip.SlipNo} thêm {request.DaysAdded} ngày tại quầy",
                new AuditLogContext(actorId, auditContext.IpAddress)),
            cancellationToken);

        return await RentalQueryHelper.BuildDetailResponseAsync(
            db,
            deps.SystemSettingsService,
            new RentalQueryHelper.DetailQuerySpec(slip.Id, PreviewDays: null, deps.NowUtc),
            cancellationToken);
    }

    internal static async Task<ReturnSettlementResponse> SettleReturnAsync(
        WorkflowDependencies deps,
        Guid slipId,
        SettleReturnRequest request,
        AuditLogContext auditContext,
        CancellationToken cancellationToken)
    {
        var db = deps.DbContext;
        var actorId = await RentalValidator.ResolveActorIdAsync(db, auditContext, cancellationToken);
        var idempotencyKey = RentalValidator.RequireIdempotencyKey(request.IdempotencyKey, "quyết toán trả sách");
        var bankReference = RentalValidator.NormalizeOptionalText(
            request.BankReference, "Mã tham chiếu chuyển khoản", RentalValidator.MaxBankReferenceLength);

        var existingPayment = await RentalWorkflowHelper.FindMatchingIdempotentPaymentAsync(
            db,
            new RentalWorkflowHelper.IdempotencyLookup(
                idempotencyKey,
                slipId,
                [PaymentType.DEPOSIT_REFUND, PaymentType.RETURN_CHARGE],
                RequireReturnId: true),
            cancellationToken);
        if (existingPayment != null)
        {
            return await RentalQueryHelper.BuildSettledReturnResponseAsync(
                db, slipId, existingPayment.ReturnId!.Value, existingPayment, cancellationToken);
        }

        var quote = await RentalReturnEvaluator.EvaluateAsync(
            db,
            deps.SystemSettingsService,
            new RentalReturnEvaluator.EvaluationRequestSpec(slipId, request.Items, deps.NowUtc),
            cancellationToken);

        if (!quote.CanSettle)
        {
            throw new ConflictException(string.Join(" ", quote.BlockingReasons));
        }

        var requiresPayment = quote.RefundAmount > 0 || quote.AdditionalAmountDue > 0;
        ValidateSettlementPayment(request, quote, requiresPayment);

        var existingReturn = await db.Returns.AsNoTracking()
            .FirstOrDefaultAsync(r => r.SlipId == slipId, cancellationToken);
        if (existingReturn != null)
        {
            throw new ConflictException($"Phiếu thuê '{quote.SlipNo}' đã có lượt trả '{existingReturn.ReturnNo}'.");
        }

        await using var transaction = await RentalWorkflowHelper.BeginTransactionIfRelationalAsync(db, cancellationToken);

        var slip = await db.RentalSlips.FirstOrDefaultAsync(s => s.Id == slipId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy phiếu thuê với ID '{slipId}'.");
        if (slip.Status != RentalSlipStatus.ACTIVE)
        {
            throw new ConflictException(
                $"Phiếu thuê '{slip.SlipNo}' đang ở trạng thái {slip.Status}, không thể quyết toán trả sách.");
        }

        var customer = await db.Customers.FirstOrDefaultAsync(c => c.Id == slip.CustomerId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy khách hàng của phiếu thuê '{slip.SlipNo}'.");
        var previousTier = await RentalValidator.RequireTierAsync(db, customer.TierId, cancellationToken);

        var bookReturn = new ReturnModel
        {
            Id = Guid.NewGuid(),
            ReturnNo = await RentalWorkflowHelper.GenerateReturnNoAsync(db, deps.NowUtc, cancellationToken),
            SlipId = slip.Id,
            Status = ReturnStatus.SETTLED,
            ReturnedAt = deps.NowUtc,
            SettledAt = deps.NowUtc,
            CreatedBy = actorId
        };
        db.Returns.Add(bookReturn);

        await ApplyReturnToLinesAndCopiesAsync(db, slip.Id, bookReturn.Id, quote.Lines, cancellationToken);

        PaymentModel? payment = null;
        if (requiresPayment)
        {
            var isRefund = quote.RefundAmount > 0;
            payment = await RentalWorkflowHelper.CreateSucceededPaymentAsync(
                db,
                new RentalWorkflowHelper.PaymentCreationSpec(
                    NumberTag: isRefund ? "REF" : "CHG",
                    idempotencyKey,
                    isRefund ? PaymentDirection.OUT : PaymentDirection.IN,
                    isRefund ? PaymentType.DEPOSIT_REFUND : PaymentType.RETURN_CHARGE,
                    request.SettlementMethod!.Value,
                    isRefund ? quote.RefundAmount : quote.AdditionalAmountDue,
                    slip.Id,
                    bookReturn.Id,
                    request.CashReceived,
                    bankReference,
                    actorId,
                    deps.NowUtc),
                cancellationToken);
        }

        slip.Status = RentalSlipStatus.RETURNED;
        slip.ClosedAt = deps.NowUtc;

        customer.EligibleSpend += quote.EligibleSpendGain;
        var resolvedTier = await deps.MembershipService.ResolveTierAsync(customer.EligibleSpend, cancellationToken);
        var tierChanged = customer.TierId != resolvedTier.Id;
        if (tierChanged)
        {
            customer.TierId = resolvedTier.Id;
        }

        await RentalValidator.SaveChangesHandlingConflictAsync(
            db,
            "Xung đột dữ liệu khi quyết toán trả sách (phiếu đã được trả hoặc trùng IdempotencyKey).",
            cancellationToken);

        if (transaction != null)
        {
            await transaction.CommitAsync(cancellationToken);
        }

        await deps.AuditLogService.CreateAuditLogEntryAsync(
            new CreateAuditLogEntry(
                "RENTAL_SLIP_RETURN_SETTLED",
                RentalService.AuditEntityType,
                slip.Id,
                new { Status = nameof(RentalSlipStatus.ACTIVE), PreviousTier = previousTier.Name.ToString() },
                new
                {
                    slip.SlipNo,
                    bookReturn.ReturnNo,
                    Status = slip.Status.ToString(),
                    quote.TotalDeposit,
                    quote.TotalObligation,
                    quote.RefundAmount,
                    quote.AdditionalAmountDue,
                    quote.EligibleSpendGain,
                    NewEligibleSpend = customer.EligibleSpend,
                    NewTier = resolvedTier.Name.ToString(),
                    PaymentNo = payment?.PaymentNo,
                    PaymentType = payment?.PaymentType.ToString()
                },
                $"Quyết toán và đóng phiếu thuê {slip.SlipNo} ({bookReturn.ReturnNo})",
                new AuditLogContext(actorId, auditContext.IpAddress)),
            cancellationToken);

        return new ReturnSettlementResponse(
            bookReturn.Id,
            bookReturn.ReturnNo,
            slip.Id,
            slip.SlipNo,
            bookReturn.Status,
            bookReturn.ReturnedAt,
            bookReturn.SettledAt!.Value,
            quote,
            payment is null ? null : RentalResponseMapper.MapPayment(payment),
            customer.EligibleSpend,
            previousTier.Name,
            resolvedTier.Name,
            tierChanged);
    }

    private static List<object> ApplyExtensionToLines(
        AppDbContext db,
        List<RentalLineModel> lines,
        short daysAdded,
        Guid actorId,
        DateTime nowUtc)
    {
        var snapshots = new List<object>(lines.Count);
        foreach (var line in lines)
        {
            var oldDueAt = line.DueAt;
            var newDueAt = oldDueAt.AddDays(daysAdded);
            var extensionFee = RentalPricingHelper.CalculateDiscountedFee(daysAdded, line.DailyRate, line.RentDiscountPct);
            var nextSeq = (short)(line.ExtensionCount + 1);

            db.RentalExtensions.Add(new RentalExtensionModel
            {
                Id = Guid.NewGuid(),
                RentalLineId = line.Id,
                Seq = nextSeq,
                ExtendedAt = nowUtc,
                DaysAdded = daysAdded,
                ExtensionFee = extensionFee,
                LatePenaltyLocked = 0L,
                OldDueAt = oldDueAt,
                NewDueAt = newDueAt,
                PerformedBy = actorId
            });

            line.ExtensionCount = nextSeq;
            line.TotalDays = (short)(line.TotalDays + daysAdded);
            line.DueAt = newDueAt;
            line.ExtensionFeeTotal += extensionFee;

            snapshots.Add(new
            {
                line.Id,
                line.CopyId,
                Seq = nextSeq,
                OldDueAt = oldDueAt,
                NewDueAt = newDueAt,
                DaysAdded = daysAdded,
                ExtensionFee = extensionFee
            });
        }

        return snapshots;
    }

    private static void ValidateSettlementPayment(
        SettleReturnRequest request,
        ReturnQuoteResponse quote,
        bool requiresPayment)
    {
        if (!requiresPayment)
        {
            return;
        }

        if (request.SettlementMethod is null || !Enum.IsDefined(request.SettlementMethod.Value))
        {
            throw new BadRequestException("Vui lòng chọn phương thức thanh toán/hoàn cọc hợp lệ (CASH hoặc BANK_TRANSFER).");
        }

        if (quote.AdditionalAmountDue > 0 &&
            request.SettlementMethod == PaymentMethod.CASH &&
            request.CashReceived.HasValue &&
            request.CashReceived.Value < quote.AdditionalAmountDue)
        {
            throw new BadRequestException(
                $"Tiền khách đưa ({request.CashReceived.Value:N0} VNĐ) nhỏ hơn số tiền cần thu bổ sung ({quote.AdditionalAmountDue:N0} VNĐ).");
        }
    }

    private static async Task ApplyReturnToLinesAndCopiesAsync(
        AppDbContext db,
        Guid slipId,
        Guid returnId,
        IReadOnlyList<ReturnLineQuoteItemResponse> lineQuotes,
        CancellationToken cancellationToken)
    {
        var lines = await db.RentalLines
            .Where(l => l.SlipId == slipId && l.Status == RentalLineStatus.RENTING)
            .ToDictionaryAsync(l => l.Id, cancellationToken);

        var copyIds = lines.Values.Select(l => l.CopyId).ToArray();
        var copies = await db.BookCopies
            .Where(c => copyIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, cancellationToken);

        foreach (var lineQuote in lineQuotes)
        {
            if (!lines.TryGetValue(lineQuote.RentalLineId, out var line))
            {
                throw new ConflictException($"Dòng thuê '{lineQuote.CopyBarcode}' không còn ở trạng thái RENTING.");
            }

            line.ReturnId = returnId;
            line.CopyCondition = lineQuote.Condition;
            line.DamageLevelId = null;
            line.DamageNote = lineQuote.DamageNote;
            line.LateDays = lineQuote.LateDays;
            line.ChargedRentFee = lineQuote.ChargedRentFee;
            line.ChargedExtensionFee = lineQuote.ChargedExtensionFee;
            line.ChargedLatePenalty = lineQuote.ChargedLatePenalty;
            line.ChargedDamagePenalty = lineQuote.ChargedDamagePenalty;
            line.LostRetainedAmount = lineQuote.LostRetainedAmount;
            line.RefundAmount = Math.Max(0L, lineQuote.LineNetSettlement);
            line.AdditionalAmountDue = Math.Max(0L, -lineQuote.LineNetSettlement);
            line.AdditionalAmountPaid = line.AdditionalAmountDue;
            line.Status = lineQuote.Condition == CopyCondition.LOST
                ? RentalLineStatus.LOST
                : RentalLineStatus.RETURNED;

            if (copies.TryGetValue(line.CopyId, out var copy))
            {
                copy.Status = lineQuote.CopyStatusAfter;
            }
        }
    }
}
