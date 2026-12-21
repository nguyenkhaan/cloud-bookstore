# ADR-010: Tích hợp VietQR, Webhook Ngân Hàng và Hàng Đợi Đối Soát Thanh Toán

- **Status:** `Superseded by ADR-011`
- **Date:** `2026-12-19`
- **Related Spec / PR:** `docs/specs/PAY-001-payments-vietqr-webhooks.md`
- **Supersedes:** `NONE`

---

## 1. Context and Problem Statement
Cloud Bookstore cần hoàn thiện lát cắt thanh toán tại quầy (`PAY-001`..`PAY-007`, `INTEGRATION-001`) bao gồm thu/chi tiền mặt, sinh mã VietQR theo yêu cầu thanh toán, và nhận thông báo biến động số dư qua webhook ngân hàng.
Câu hỏi `OQ-006` (mức chặn `P0`) đang chặn toàn bộ lát cắt này vì chưa chốt nhà cung cấp VietQR/webhook, chuẩn xác thực chữ ký/API key, cơ chế chống ghi trùng (idempotency), và luồng đối soát thủ công khi webhook sai lệch hoặc đến muộn.
Đồng thời, `OQ-008` (mức `P1`) cần quy định nhất quán khi khoản chi tiền mặt (`Direction = OUT, Method = CASH`) vượt quá số dư lý thuyết của ca két đang mở.
Hệ thống phải bảo vệ bí mật tích hợp theo `ADR-006`, giữ cookie/CSRF auth sạch theo `ADR-005` và `ADR-009`, và tuyệt đối không cho phép client tự xác nhận thanh toán chuyển khoản.

## 2. Decision Drivers
- **An toàn tài chính & không tự xác nhận:** Chỉ webhook ngân hàng đã xác thực hợp lệ (hoặc đối soát thủ công bởi `ADMIN`) mới được chuyển giao dịch `BANK_TRANSFER` sang `SUCCEEDED` và hoàn tất chứng từ nguồn.
- **Idempotency tuyệt đối (`PAY-004`):** Webhook gửi lặp hoặc timeout mạng không bao giờ tạo giao dịch trùng hoặc cộng doanh thu/chi tiêu thành viên hai lần.
- **Không làm mất sự kiện sai lệch (`PAY-005`):** Tiền thiếu, tiền thừa, sai nội dung chuyển khoản, sai tài khoản nhận hoặc webhook đến sau khi QR hết hạn phải được lưu bền vững để đối soát thay vì bị bỏ qua.
- **Bảo vệ bí mật (`ADR-006`):** `ApiKey` và `ChecksumSecret` trong `VietQrIntegrationDto` tiếp tục được mã hóa bằng ASP.NET Core Data Protection và không bao giờ trả nguyên văn qua API công khai.
- **Tách biệt schema an toàn khi chạy song song:** Hạn chế đụng chạm bảng `cash_sessions` để ghép nhánh mượt với luồng `/api/cash-sessions/*`.
- **Khả năng vận hành ngoại tuyến / kiểm thử cô lập:** Sinh chuẩn EMVCo payload (NAPAS 247 IBFT + CRC16-CCITT) ngay trên backend kèm VietQR QuickLink URL, giúp giao diện có thể hiển thị mã QR quét thật mà không lệ thuộc mạng ngoài khi kiểm thử cô lập.

## 3. Considered Options
1. **VietQR EMVCo + QuickLink trên backend, hỗ trợ adapter webhook chuẩn hóa (`sepay`, `casso`, `generic`) xác thực HMAC-SHA256 / API key bằng `VietQrIntegrationDto`, lưu bảng `payment_webhook_events` riêng với hàng đợi đối soát chỉ Admin (Chosen):**
   - *Good:* Không thêm phụ thuộc NuGet hay SaaS khóa cứng; dùng trực tiếp cấu hình mã hóa `VietQrIntegrationDto` (`ADR-006`); tương thích cả SePay, Casso và webhook chuẩn HMAC-SHA256 tổng quát; lưu toàn bộ sự kiện sai lệch kể cả khi không khớp `PaymentId`.
   - *Bad:* Cần bảng `payment_webhook_events` mới và logic chuẩn hóa payload cho 3 định dạng provider.
2. **Gọi API REST ngoài của một nhà cung cấp duy nhất để tạo mã QR động (Rejected):**
   - *Good:* Có thể trả sẵn ảnh QR từ bên thứ ba.
   - *Rejected because:* Tạo điểm lỗi phụ thuộc mạng ngoài khi lập hóa đơn tại quầy, khó chạy kiểm thử tích hợp/E2E cô lập, và khóa cứng vào một nhà cung cấp trong khi cửa hàng cần linh hoạt giữa SePay, Casso hoặc cổng ngân hàng nội bộ.
