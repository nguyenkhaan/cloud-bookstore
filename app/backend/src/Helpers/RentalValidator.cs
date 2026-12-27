using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace backend.src.Helpers;

internal static class RentalValidator
{
    internal const int MaxIdempotencyKeyLength = 80;
    internal const int MaxBankReferenceLength = 80;
    internal const int MaxTextNoteLength = 500;

    internal static async Task<Guid> ResolveActorIdAsync(
        AppDbContext dbContext,
        AuditLogContext auditContext,
        CancellationToken cancellationToken)
    {
        if (auditContext.ActorId is not Guid actorId || actorId == Guid.Empty)
        {
            throw new ForbiddenException("Không xác định được danh tính nhân viên thực hiện giao dịch.");
        }

        var exists = await dbContext.Employees.AsNoTracking()
            .AnyAsync(e => e.Id == actorId, cancellationToken);
        if (!exists)
        {
            throw new ForbiddenException("Tài khoản nhân viên thực hiện giao dịch không tồn tại.");
        }

        return actorId;
    }

    internal static async Task<MembershipTierModel> RequireTierAsync(
        AppDbContext dbContext,
        Guid tierId,
        CancellationToken cancellationToken)
        => await dbContext.MembershipTiers.AsNoTracking()
               .FirstOrDefaultAsync(t => t.Id == tierId, cancellationToken)
           ?? throw new InvalidOperationException($"Không tìm thấy cấu hình hạng thành viên '{tierId}'.");

    internal static void ValidateCustomerProfile(CustomerModel customer)
    {
        if (string.IsNullOrWhiteSpace(customer.FullName) || string.IsNullOrWhiteSpace(customer.Phone))
        {
            throw new BadRequestException("Khách hàng thuê sách phải có đầy đủ họ tên và số điện thoại.");
        }
    }

    internal static void ValidateRentalDays(short rentalDays, MembershipTierModel tier)
    {
        if (rentalDays <= 0 || rentalDays > tier.MaxRentalDays)
        {
            throw new BadRequestException(
                $"Số ngày thuê phải từ 1 đến {tier.MaxRentalDays} ngày theo hạn mức hạng {tier.Name}.");
        }
    }

    internal static string RequireIdempotencyKey(string? rawKey, string actionLabel)
    {
        var key = rawKey?.Trim();
        if (string.IsNullOrWhiteSpace(key))
        {
            throw new BadRequestException($"Thiếu IdempotencyKey cho giao dịch {actionLabel}.");
        }

        if (key.Length > MaxIdempotencyKeyLength)
        {
            throw new BadRequestException($"IdempotencyKey không được vượt quá {MaxIdempotencyKeyLength} ký tự.");
        }

        return key;
    }

    internal static string? NormalizeOptionalText(string? rawText, string fieldLabel, int maxLength = MaxTextNoteLength)
    {
        if (string.IsNullOrWhiteSpace(rawText))
        {
            return null;
        }

        var trimmed = rawText.Trim();
        if (trimmed.Length > maxLength)
        {
            throw new BadRequestException($"{fieldLabel} không được vượt quá {maxLength} ký tự.");
        }

        return trimmed;
    }

    internal static void ValidateCopyEligibleForRental(BookCopyModel copy)
    {
        if (copy.Status != BookCopyStatus.AVAILABLE)
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' đang ở trạng thái {copy.Status}, không thể đưa vào phiếu thuê.");
        }

