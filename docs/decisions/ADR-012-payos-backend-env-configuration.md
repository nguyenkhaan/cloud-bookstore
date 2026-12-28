# ADR-012: Cấu hình thông số kết nối PayOS từ cấu hình môi trường Backend

- **Status:** `Accepted`
- **Date:** `2026-12-20`
- **Related Spec / PR:** `docs/specs/PAY-001-payments-payos-webhooks.md`, PR #54
- **Supersedes in part:** [ADR-011-payos-payment-gateway-and-hosted-checkout.md](ADR-011-payos-payment-gateway-and-hosted-checkout.md)

---

## 1. Context

Theo `ADR-011`, toàn bộ thông số tích hợp PayOS gồm `ClientId`, `ApiKey`, `ChecksumKey`, `WebhookUrl`, `ReturnUrl`, `CancelUrl` và `ExpireMinutes` từng được lưu trong bảng `system_settings` (`integrations.config_json`) và chỉnh sửa trực tiếp trên màn hình Admin `/settings/integrations`.
Cách tiếp cận đó làm giao diện cài đặt bị cồng kềnh và buộc các endpoint chạy nền hoặc webhook ẩn danh phải truy cập PostgreSQL và giải mã ASP.NET Core Data Protection chỉ để đọc khóa tĩnh của cổng thanh toán.
Ngoài ra, khi key ring Data Protection thay đổi hoặc cấu hình JSON trong DB gặp sự cố, webhook PayOS có thể trả lỗi 500 dù khóa môi trường của máy chủ vẫn hợp lệ.

## 2. Decision

1. Chuyển toàn bộ thông số kết nối và khóa bí mật của PayOS (`BaseUrl`, `TimeoutSeconds`, `ClientId`, `ApiKey`, `ChecksumKey`, `WebhookUrl`, `ReturnUrl`, `CancelUrl`) sang tầng cấu hình backend (`PayOS` section trong `IConfiguration` / biến môi trường `PayOS__*`, bind vào `PayOsOptions` và kiểm tra hợp lệ khi khởi động qua `ValidateOnStart`).
2. Rút gọn hợp đồng `/api/settings/integrations` cho phần PayOS:
   - `GET /api/settings/integrations` chỉ trả `PayOsIntegrationDto(ExpireMinutes, IsConfigured, Status)`, tuyệt đối không trả khóa bí mật hoặc URL PayOS.
   - `PUT /api/settings/integrations` chỉ nhận `UpdatePayOsIntegrationDto(ExpireMinutes)` với miền giá trị hợp lệ `5..60` phút; không nhận hoặc ghi khóa/URL PayOS vào `integrations.config_json` hay `AuditLogs`.
3. Giao diện `/settings/integrations` (`ScrSys04Integrations`) chỉ hiển thị huy hiệu trạng thái cấu hình từ backend (`Đã cấu hình` / `Chưa cấu hình`) và trường chỉnh sửa **Thời gian chờ thanh toán (phút)**.
4. `PaymentWebhooksController.ReceivePayOs` và luồng hủy link dư (`SaleService.TryCancelRetiredPayOsLinksAsync`) đọc trực tiếp thông tin xác thực qua `SystemSettingsService.GetPayOsCredentials()` từ `IOptions<PayOsOptions>` mà không cần đọc `integrations.config_json` hay giải mã Data Protection.
5. `PaymentService.CreatePayOsLinkLockedAsync` đọc `GetPayOsRuntimeConfigAsync` để lấy khóa/URL từ `PayOsOptions` kết hợp với `ExpireMinutes` từ `system_settings`, vẫn áp dụng kiểm tra allow-list origin trong `BuildPayOsRedirectUrl`.
6. Khả năng đọc ngược JSON cũ trong `integrations.config_json` vẫn được giữ an toàn (bỏ qua các trường PayOS đã gỡ, không tin tưởng secret cũ trong DB).

## 3. Alternatives Considered

- **Tiếp tục lưu khóa PayOS trong `integrations.config_json` và chỉ ẩn input trên FE:** Bị loại bỏ vì schema OpenAPI vẫn phơi bày các trường cấu hình không dùng tới, webhook vẫn phụ thuộc Data Protection và Admin vẫn phải cấu hình lại theo từng database thay vì env deployment chuẩn.

## 4. Consequences

- **Tích cực:** API và UI cài đặt gọn rõ; khóa bí mật và URL nhạy cảm chỉ quản lý qua biến môi trường/file cấu hình cục bộ không commit (`appsettings.json`, `PayOS__*`); webhook PayOS tách rời hoàn toàn khỏi trạng thái giải mã `integrations.config_json`.
- **Lưu ý triển khai:** Môi trường dev/staging/production cần khai báo `PayOS__ClientId`, `PayOS__ApiKey`, `PayOS__ChecksumKey` (và tùy chọn `PayOS__WebhookUrl`, `PayOS__ReturnUrl`, `PayOS__CancelUrl`) trong env hoặc secret manager trước khi tạo link hoặc nhận webhook.
- **Phạm vi dữ liệu khác:** Các tích hợp còn lại trong `SCR-SYS-04` (`ZaloOa`, `BookMetadata`, `Smtp`) tiếp tục được lưu mã hóa theo `ADR-006`.
