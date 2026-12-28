# ADR-011: Thay thế VietQR/SePay/Casso bằng Cổng Thanh Toán PayOS và Hosted Checkout

- **Status:** `Accepted (Superseded in part by ADR-012 for PayOS server-env credential and URL configuration)`
- **Date:** `2026-12-20`
- **Related Spec / PR:** `docs/specs/PAY-001-payments-payos-webhooks.md`, [ADR-012-payos-backend-env-configuration.md](ADR-012-payos-backend-env-configuration.md)
- **Supersedes:** [ADR-010-vietqr-and-bank-webhook-integration.md](ADR-010-vietqr-and-bank-webhook-integration.md)

---

## 1. Context and Problem Statement
Cloud Bookstore hiện đang vận hành lát cắt thanh toán chuyển khoản theo `ADR-010` bằng cách tự sinh chuỗi EMVCo VietQR cục bộ (NAPAS 247 IBFT + CRC16-CCITT) kèm ảnh QuickLink và ba bộ chuyển đổi webhook riêng lẻ (`sepay`, `casso`, `generic`).
Cách tiếp cận cũ đòi hỏi tự duy trì bảng BIN ngân hàng, tự sinh SVG QR trên trình duyệt, và duy trì logic xác thực cũng như phân tích payload riêng biệt cho nhiều trung gian biến động số dư.
Cửa hàng quyết định chuẩn hóa toàn bộ kênh thanh toán chuyển khoản sang **PayOS** (`v2/payment-requests` tạo link thanh toán tập trung, trang thanh toán hosted `checkoutUrl` của PayOS, và webhook ký chuẩn HMAC-SHA256 duy nhất từ PayOS).
Hệ thống vẫn phải bảo toàn tuyệt đối các nguyên tắc an toàn tài chính hiện hữu: fallback tiền mặt (`BR-INT-002`), không tự xác nhận từ client (`PAY-003`), hàng đợi đối soát chỉ dành cho `ADMIN` (`PAY-004`, `PAY-005`, `PAY-007`), chốt kiểm soát số dư két tiền mặt (`OQ-008`), tích hợp Ca Két (`CASH-001`..`CASH-005`), và mã hóa bí mật tích hợp bằng ASP.NET Core Data Protection (`ADR-006`).

## 2. Decision Drivers
- **Tích hợp cổng thanh toán thật chuẩn hóa (`INTEGRATION-001`):** Gọi trực tiếp REST API PayOS (`POST /v2/payment-requests`, `GET /v2/payment-requests/{id}`, `POST /v2/payment-requests/{id}/cancel`) với bộ chứng thực `ClientId`, `ApiKey`, `ChecksumKey` quản trị trong Admin Settings.
- **Trải nghiệm hosted checkout không cần vẽ QR SVG cục bộ:** Mở/chuyển hướng trực tiếp sang `checkoutUrl` của PayOS trên `/pos` và `/pos/customer-display`, xử lý luồng return/cancel an toàn mà không phụ thuộc thư viện vẽ mã QR cục bộ.
- **Xác thực webhook mật mã chặt chẽ (`PAY-003`, `PAY-004`, `PAY-005`):** Xác thực chữ ký `HMAC-SHA256` chuẩn PayOS trên payload `data` sắp xếp khóa theo thứ tự alphabet bằng so sánh hằng thời gian (`CryptographicOperations.FixedTimeEquals`), fail-closed khi chưa cấu hình khóa, và bảo toàn toàn bộ sự kiện sai lệch vào `payment_webhook_events`.
- **Bảo vệ bí mật tuyệt đối (`ADR-006`):** Mã hóa `ClientId`, `ApiKey`, `ChecksumKey` bằng ASP.NET Core Data Protection (`dp:v1:`), che giá trị trên `GET`/`PUT` và không bao giờ ghi ra log hoặc `AuditLogs`.
- **Khả năng kiểm thử cô lập hoàn toàn không phụ thuộc internet:** Hỗ trợ cấu hình `PayOS:BaseUrl` ở tầng cấu hình server (mặc định `https://api-merchant.payos.vn`) để bộ test tự động và harness `verify-cloudbook` chạy trọn luồng PayOS + webhook + đối soát với mock HTTP server cục bộ.

