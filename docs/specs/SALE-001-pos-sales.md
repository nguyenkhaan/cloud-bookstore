# Spec: SALE-001 — Bán sách tại quầy (POS - Sales)

## Status
Accepted

## Objective
Nhân viên quầy (`CASHIER` hoặc `ADMIN`) lập hóa đơn bán tại quầy từ khi mở hóa đơn nháp, quét `CopyBarcode`, gắn/đổi khách hàng thành viên hoặc khách vãng lai, tính giá và mức giảm theo hạng thành viên, đến khi hoàn tất thanh toán (tiền mặt hoặc chuyển khoản đã xác nhận), cập nhật trạng thái bản sách sang `SOLD` và cộng tổng chi tiêu hợp lệ (`EligibleSpend`) cho khách hàng.

## References
- Feature IDs: `SALE-001`, `SALE-002`, `SALE-003`, `SALE-004`, `SALE-005`, `SALE-006`, `SALE-007`, `SALE-008`, `MEMBER-001`–`MEMBER-006`, `PAY-001`, `CASH-002`, `AUD-001`
- Business rule IDs: `BR-GEN-001`–`BR-GEN-009`, `BR-COPY-001`, `BR-COPY-002`, `BR-INV-004`, `BR-INV-007`, `BR-SALE-001`–`BR-SALE-005`, `BR-MEMBER-001`–`BR-MEMBER-008`, `BR-PAY-001`
- Decision records: `PDR-001`, `PDR-002`, `PDR-003`, `PDR-005`, `PDR-007`, `PDR-008`, `ADR-001`, `ADR-002`, `ADR-003`, `ADR-007`

## Actors and Permissions
| Endpoint | ADMIN | CASHIER | INVENTORY_MANAGER |
| --- | :---: | :---: | :---: |
| `POST /api/sales` | ✔ | ✔ | ✘ (403) |
| `PATCH /api/sales/{id}` | ✔ | ✔ | ✘ (403) |
| `GET /api/sales/{id}` | ✔ | ✔ | ✘ (403) |
| `POST /api/sales/{id}/lines` | ✔ | ✔ | ✘ (403) |
| `DELETE /api/sales/{id}/lines/{lineId}` | ✔ | ✔ | ✘ (403) |
| `POST /api/sales/{id}/cancel` | ✔ | ✔ | ✘ (403) |
| `POST /api/sales/{id}/quote` | ✔ | ✔ | ✘ (403) |
| `POST /api/sales/{id}/complete` | ✔ | ✔ | ✘ (403) |

- Quyền được quản lý qua `[Permission("ADMIN,CASHIER")]` và ma trận RBAC động (`RolePermissionService`, module `Sales`).
- Yêu cầu đảo hóa đơn đã `PAID` (`SALE-008`) được xử lý qua luồng duyệt Admin hiện có (`/api/approvals/disposal-reversal`); `GET /api/sales/{id}` cung cấp dữ liệu chứng từ gốc và cờ cửa sổ 24 giờ cho luồng này.
  - Mọi đường tạo yêu cầu, kể cả `POST /api/approvals/disposal-reversal`, dùng cùng kiểm tra của Sales: hóa đơn gốc bắt buộc, yêu cầu trong 24 giờ kể từ `PaidAt`, không trùng yêu cầu đang chờ; mã và số tiền lấy từ hóa đơn gốc, không tin dữ liệu client.

## Preconditions
- Nhân viên đã đăng nhập hợp lệ với role `ADMIN` hoặc `CASHIER` (hoặc được cấp quyền trên `Sales.*`).
- Có ít nhất một ca thu ngân đang mở (`CashSession.Status == OPEN`) theo `BR-PAY-001` và chỉ mục duy nhất `uq_cash_single_open`.
- Bản sách đưa vào bán phải có `CopyBarcode` hợp lệ, `Status == AVAILABLE`, `Availability` thuộc `BOTH` hoặc `SALE_ONLY`, `SellingPrice > 0`, và chưa bị khóa trong `SaleInvoiceLine` (`Status == ACTIVE`) hoặc `RentalLine` (`Status IN (PENDING_DEPOSIT, RENTING)`).

