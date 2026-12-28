using System.Reflection;
using System.Text.Json;
using backend.src.Configurations;
using backend.src.Data;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Models.Enums;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace backend.src.Services;

/// <param name="cache">Optional process cache for the resolved matrix (Y7); invalidated when Admin saves the matrix.</param>
public sealed class RolePermissionService(AppDbContext db, IMemoryCache? cache = null)
{
    private const string CacheKey = "rbac.permissions.resolved";
    private static readonly TimeSpan CacheTtl = TimeSpan.FromSeconds(30);

    public const string SettingKey = "rbac.permissions_v1";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    public static readonly IReadOnlyList<RbacMatrixItemDto> Defaults = BuildCatalog();

    public async Task<IReadOnlyList<RbacMatrixItemDto>> GetItemsAsync(CancellationToken ct = default)
    {
        if (cache != null && cache.TryGetValue(CacheKey, out IReadOnlyList<RbacMatrixItemDto>? cached) && cached != null)
            return cached;
        var items = await LoadItemsAsync(ct);
        cache?.Set(CacheKey, items, CacheTtl);
        return items;
    }

    /// <summary>Drops the cached matrix so the next request reads the saved grants (ADR-007: effective from the next request).</summary>
    public void InvalidateCache() => cache?.Remove(CacheKey);

    private async Task<IReadOnlyList<RbacMatrixItemDto>> LoadItemsAsync(CancellationToken ct)
    {
        var stored = await db.SystemSettings.AsNoTracking().SingleOrDefaultAsync(s => s.Key == SettingKey, ct);
        if (stored == null) return Defaults;
        var items = JsonSerializer.Deserialize<List<RbacMatrixItemDto>>(stored.Description ?? "", JsonOptions)
            ?? throw new JsonException("Invalid permission configuration.");
        var safeItems = items.Select(item =>
        {
            if (item?.PermissionCode is null)
                throw new BadRequestException("Danh mục có quyền không hợp lệ hoặc trùng lặp.");
            var normalized = item.PermissionCode == "Payments.GenerateVietQr"
                ? item with { PermissionCode = "Payments.CreatePayOsLink" }
                : item;
            if (IsCashSessionPermission(normalized.PermissionCode))
                normalized = normalized with { WarehouseAllowed = false };
            return normalized with { AdminAllowed = true };
        }).ToArray();
        Validate(safeItems, requireComplete: false);
        var grants = safeItems.ToDictionary(item => item.PermissionCode);
        return Defaults.Select(item => grants.TryGetValue(item.PermissionCode, out var grant)
            ? item with { CashierAllowed = grant.CashierAllowed, WarehouseAllowed = grant.WarehouseAllowed, AdminAllowed = true }
            : item with { AdminAllowed = true }).ToArray();
    }

    public async Task<bool> IsAllowedAsync(string code, string? role, CancellationToken ct = default)
    {
        if (role is not ("ADMIN" or "CASHIER" or "INVENTORY_MANAGER")) return false;
        if (role == nameof(RoleName.ADMIN)) return true;
        if (role == nameof(RoleName.INVENTORY_MANAGER) && IsCashSessionPermission(code)) return false;
        var item = (await GetItemsAsync(ct)).SingleOrDefault(item => item.PermissionCode == code);
        return role switch { "CASHIER" => item?.CashierAllowed == true,
            "INVENTORY_MANAGER" => item?.WarehouseAllowed == true, _ => false };
    }

    public static void Validate(IReadOnlyList<RbacMatrixItemDto>? items, bool requireComplete = true)
    {
        if (items == null || items.Count == 0 || (requireComplete && items.Count != Defaults.Count))
            throw new BadRequestException("Danh mục quyền phải đầy đủ; tải lại bảng trước khi lưu.");
        var seen = new HashSet<string>();
        foreach (var item in items)
        {
            var known = item == null ? null : Defaults.SingleOrDefault(x => x.PermissionCode == item.PermissionCode);
            if (known == null || !seen.Add(known.PermissionCode))
                throw new BadRequestException("Danh mục có quyền không hợp lệ hoặc trùng lặp.");
            if (known.AdminOnly && (item!.CashierAllowed || item.WarehouseAllowed || !item.AdminAllowed))
                throw new BadRequestException("Quyền chỉ dành Admin không thể thay đổi.");
            if (!item!.AdminAllowed)
                throw new BadRequestException("Quyền của Admin không thể tắt.");
            if (IsCashSessionPermission(known.PermissionCode) && item!.WarehouseAllowed)
                throw new BadRequestException("Quản lý kho không được cấp quyền ca két.");
        }
    }