3. **Nhúng trạng thái webhook vào các cột trên `payments` mà không tạo bảng `payment_webhook_events` (Rejected):**
   - *Good:* Ít bảng hơn.
   - *Rejected because:* Không thể lưu webhook sai nội dung chuyển khoản (`REFERENCE_NOT_FOUND` không khớp bất kỳ `PaymentModel` nào), không hỗ trợ lưu nhiều webhook đến cho cùng một yêu cầu thanh toán (ví dụ trả thiếu làm 2 lần hoặc gửi lặp), vi phạm trực tiếp `PAY-004` và `PAY-005`.
4. **Cho phép `CASHIER` tự bấm xác nhận đã nhận chuyển khoản hoặc tự đối soát webhook lệch (Rejected):**
   - *Good:* Giảm thao tác khi có sự cố.
   - *Rejected because:* Vi phạm `BR-PAY-003`, `BR-GEN-007`, `PDR-002` và yêu cầu không cho client tự xác nhận thanh toán.

## 4. Decision Outcome
Chosen option: **VietQR EMVCo + QuickLink trên backend, hỗ trợ adapter webhook chuẩn hóa (`sepay`, `casso`, `generic`) xác thực HMAC-SHA256 / API key và hàng đợi đối soát chỉ Admin**, vì giải pháp này thỏa mãn trọn vẹn yêu cầu tích hợp thật (`INTEGRATION-001`), an toàn tài chính (`PAY-002`..`PAY-007`), bảo vệ secret (`ADR-006`), và không phụ thuộc bên thứ ba trong kiểm thử cô lập.

### Decision Details
1. **Sinh VietQR (`POST /api/payments/{id}/vietqr`):**
   - Đọc cấu hình giải mã nội bộ từ `SystemSettingsService.GetVietQrConfigInternalAsync()` (chỉ dùng nội bộ server, giữ `GetIntegrationsAsync` luôn che secret theo `ADR-006`).
   - Sinh mã tham chiếu duy nhất `QrReference` dạng chữ hoa và số (`CB{yyMMdd}{8 ký tự alphanumeric}`), đặt hạn `QrExpiresAt = now + ExpireMinutes` (mặc định 15 phút theo `BR-PAY-002`, giới hạn 5..60 phút).
   - Sinh chuỗi EMVCo VietQR chuẩn NAPAS 247 IBFT (`A000000727`, CRC16-CCITT) cho `qrPayload` và đường dẫn VietQR QuickLink (`https://img.vietqr.io/image/{bankBin}-{accountNo}-compact2.png?...`) cho `qrImageUrl`.
   - Nếu yêu cầu `PENDING` đã có `QrReference` chưa hết hạn và không yêu cầu tạo lại (`ForceRegenerate != true`), trả lại nguyên vẹn mã QR hiện tại để đảm bảo ổn định khi khách đang quét.
2. **Xác thực Webhook (`POST /api/payment-webhooks/{provider}`):**
   - Endpoint gắn `[AllowAnonymous]` để vượt qua xác thực cookie và `CsrfProtectionMiddleware` (`ADR-005`, `ADR-009`); mọi lời gọi bắt buộc qua xác thực mật mã/khóa bí mật.
   - Hỗ trợ `{provider}`: `sepay`, `casso`, `generic` (không phân biệt hoa thường; provider lạ trả `400 Bad Request`).
   - Xác thực so sánh hằng thời gian (`CryptographicOperations.FixedTimeEquals`):
     - `generic`: `X-Webhook-Signature` (`sha256=<hex>` hoặc `<hex>`) là `HMAC-SHA256(ChecksumSecret, rawBody)`.
     - `sepay`: `Authorization: Apikey <ApiKey>` hoặc `X-Webhook-Signature` (`HMAC-SHA256(ChecksumSecret, rawBody)`).
     - `casso`: header `secure-token` khớp `ApiKey` hoặc `X-Casso-Signature` / `X-Webhook-Signature` (`HMAC-SHA256(ChecksumSecret, rawBody)`).
   - Fail-closed: nếu chưa cấu hình bí mật tương ứng trả `503 Service Unavailable`; nếu thiếu/sai chữ ký hoặc API key trả `401 Unauthorized`.
   - Theo `PAY-006` (`BR-PAY-005`), chỉ xử lý giao dịch tiền vào (`IN`); giao dịch tiền ra (`out` / số tiền âm) được ghi nhận là `IGNORED_OUTBOUND` và không bao giờ hoàn tất giao dịch chi hay kích hoạt chuyển tiền tự động.