## Main Flow
1. **Tạo hóa đơn nháp (`POST /api/sales`)**:
   - Backend xác định ca két đang `OPEN` hiện hành (hoặc xác thực `CashSessionId` truyền vào đang `OPEN`).
   - Nếu có `CustomerId`, xác thực khách hàng tồn tại và lấy `MembershipTier`. Nếu `CustomerId` null, tạo hóa đơn cho khách vãng lai (`SaleDiscountPct = 0%`).
   - Tạo `SaleInvoiceModel` với `Status = DRAFT`, `InvoiceNo = null`, các tổng bằng `0`.
2. **Quét bản sách (`POST /api/sales/{id}/lines`)**:
   - Chuẩn hóa `CopyBarcode` (trim + uppercase).
   - Trong transaction (với row-level lock `FOR UPDATE` trên `book_copies` khi chạy PostgreSQL), kiểm tra hóa đơn đang `DRAFT`, kiểm tra điều kiện bán và khóa bản sách qua `SaleInvoiceLineModel` (`Status = ACTIVE`, ràng buộc bởi `uq_sale_line_active_copy`).
   - Snapshot `ListPrice = copy.SellingPrice`, tính `DiscountPct`, `DiscountAmount`, `FinalPrice` và cập nhật `Subtotal`, `DiscountTotal`, `TotalPayable` trên hóa đơn.
3. **Đổi khách hàng trên hóa đơn nháp (`PATCH /api/sales/{id}`)**:
   - Kiểm tra hóa đơn đang `DRAFT`.
   - Gắn `CustomerId` mới hoặc đặt `null` (khách vãng lai).
   - Tính lại `DiscountPct`, `DiscountAmount`, `FinalPrice` cho mọi dòng `ACTIVE` theo hạng mới và cập nhật tổng hóa đơn.
4. **Tính / preview bảng giá (`POST /api/sales/{id}/quote`)**:
   - Mặc định đọc giá hiện tại (`BookCopy.SellingPrice`) và hạng thành viên (của hóa đơn hoặc `CustomerId` truyền vào để preview) để tính từng dòng và tổng cộng mà không thay đổi trạng thái/snapshot hóa đơn.
   - Khi truyền `ApplyToDraft = true` và hóa đơn đang `DRAFT`, đồng bộ cập nhật lại snapshot giá trên các dòng `ACTIVE` và tổng hóa đơn.
5. **Bỏ dòng (`DELETE /api/sales/{id}/lines/{lineId}`) & Hủy hóa đơn nháp (`POST /api/sales/{id}/cancel`)**:
   - `DELETE`: Chỉ cho phép khi hóa đơn đang `DRAFT`; xóa vật lý `SaleInvoiceLineModel` để giải phóng `uq_sale_line_active_copy` và tính lại tổng hóa đơn.
   - `POST /cancel`: Chỉ cho phép khi hóa đơn đang `DRAFT` và không có `PaymentModel` `SUCCEEDED`; chuyển `PaymentModel` `PENDING` (nếu có) sang `CANCELLED`, xóa vật lý các `SaleInvoiceLineModel` của đơn nháp để giải phóng khóa bản sách, chuyển `SaleInvoice.Status = CANCELLED`, và lưu snapshot các `CopyBarcode` đã quét vào `AuditLogs`.
6. **Xem chi tiết hóa đơn (`GET /api/sales/{id}`)**:
   - Trả đầy đủ thông tin hóa đơn, khách hàng/hạng, chi tiết từng dòng (`CopyBarcode`, đầu sách, tập, ấn bản, tình trạng, giá niêm yết, giảm giá, thành tiền, trạng thái dòng `ACTIVE`/`REVERSED`), thanh toán liên quan, và cờ `IsWithinReversalWindow` (còn trong 24 giờ từ `PaidAt` và còn dòng `ACTIVE`) phục vụ chứng từ gốc cho luồng duyệt đảo.