        if (copy.Availability is not (BookChannelAvailability.BOTH or BookChannelAvailability.RENTAL_ONLY))
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' không được phép cho thuê (kênh hiện tại: {copy.Availability}).");
        }

        if (copy.SellingPrice is not > 0)
        {
            throw new BadRequestException(
                $"Bản sách '{copy.CopyBarcode}' chưa có giá bán thực tế hợp lệ để tính cọc 100%.");
        }

        if (copy.RentalRate is not > 0)
        {
            throw new BadRequestException(
                $"Bản sách '{copy.CopyBarcode}' chưa có đơn giá thuê hợp lệ (RentalRate phải > 0).");
        }
    }

    internal const int MaxNationalIdLength = 20;
    internal const int MaxAddressLength = 500;

    internal sealed record IdentityUpdate(string? NationalId, string? Address);

    /// <summary>Trims identity sent with a deposit; blank values leave the stored profile unchanged.</summary>
    internal static IdentityUpdate? NormalizeIdentityUpdate(string? nationalId, string? address)
    {
        var id = string.IsNullOrWhiteSpace(nationalId) ? null : nationalId.Trim();
        var addr = string.IsNullOrWhiteSpace(address) ? null : address.Trim();
        if (id is null && addr is null) return null;
        if (id is { Length: > MaxNationalIdLength })
            throw new BadRequestException($"CCCD/CMND tối đa {MaxNationalIdLength} ký tự.");
        if (addr is { Length: > MaxAddressLength })
            throw new BadRequestException($"Địa chỉ tối đa {MaxAddressLength} ký tự.");
        return new IdentityUpdate(id, addr);
    }

    internal static void ValidateIdentityRequirementForDeposit(CustomerModel customer, long totalDeposit)
    {
        if (totalDeposit <= RentalPricingHelper.IdentityVerificationThresholdVnd)
        {
            return;
        }

        var missingFields = new List<string>();
        if (string.IsNullOrWhiteSpace(customer.NationalId))
        {
            missingFields.Add("CCCD/CMND (NationalId)");
        }

        if (string.IsNullOrWhiteSpace(customer.Address))
        {
            missingFields.Add("địa chỉ hiện tại (Address)");
        }

        if (missingFields.Count > 0)
        {
            throw new BadRequestException(
                $"Tổng giá trị sách vượt {RentalPricingHelper.IdentityVerificationThresholdVnd:N0} VNĐ, " +
                $"yêu cầu cập nhật đầy đủ {string.Join(" và ", missingFields)} cho khách hàng trước khi giao sách.");
        }
    }

    internal static void EnsureCustomerNotFlagged(CustomerModel customer, string actionSuffix = "")
    {
        if (!customer.IsFlagged)
        {
            return;
        }

        var reason = string.IsNullOrWhiteSpace(customer.FlagReason)
            ? string.Empty
            : $" ({customer.FlagReason.Trim()})";
        throw new ConflictException($"Khách hàng đang bị chặn thuê sách{reason}{actionSuffix}.");
    }

    internal static async Task EnsureCustomerEligibleForRentalAsync(
        AppDbContext dbContext,
        CustomerEligibilityCheck check,
        CancellationToken cancellationToken)
    {
        EnsureCustomerNotFlagged(check.Customer);

        var overdueCutoffUtc = check.NowUtc.AddHours(-Math.Max(0, check.GracePeriodHours));
        var hasOverdueSlip = await (
            from line in dbContext.RentalLines.AsNoTracking()
            join slip in dbContext.RentalSlips.AsNoTracking() on line.SlipId equals slip.Id
            where slip.CustomerId == check.Customer.Id &&
                  slip.Status == RentalSlipStatus.ACTIVE &&
                  line.Status == RentalLineStatus.RENTING &&
                  line.DueAt < overdueCutoffUtc
            select line.Id)
            .AnyAsync(cancellationToken);

        if (hasOverdueSlip)
        {
            throw new ConflictException("Khách hàng đang có phiếu thuê quá hạn, không thể lập phiếu thuê mới.");
        }

        var unpaidAmount = await CalculateUnpaidObligationAsync(dbContext, check.Customer.Id, cancellationToken);
        if (unpaidAmount > 0)
        {
            throw new ConflictException(
                $"Khách hàng còn nghĩa vụ tài chính chưa thanh toán ({unpaidAmount:N0} VNĐ), không thể thuê mới.");
        }

        var heldBookCount = await CountHeldBooksAsync(dbContext, check.Customer.Id, cancellationToken);
        if (heldBookCount + check.AdditionalBooks > check.Tier.MaxBooks)
        {
            throw new ConflictException(
                $"Khách hàng đang giữ {heldBookCount}/{check.Tier.MaxBooks} bản sách theo hạn mức hạng {check.Tier.Name}, không thể thuê thêm.");
        }
    }

    internal static async Task EnsureCopyNotLockedAsync(
        AppDbContext dbContext,
        BookCopyModel copy,
        CancellationToken cancellationToken)
    {
        var isLockedByRental = await dbContext.RentalLines.AsNoTracking()
            .AnyAsync(
                l => l.CopyId == copy.Id &&
                     (l.Status == RentalLineStatus.PENDING_DEPOSIT || l.Status == RentalLineStatus.RENTING),
                cancellationToken);
        if (isLockedByRental)
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' đang được khóa trong một phiếu thuê hiệu lực khác.");
        }

        var isLockedBySale = await dbContext.SaleInvoiceLines.AsNoTracking()
            .AnyAsync(
                l => l.CopyId == copy.Id && l.Status == SaleInvoiceLineStatus.ACTIVE,
                cancellationToken);
        if (isLockedBySale)
        {
            throw new ConflictException(
                $"Bản sách '{copy.CopyBarcode}' đang nằm trong một hóa đơn bán hiệu lực khác.");
        }
    }

    internal static Task<int> CountHeldBooksAsync(
        AppDbContext dbContext,
        Guid customerId,
        CancellationToken cancellationToken)
        => (from line in dbContext.RentalLines.AsNoTracking()
            join slip in dbContext.RentalSlips.AsNoTracking() on line.SlipId equals slip.Id
            where slip.CustomerId == customerId &&
                  slip.Status == RentalSlipStatus.ACTIVE &&
                  line.Status == RentalLineStatus.RENTING
            select line.Id)
            .CountAsync(cancellationToken);

    internal static Task<long> CalculateUnpaidObligationAsync(
        AppDbContext dbContext,
        Guid customerId,
        CancellationToken cancellationToken)
        => (from line in dbContext.RentalLines.AsNoTracking()
            join slip in dbContext.RentalSlips.AsNoTracking() on line.SlipId equals slip.Id
            join ret in dbContext.Returns.AsNoTracking() on line.ReturnId equals ret.Id into returnGroup
            from ret in returnGroup.DefaultIfEmpty()
            where slip.CustomerId == customerId &&
                  line.AdditionalAmountDue > line.AdditionalAmountPaid &&
                  (ret == null || ret.Status != ReturnStatus.CANCELLED)
            select line.AdditionalAmountDue - line.AdditionalAmountPaid)
            .SumAsync(cancellationToken);

    internal static ApprovalStatus? ResolveDamageApprovalStatus(RentalLineModel line)
    {
        if (!line.DamageNeedsApproval)
        {
            return null;
        }

        if (line.DamageApprovedBy.HasValue)
        {
            return ApprovalStatus.APPROVED;
        }

        if (!string.IsNullOrWhiteSpace(line.DamageApprovalReason))
        {
            return ApprovalStatus.REJECTED;
        }

        return ApprovalStatus.PENDING_APPROVAL;
    }

    internal static async Task SaveChangesHandlingConflictAsync(
        AppDbContext dbContext,
        string conflictMessage,
        CancellationToken cancellationToken)
    {
        try
        {
            await dbContext.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException
                                           {
                                               SqlState: PostgresErrorCodes.UniqueViolation or PostgresErrorCodes.ForeignKeyViolation
                                           })
        {
            // A concurrent hold (unique) or a row still referenced elsewhere (FK) is a business conflict, not a 500.
            throw new ConflictException(conflictMessage);
        }
    }

    internal sealed record CustomerEligibilityCheck(
        CustomerModel Customer,
        MembershipTierModel Tier,
        int AdditionalBooks,
        DateTime NowUtc,
        int GracePeriodHours = 0);
}