## 3. Considered Options
1. **Tích hợp REST client PayOS v2 thuần (`HttpClient` với `PayOS:BaseUrl` cấu hình được), dùng hosted `checkoutUrl` trên `/pos` & `/pos/customer-display`, một endpoint webhook `POST /api/payment-webhooks/payos` xác thực HMAC-SHA256 chuẩn PayOS, giữ nguyên bảng `payment_webhook_events` và hàng đợi đối soát chỉ Admin (Chosen):**
   - *Good:* Không thêm phụ thuộc SDK ngoài có nguy cơ khóa cứng URL hoặc không tương thích .NET 10; chống SSRF vì `PayOS:BaseUrl` chỉ nằm ở cấu hình server; cho phép kiểm thử cô lập đầy đủ qua mock PayOS HTTP server; loại bỏ hoàn toàn mã sinh VietQR TLV, SVG QR cục bộ, và bộ adapter SePay/Casso/generic; giữ nguyên toàn bộ cơ chế khóa giao dịch, Ca Két, và đối soát Admin.
   - *Bad:* Tạo link thanh toán phụ thuộc lời gọi HTTP tới PayOS (được giảm thiểu bằng timeout kiểm soát, báo lỗi `503` rõ ràng và fallback tiền mặt `BR-INT-002`); cần migration EF Core thay thế cột VietQR bằng cột PayOS.
2. **Giữ song song cả PayOS lẫn VietQR/SePay/Casso cũ (Rejected):**
   - *Good:* Không cần gỡ mã cũ ngay lập tức.
   - *Rejected because:* Yêu cầu sản phẩm là thay thế hoàn toàn VietQR/SePay/Casso/generic bằng PayOS; duy trì song song nhân đôi diện tấn công webhook, làm phình schema, cấu hình Admin Settings và UI POS không cần thiết (vi phạm YAGNI).
3. **Gọi PayOS lấy chuỗi `qrCode` rồi tiếp tục vẽ inline SVG QR trên trình duyệt (Rejected):**
   - *Good:* Giữ lại giao diện vẽ SVG cũ.
   - *Rejected because:* Yêu cầu sản phẩm chốt sử dụng trực tiếp trang thanh toán hosted `checkoutUrl` của PayOS và loại bỏ hoàn toàn inline SVG QR trên `/pos` và `/pos/customer-display`.
4. **Cài gói NuGet SDK bên thứ ba không cho phép đổi `BaseUrl` hoặc lưu `BaseUrl` trong DB cho phép sửa từ UI (Rejected):**
   - *Good:* Giảm vài chục dòng mã `HttpClient`.
   - *Rejected because:* Cho phép sửa `BaseUrl` từ UI tạo rủi ro SSRF vào mạng nội bộ, còn SDK khóa cứng URL làm gãy kiểm thử cô lập không phụ thuộc internet.

## 4. Decision Outcome
Chosen option: **"Tích hợp REST client PayOS v2 thuần với `PayOS:BaseUrl` ở tầng server, hosted `checkoutUrl`, và webhook PayOS HMAC-SHA256 duy nhất"**, vì giải pháp đáp ứng đầy đủ tích hợp PayOS thật, bảo mật `ADR-006`, chống SSRF, kiểm thử cô lập end-to-end không cần internet, và giữ sạch toàn bộ kỷ luật tài chính hiện có.

### Decision Details
1. **Cấu hình & Bảo vệ bí mật (`ADR-006`):**
   - Thay thế `VietQrIntegrationDto` bằng `PayOsIntegrationDto(ClientId, ApiKey, ChecksumKey, ExpireMinutes, WebhookUrl, ReturnUrl, CancelUrl, Status)` trong `integrations.config_json`.
   - Cả ba khóa `ClientId`, `ApiKey`, `ChecksumKey` được mã hóa chung trong `integrations.config_json` (`dp:v1:`, purpose `CloudBookstore.SystemSettings.Integrations.v1`), che thành `"********"` khi trả về `GET`/`PUT`, giữ nguyên khi gửi rỗng hoặc giá trị che, và ghi danh sách trường thay đổi đã redaction (`payOs.clientId`, `payOs.apiKey`, `payOs.checksumKey`) vào `AuditLogs`.
   - Địa chỉ gốc API PayOS (`PayOS:BaseUrl`, mặc định `https://api-merchant.payos.vn`, timeout mặc định `15s`) chỉ cấu hình qua `IConfiguration` / biến môi trường server, không nhận từ UI.