7. **Hoàn tất thanh toán (`POST /api/sales/{id}/complete`)**:
   - Kiểm tra idempotency theo `IdempotencyKey`: nếu hóa đơn đã `PAID` cùng `IdempotencyKey` (hoặc `Payment` đã gắn với chính hóa đơn này), trả kết quả idempotent; nếu key trùng với giao dịch khác, trả `409 Conflict`.
   - Kiểm tra hóa đơn đang `DRAFT` và có ít nhất 1 dòng `ACTIVE`; đồng bộ lại tổng tiền từ các dòng `ACTIVE`.
   - Với `Method == CASH`: kiểm tra ca két gắn hóa đơn vẫn đang `OPEN`, `CashReceived >= TotalPayable`, tạo `PaymentModel` (`Direction = IN`, `PaymentType = SALE`, `Method = CASH`, `Status = SUCCEEDED`, `PaymentNo = TT-...`).
   - Với `Method == BANK_TRANSFER`: bắt buộc truyền `PaymentId` hợp lệ thuộc chính `SaleInvoiceId` này, đã ở trạng thái `SUCCEEDED` và `Amount == TotalPayable`; tuyệt đối không cho client tự đánh dấu `SUCCEEDED`.
   - Cấp `InvoiceNo` liên tục (`HD-000001`, ...) từ sequence `seq_sale_invoice_no`, đặt `Status = PAID`, `PaidAt = now`.
   - Chuyển từng `BookCopy` sang `BookCopyStatus.SOLD` (sau khi xác minh lại đang `AVAILABLE`).
   - Nếu có `CustomerId`: cộng `Customer.EligibleSpend += TotalPayable` và gọi `MembershipService.RecalculateCustomerTierAsync(..., saveChanges: false)` trong cùng transaction.
   - Ghi `AuditLogs` cho hóa đơn và từng bản sách chuyển sang `SOLD`.

## Alternate and Error Flows
- **Không có ca két mở (`OPEN`)** khi tạo đơn hoặc hoàn tất tiền mặt → `409 Conflict`.
- **Quét `CopyBarcode` không tồn tại** → `404 Not Found`.
- **Quét bản sách không đủ điều kiện bán** (`Status != AVAILABLE`, `Availability == RENTAL_ONLY`, chưa có `SellingPrice > 0`) → `409 Conflict` (hoặc `400 Bad Request` nếu thiếu giá bán) kèm trạng thái hiện tại.
- **Quét trùng bản sách** (đã nằm trong chính hóa đơn hoặc đã khóa bởi hóa đơn/phiếu thuê khác qua `uq_sale_line_active_copy` / `RentalLines`) → `409 Conflict`.
- **Thao tác sửa/hủy/quét thêm/bỏ dòng trên hóa đơn không phải `DRAFT`** → `409 Conflict`.
- **Hoàn tất tiền mặt thiếu tiền (`CashReceived < TotalPayable`)** → `400 Bad Request`.
- **Hoàn tất chuyển khoản khi `PaymentId` thiếu, sai hóa đơn, chưa `SUCCEEDED` hoặc lệch số tiền** → `400 Bad Request` hoặc `409 Conflict`.
- **Hoàn tất hóa đơn rỗng (0 dòng `ACTIVE`)** → `400 Bad Request`.

## Data and State Changes
- **Công thức tính giá từng dòng**:
  - `DiscountAmount = (long)Math.Round(ListPrice * DiscountPct / 100m, 0, MidpointRounding.AwayFromZero)`
  - `FinalPrice = ListPrice - DiscountAmount`
  - `Subtotal = Σ ListPrice`, `DiscountTotal = Σ DiscountAmount`, `TotalPayable = Σ FinalPrice` (tính trên các dòng `ACTIVE`).
