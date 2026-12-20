using System.ComponentModel.DataAnnotations;
using backend.src.Models.Enums;

namespace backend.src.Dto.SaleDto;

public record CreateSaleRequest(
    Guid? CustomerId = null,
    Guid? CashSessionId = null);

public record UpdateSaleCustomerRequest(
    Guid? CustomerId);

public class AddSaleLineRequest
{
    [Required(ErrorMessage = "CopyBarcode không được để trống.")]
    [MaxLength(30, ErrorMessage = "CopyBarcode không được vượt quá 30 ký tự.")]
    public string CopyBarcode { get; set; } = string.Empty;
}

public class CancelSaleRequest
{
    [MaxLength(500, ErrorMessage = "Lý do hủy không được vượt quá 500 ký tự.")]
    public string? Reason { get; set; }
}

public record QuoteSaleRequest(
    Guid? CustomerId = null,
    bool ApplyToDraft = false);

public class CompleteSaleRequest
{
    [Required(ErrorMessage = "IdempotencyKey không được để trống.")]
    [MaxLength(80, ErrorMessage = "IdempotencyKey không được vượt quá 80 ký tự.")]
    public string IdempotencyKey { get; set; } = string.Empty;

    [Required(ErrorMessage = "Phương thức thanh toán không được để trống.")]
    public PaymentMethod Method { get; set; }

    public long? CashReceived { get; set; }

    public Guid? PaymentId { get; set; }
}