2. **Tạo PayOS Payment Link (`POST /api/payments/{id}/payos-link`):**
   - Thay thế `POST /api/payments/{id}/vietqr` và quyền `Payments.GenerateVietQr` bằng `Payments.CreatePayOsLink` (`ADMIN`, `CASHIER`).
   - Sinh `PayOsOrderCode` số nguyên dương duy nhất (`> 0`, `<= 9007199254740991`), tính chữ ký `HMAC-SHA256` theo chuỗi `amount={amount}&cancelUrl={cancelUrl}&description={description}&orderCode={orderCode}&returnUrl={returnUrl}` bằng `ChecksumKey`, gửi `POST {BaseUrl}/v2/payment-requests` với header `x-client-id` và `x-api-key`.
   - Kiểm tra `checkoutUrl` trả về phải thuộc scheme `http` hoặc `https`, lưu `PayOsOrderCode`, `PayOsPaymentLinkId`, `CheckoutUrl`, `PayOsExpiresAt` trên `payments`.
   - Giữ tính bất biến khi link `PENDING` chưa hết hạn và không yêu cầu `ForceRegenerate`; kiểm tra hóa đơn `DRAFT` có `TotalPayable == payment.Amount` (trả `409 Conflict` nếu giỏ hàng đã thay đổi).
   - Hủy best-effort link PayOS cũ khi `ForceRegenerate = true`, khi hủy đơn nháp, hoặc khi thu ngân chuyển fallback sang tiền mặt (`BR-INT-002`); lỗi mạng khi hủy best-effort không bao giờ chặn fallback tiền mặt.
3. **Hosted Checkout trên `/pos` & `/pos/customer-display`:**
   - Loại bỏ hoàn toàn inline SVG QR (`vietqr-svg.ts`).
   - `/pos` mở `checkoutUrl` ở tab mới và tiếp tục polling trạng thái từ `GET /api/payments/{id}`.
   - `/pos/customer-display` tự động chuyển hướng sang `checkoutUrl` khi giao dịch `PENDING` hợp lệ và không có tham số quay về (`payosResult` / `cancel` / `code` / `status`); khi PayOS chuyển hướng về `returnUrl` hoặc `cancelUrl`, trang không chuyển hướng lặp mà hiển thị thông báo trạng thái chờ xác nhận/đã hủy và tiếp tục polling `GET /api/payments/{id}` để nhận trạng thái chính thức từ backend.
   - Tuyệt đối không có nút xác nhận chuyển khoản thủ công cho thu ngân và không bao giờ tin tham số query return/cancel để tự chuyển trạng thái `SUCCEEDED` (`PAY-003`).
4. **Webhook PayOS (`POST /api/payment-webhooks/payos`):**
   - Endpoint `[AllowAnonymous]`, giới hạn payload 256 KB, giải mã UTF-8 nghiêm ngặt (loại bỏ BOM nếu có).
   - Fail-closed `503` nếu `ChecksumKey` chưa cấu hình; trả `401` nếu thiếu hoặc sai `signature`.
   - Xác thực `HMAC-SHA256` trên toàn bộ thuộc tính của object `data` đã sắp xếp khóa theo `Ordinal` (chuẩn hóa `null`/`"null"`/`"undefined"` thành chuỗi rỗng) bằng `CryptographicOperations.FixedTimeEquals`.
   - Hỗ trợ nhận diện ping xác minh URL webhook của PayOS sau khi đã xác thực chữ ký hợp lệ để không làm nhiễu hàng đợi đối soát.
   - Giữ nguyên bảng `payment_webhook_events` với chỉ mục duy nhất `uq_payment_webhook_provider_event` trên `(Provider, ExternalEventId)`, khớp `PayOsOrderCode` + kiểm tra `PayOsPaymentLinkId` (`PAYMENT_LINK_MISMATCH`), `Amount` (`UNDERPAID`/`OVERPAID`), trạng thái/hạn (`EXPIRED_LATE`, `INVALID_PAYMENT_STATE`, `ALREADY_SETTLED`), và tất toán nguyên tử `Payment` + `SaleInvoice` trong một transaction.