- **Trạng thái thay đổi khi `complete`**:
  - `SaleInvoice.Status`: `DRAFT` → `PAID`; `InvoiceNo` được gán (`HD-xxxxxx`); `PaidAt` được gán.
  - `BookCopy.Status`: `AVAILABLE` → `SOLD`.
  - `Customer.EligibleSpend`: `+ TotalPayable`; `Customer.TierId`: tính lại theo `MembershipService`.
  - `Payment` (nếu `CASH`): thêm bản ghi `SUCCEEDED`.
- **AuditLog**:
  - `SALE_INVOICE_CREATE`, `SALE_INVOICE_CUSTOMER_UPDATED`, `SALE_INVOICE_QUOTE_APPLIED`, `SALE_INVOICE_CANCEL`, `SALE_INVOICE_COMPLETE`, `BOOK_COPY_STATUS_CHANGE`.

## Acceptance Criteria
1. Given ca két đang `OPEN`, When gọi `POST /api/sales` (có hoặc không có `CustomerId`), Then tạo thành công hóa đơn `DRAFT` với `InvoiceNo = null`; nếu không có ca `OPEN` thì trả `409`.
2. Given bản sách `AVAILABLE` và cho phép bán (`BOTH` hoặc `SALE_ONLY`), When 2 request đồng thời quét cùng `CopyBarcode`, Then chỉ 1 request thành công, request còn lại nhận `409 Conflict` nhờ `FOR UPDATE` và `uq_sale_line_active_copy`.
3. Given bản sách `RENTAL_ONLY` hoặc `RENTED`/`SOLD`/`INVENTORY_LOCKED`, When quét vào hóa đơn, Then bị từ chối với `409 Conflict` nêu rõ trạng thái/kênh.
4. Given khách hàng hạng `REGULAR` (0%), `SILVER` (5%), `GOLD` (10%) hoặc khách vãng lai (0%), When thêm dòng hoặc đổi khách qua `PATCH /api/sales/{id}`, Then giá dòng và tổng hóa đơn tính đúng ở backend theo công thức làm tròn `AwayFromZero`.
5. Given `POST /api/sales/{id}/quote`, When gọi mặc định (`ApplyToDraft = false`), Then trả bảng tính giá preview theo giá hiện tại mà không làm thay đổi DB; When `ApplyToDraft = true` trên đơn `DRAFT`, Then đồng bộ snapshot dòng `ACTIVE`.
6. Given hóa đơn `DRAFT` có các dòng đang khóa bản sách, When gọi `DELETE /lines/{lineId}` hoặc `POST /cancel`, Then xóa vật lý các dòng của đơn `DRAFT`, giải phóng bản sách để hóa đơn khác quét lại được ngay và ghi snapshot vào `AuditLogs` khi hủy.
7. Given hóa đơn `DRAFT` đủ điều kiện thanh toán tiền mặt hoặc có `Payment` `BANK_TRANSFER` đã `SUCCEEDED` khớp số tiền, When gọi `POST /complete` (kể cả retry cùng `IdempotencyKey`), Then hóa đơn chuyển `PAID` (1 lần duy nhất), cấp `InvoiceNo`, bản sách chuyển `SOLD`, `EligibleSpend` được cộng và hạng thành viên được tính lại.
8. Given `INVENTORY_MANAGER`, When gọi bất kỳ API nào của `/api/sales`, Then bị từ chối `403 Forbidden`.

## Non-functional Requirements
- Mọi thao tác ghi đồng thời trên `BookCopy`, `SaleInvoice`, `Payment`, `Customer` phải nằm trong transaction khi dùng PostgreSQL (`Database.IsRelational()`), đồng thời có nhánh fallback tương thích EF Core InMemory cho kiểm thử tự động.
- Không sinh dữ liệu tài chính trùng lặp khi retry mạng (idempotency key cho `complete`).

## Open Questions
- `OQ-006` được giải quyết bởi `ADR-011`: PayOS Hosted Checkout và webhook đã xác thực.
- Để hoàn tất hóa đơn bằng `BANK_TRANSFER`, backend yêu cầu `Payment` ở trạng thái `SUCCEEDED`; URL quay lại từ PayOS không xác nhận thanh toán.