    private static bool IsCashSessionPermission(string code) => code.StartsWith("CashSessions.", StringComparison.Ordinal);

    private static IReadOnlyList<RbacMatrixItemDto> BuildCatalog()
    {
        var modules = new Dictionary<string, string>
        {
            ["BookSeries"] = "Bộ sách", ["BookTitles"] = "Đầu sách", ["Editions"] = "Ấn bản",
            ["BookCopies"] = "Bản sách vật lý", ["Categories"] = "Thể loại", ["Customers"] = "Khách hàng",
            ["CustomerHistory"] = "Lịch sử khách hàng", ["Membership"] = "Chính sách thành viên",
            ["InventoryAdjustmentRequests"] = "Điều chỉnh tồn kho", ["InventoryCounts"] = "Kiểm kê theo phạm vi", ["ApprovalsOverview"] = "Tổng hợp phê duyệt", ["ApprovalsInbox"] = "Việc cần duyệt",
            ["BuybackApprovals"] = "Phê duyệt thu mua", ["DamagePenaltyApprovals"] = "Phê duyệt phạt hư hỏng",
            ["DisposalReversalApprovals"] = "Phê duyệt xuất hủy/đảo giao dịch", ["AuditLog"] = "Nhật ký kiểm toán",
            ["Settings"] = "Cấu hình hệ thống", ["Employee"] = "Vai trò nhân viên", ["Employees"] = "Quản lý nhân viên",
            ["HrShifts"] = "Bản ghi ca", ["HrAttendance"] = "Chấm công",
            ["HrRequests"] = "Đơn xét duyệt", ["Uploads"] = "Tải ảnh",
            ["HrPayroll"] = "Bảng lương", ["HrPayslips"] = "Phiếu lương",
            ["Rentals"] = "Cho thuê sách",
            ["Sales"] = "Bán hàng tại quầy", ["CashSessions"] = "Ca két tiền mặt", ["Payments"] = "Thanh toán & PayOS",
            ["Suppliers"] = "Nhà cung cấp", ["StockReceipts"] = "Phiếu nhập kho", ["StockOut"] = "Phiếu xuất kho",
            ["CustomerBuybacks"] = "Thu mua sách cũ", ["Reports"] = "Báo cáo"
        };
        var result = new List<RbacMatrixItemDto>();
        foreach (var controller in typeof(RolePermissionService).Assembly.GetTypes().Where(t => typeof(ControllerBase).IsAssignableFrom(t)))
        {
            var name = controller.Name.Replace("Controller", "");
            if (!modules.TryGetValue(name, out var module)) continue;
            foreach (var method in controller.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly))
            {
                if (method.GetCustomAttribute<NonActionAttribute>() is not null) continue;
                var http = method.GetCustomAttributes<HttpMethodAttribute>().FirstOrDefault();
                if (http == null) continue;
                var attributes = controller.GetCustomAttributes<AuthorizeAttribute>().Concat(method.GetCustomAttributes<AuthorizeAttribute>()).ToArray();
                var hasPermissionAttribute = attributes.Any(a => a is PermissionAttribute);
                var roles = attributes.Select(a => a is PermissionAttribute p ? p.DefaultRoles : a.Roles)
                    .Where(r => r != null).Select(r => r!.Split(',').ToHashSet()).ToArray();
                if (roles.Length == 0) continue;
                bool Has(string role) => roles.All(r => r.Contains(role));
                var isAdminOnlyByRoles = Has("ADMIN") && !Has("CASHIER") && !Has("INVENTORY_MANAGER");
                // O4: Only actions enforced by [Permission] (or immutable Admin-only endpoints) belong in the RBAC matrix.
                if (!hasPermissionAttribute && !isAdminOnlyByRoles) continue;
                var verb = http.HttpMethods.First();
                var operation = verb switch { "GET" => "Xem", "POST" => "Tạo", "DELETE" => "Xóa", _ => "Cập nhật" };
                var detail = method.Name switch
                {
                    "CheckIn" => "ghi nhận vào ca", "CheckOut" => "ghi nhận ra ca",
                    "GetRentalPolicy" or "UpdateRentalPolicy" => "chính sách thuê",
                    "GetMembershipPolicy" or "UpdateMembershipPolicy" => "chính sách thành viên",
                    "GetBuybackPolicy" or "UpdateBuybackPolicy" => "chính sách thu mua",
                    "GetRbacMatrix" or "UpdateRbacMatrix" => "ma trận phân quyền",
                    "GetIntegrations" or "UpdateIntegrations" => "tích hợp",
                    "GetHistory" => "lịch sử cấu hình", "GetSales" => "mua sách", "GetRentals" => "thuê sách",
                    "GetBuybacks" => "thu mua", "GetViolations" => "vi phạm",
                    "GetSummary" => "tổng hợp", "CheckDuplicate" => "kiểm tra trùng khách hàng",
                    "AddLine" => "thêm bản sách vào phiếu", "RemoveLine" => "gỡ bản sách khỏi phiếu",
                    "CancelRental" => "hủy phiếu thuê nháp", "CompleteRental" => "thu cọc và kích hoạt phiếu",
                    "GetRentalById" => "chi tiết phiếu thuê", "CreateRental" => "lập phiếu thuê nháp",
                    "ExtendRental" => "gia hạn phiếu thuê", "QuoteReturn" => "báo giá trả sách",
                    "SettleReturn" => "quyết toán trả sách",
                    "GetAvailableReceiptLines" => "dòng nhập kho còn số lượng", "CreateSignature" => "chữ ký tải ảnh",
                    "CreateSale" => "hóa đơn nháp", "GetSaleById" => "chi tiết hóa đơn",
                    "UpdateSaleCustomer" => "khách hàng hóa đơn", "AddSaleLine" => "quét bản sách",
                    "RemoveSaleLine" => "bỏ dòng hóa đơn", "CancelSale" => "hủy hóa đơn",
                    "QuoteSale" => "tính giá hóa đơn", "CompleteSale" => "hoàn tất thanh toán",
                    "GetCurrent" => "ca két hiện tại", "Open" => "mở ca két", "Close" => "đóng ca két",
                    "GetEntries" => "sổ quỹ", "CreateAdjustment" => "đề nghị điều chỉnh két",
                    "ListAdjustments" => "điều chỉnh két", "DecideAdjustment" => "duyệt điều chỉnh két",
                    "DecideVariance" => "duyệt chênh lệch ca két",
                    "LookupEditionByIsbn" => "tra cứu ISBN",
                    "SearchAvailableCopies" => "tìm bản sách giao dịch được",
                    "GetInbox" => "hộp việc cần duyệt",
                    "GetEditionAvailability" => "bản khả dụng của ấn bản",
                    "ChangeRole" => "vai trò", _ => http.Template switch {
                        null or "" => verb == "GET" ? "danh sách" : "mới",
                        var t when t.Contains("image") => "ảnh", var t when t.Contains("status") => "trạng thái",
                        var t when t.Contains("label") => "nhãn CopyBarcode", var t when t.Contains("barcode") => "tra cứu CopyBarcode",
                        var t when t.Contains("stats") => "thống kê", var t when t.Contains("history") => "lịch sử",
                        var t when t.Contains("cancel") => "hủy yêu cầu", _ => "chi tiết"
                    }
                };
                // Keep distinct existing actions (including image/status operations) independently grantable.
                result.Add(new($"{name}.{method.Name}", $"{operation} · {module} · {detail}", name, module,
                    Has("CASHIER"), Has("INVENTORY_MANAGER"), Has("ADMIN"), !Has("CASHIER") && !Has("INVENTORY_MANAGER")));
            }
        }
        return result.OrderBy(x => x.ModuleTitle).ThenBy(x => x.PermissionCode).ToArray();
    }
}