5. **Kế thừa bất biến từ `ADR-010`:**
   - `Payment` ở trạng thái `SUCCEEDED` là bất biến (không có `PUT`/`PATCH`/`DELETE` trên `/api/payments/{id}`).
   - Chỉ `ADMIN` truy cập `GET /api/payments/reconciliations` và `POST /api/payments/reconciliations/{eventId}/resolve`.
   - Quy tắc `OQ-008` (`409 Conflict` khi chi tiền mặt vượt số dư lý thuyết của ca két đang mở) và `CashSessionBalanceHelper` (`BR-CASH-002` loại trừ chuyển khoản khỏi két tiền mặt) giữ nguyên.

### Consequences
- **Good:** Đơn giản hóa hoàn toàn tích hợp thanh toán về một chuẩn PayOS thật duy nhất, loại bỏ mã VietQR/SePay/Casso/SVG QR phân mảnh, hỗ trợ hosted checkout chuẩn và kiểm thử E2E cô lập với mock PayOS HTTP server.
- **Bad:** Quản trị viên cần cung cấp đủ 3 khóa PayOS (`ClientId`, `ApiKey`, `ChecksumKey`) trước khi tạo link thanh toán; hóa đơn đã tạo link PayOS khi chỉnh sửa giỏ hàng phải tạo giao dịch thanh toán mới.

## 5. Architectural Invariants (Verifiable Constraints)
- `POST /api/payments` với `Method = BANK_TRANSFER` và `Direction = IN` luôn khởi tạo `PaymentStatus.PENDING`; client không bao giờ được tự đặt `SUCCEEDED`, `PaidAt` hoặc `BankReference`.
- Không còn endpoint `/api/payments/{id}/vietqr`, không còn adapter webhook `sepay`/`casso`/`generic`, và không còn mã vẽ inline SVG QR trên frontend.
- `POST /api/payment-webhooks/payos` phải gắn `[AllowAnonymous]`, fail-closed `503` khi `ChecksumKey` chưa cấu hình, xác thực chữ ký PayOS HMAC-SHA256 bằng so sánh hằng thời gian trước khi xử lý dữ liệu và trả `401` khi chữ ký sai/thiếu.
- `ClientId`, `ApiKey`, `ChecksumKey` phải được mã hóa bằng ASP.NET Core Data Protection (`dp:v1:`), che `"********"` trên `GET`/`PUT /api/settings/integrations`, và không bao giờ xuất hiện nguyên văn trong response, log hay `AuditLogs`.
- `PayOS:BaseUrl` chỉ được đọc từ cấu hình server (`IConfiguration`), không chấp nhận từ request/UI; mọi `CheckoutUrl` trả về từ PayOS hoặc điều hướng trên frontend phải được kiểm tra scheme `http`/`https`.
- Chỉ mục `uq_cash_single_open` trên `cash_sessions` và chỉ mục `uq_payment_webhook_provider_event` trên `payment_webhook_events` phải được bảo toàn nguyên vẹn qua mọi migration EF Core (0 pending model changes).
- Chỉ `ADMIN` được gọi `GET /api/payments/reconciliations` và `POST /api/payments/reconciliations/{eventId}/resolve`; `CASHIER` và `INVENTORY_MANAGER` nhận `403 Forbidden`.
- Chi tiền mặt (`Direction = OUT, Method = CASH`) vượt số dư lý thuyết của ca két đang mở luôn trả `409 Conflict` (`OQ-008`), và thanh toán `BANK_TRANSFER` không bao giờ tác động số dư két tiền mặt (`BR-CASH-002`).