3. **Idempotency & Đối soát (`PAY-004`, `PAY-005`, `PAY-007`):**
   - Lưu mọi sự kiện đã xác thực vào bảng `payment_webhook_events` với chỉ mục duy nhất `(Provider, ExternalEventId)`.
   - Sự kiện trùng `(Provider, ExternalEventId)` trả `200 OK` (`duplicate: true`) và không thay đổi trạng thái thanh toán hay chứng từ nguồn.
   - Chỉ khi khớp đầy đủ: tìm thấy `QrReference`, đúng tài khoản nhận (so sánh chuẩn hóa chữ số), `Payment.Status == PENDING`, chưa quá `QrExpiresAt`, và `webhook.Amount == payment.Amount`, hệ thống mới chuyển `Payment.Status = SUCCEEDED`, lưu `BankReference`, `PaidAt`, và phối hợp nguyên tử hoàn tất chứng từ nguồn liên kết (ví dụ `SaleInvoice`: `DRAFT -> PAID`, gán `InvoiceNo`, chuyển `BookCopy -> SOLD`, cập nhật `Customer.EligibleSpend` và hạng thành viên) trong cùng transaction.
   - Mọi sai lệch (`REFERENCE_NOT_FOUND`, `ACCOUNT_MISMATCH`, `UNDERPAID`, `OVERPAID`, `EXPIRED_LATE`, `INVALID_PAYMENT_STATE`, `ALREADY_SETTLED`) được lưu với `ProcessingOutcome = RECONCILIATION_REQUIRED`, `ReconciliationStatus = PENDING`, ghi `AuditLogs` (`ActorId = null`), và không tự hoàn tất chứng từ.
4. **Quyền Đối Soát Thủ Công (`ADMIN`-only):**
   - Chỉ `ADMIN` (`[Authorize(Roles = "ADMIN")]`) được truy cập `GET /api/payments/reconciliations` và `POST /api/payments/reconciliations/{eventId}/resolve`.
   - Hành động `APPROVE_AND_SETTLE` bắt buộc có lý do, xác minh `Payment` đích ở trạng thái hợp lệ (`PENDING`/`EXPIRED`), cập nhật `SUCCEEDED` kèm hoàn tất nguyên tử chứng từ nguồn và ghi `AuditLogs`.
5. **Chính sách chi tiền mặt vượt số dư lý thuyết (`OQ-008`):**
   - Khi tạo giao dịch chi tiền mặt (`Direction = OUT, Method = CASH`) qua `POST /api/payments`, backend khóa ca két đang mở, tính số dư lý thuyết (`OpeningBalance + SUM(CASH IN SUCCEEDED) - SUM(CASH OUT SUCCEEDED)`), và từ chối với `409 Conflict` nếu `Amount > theoreticalBalance`.

### Consequences
- **Good:** Gỡ chặn hoàn toàn `OQ-006` (P0) và chốt nhất quán `OQ-008` (P1); bảo đảm nguyên tử thanh toán-chứng từ nguồn, chống tự xác nhận ở client, chống ghi trùng webhook và giữ đủ dấu vết kiểm toán cho mọi sai lệch.
- **Bad:** Tăng một bảng dữ liệu mới (`payment_webhook_events`) và yêu cầu quản trị viên cấu hình đúng `BankName`, `AccountNo`, `ApiKey`/`ChecksumSecret` trước khi dùng VietQR thực tế.

## 5. Architectural Invariants (Verifiable Constraints)
- `POST /api/payments` với `Method = BANK_TRANSFER` và `Direction = IN` luôn khởi tạo ở `PaymentStatus.PENDING`; tuyệt đối không chấp nhận client tự đặt `SUCCEEDED`, `PaidAt` hay `BankReference`.
- `POST /api/payment-webhooks/{provider}` phải gắn `[AllowAnonymous]`, xác thực chữ ký/API key bằng so sánh hằng thời gian trước khi xử lý payload, và từ chối mọi request thiếu/sai xác thực với `401` (hoặc `503` nếu chưa cấu hình bí mật).
- Bảng `payment_webhook_events` phải có chỉ mục duy nhất trên `(Provider, ExternalEventId)` và lưu lại cả các sự kiện không khớp `PaymentId`.
- Secret `ApiKey` và `ChecksumSecret` chỉ được giải mã nội bộ trên server và không bao giờ xuất hiện trong API response, log hay `AuditLogs`.
- Giao dịch `Payment` ở trạng thái `SUCCEEDED` là bất biến (không có endpoint sửa/xóa trực tiếp).
- Chỉ `ADMIN` được gọi `GET /api/payments/reconciliations` và `POST /api/payments/reconciliations/{eventId}/resolve`; `CASHIER` và `INVENTORY_MANAGER` nhận `403 Forbidden`.
- Giao dịch chi tiền mặt (`Direction = OUT, Method = CASH`) vượt số dư lý thuyết của ca két đang mở phải bị từ chối với `409 Conflict`.
