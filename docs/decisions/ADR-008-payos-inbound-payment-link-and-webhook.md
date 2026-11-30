# ADR-008: PayOS cho thanh toán đầu vào tại quầy

## Status

Accepted

## Date

2026-11-30

## Context

POS cần nhận thanh toán không tiền mặt cho hóa đơn bán, tiền cọc thuê và khoản thu bổ sung khi trả sách. Trình duyệt không phải nguồn xác nhận tiền; webhook có thể gửi lặp, đến trễ hoặc không khớp chứng từ. Hệ thống cũng ghi nhận refund và chi lương nhưng không được tự chuyển tiền ra.

## Decision

- Dùng PayOS tạo payment link/QR cho tiền đi vào từ khách tại quầy. Tiền mặt giữ luồng độc lập.
- Backend gọi PayOS; `ClientId`, `ApiKey` và `ChecksumKey` chỉ nằm trong secret store phía server.
- Tạo và xác minh signature theo HMAC-SHA256 và định dạng canonical hiện hành của PayOS. Cần đối chiếu lại tài liệu PayOS trước khi phát hành vì hợp đồng upstream có thể đổi.
- Webhook phải xác minh chữ ký trước khi xử lý. Ghi sự kiện vào inbox bền vững và commit trước khi trả 2xx; khóa duy nhất theo định danh sự kiện provider để retry không tạo bản ghi trùng.
- Chỉ webhook hợp lệ hoặc backend sync trực tiếp với PayOS mới được chuyển khoản sang thành công. Cả hai đi qua cùng một bộ xác thực nguồn, số tiền VND, `orderCode`, `paymentLinkId`, tham chiếu và trạng thái chứng từ.
- Lỗi tạm thời được retry có backoff; giao dịch sai lệch, không còn nguồn hợp lệ hoặc đến sau khi nguồn đã hủy chuyển vào reconciliation, không tự finalize.
- Reconciliation thủ công chỉ dành cho Admin, có lý do, actor, bằng chứng, version và audit. Không cung cấp thao tác “mark paid” cho Cashier.
- Return URL và Cancel URL chỉ hiển thị kết quả trung tính cho trình duyệt; query string không thay đổi trạng thái payment. Hủy/expiry chỉ có hiệu lực khi backend xác nhận với PayOS.
- Không tích hợp payout/refund chuyển khoản qua PayOS. Refund, hoàn cọc và lương chuyển khoản do nhân viên thực hiện bên ngoài rồi ghi nhận reference/bằng chứng theo luồng outbound hiện có.

## Alternatives Considered

- Xác nhận thanh toán từ Return URL hoặc nút UI: loại vì người dùng có thể giả mạo query/status và trình duyệt không chứng minh tiền đã vào.
- Cho Cashier tự xác nhận giao dịch chuyển khoản: loại vì phá vỡ bằng chứng từ ngân hàng và không bảo đảm đối soát.
- Dùng PayOS payout cho tiền đi: loại khỏi scope để không mở quyền chuyển tiền và không gắn nhầm webhook IN với giao dịch OUT.

## Consequences

- Cần HTTPS webhook công khai, secret backend-only, inbox bền vững, idempotency và hàng đợi reconciliation.
- Payment link, webhook, cancel và sync phải chịu được duplicate, timeout, late event và mismatch mà không finalize sai chứng từ.
- Tạo link lỗi không tự chuyển phương thức thanh toán hoặc tạo link vô hạn; giao dịch giữ trạng thái pending để quầy xử lý.
- Thay đổi hợp đồng PayOS cần cập nhật adapter và kiểm chứng lại chữ ký theo tài liệu chính thức.

## Affected Artifacts

- `PAY-001`–`PAY-007`, `CASH-001`–`CASH-005`, `INTEGRATION-001`.
- `BR-PAY-*`, các spec POS và `POS-HRM-API-IMPLEMENTATION-001.md`.

## References

- [PayOS API](https://payos.vn/docs/api/)
- [PayOS webhook](https://payos.vn/docs/du-lieu-tra-ve/webhook/)
- [PayOS signature verification](https://payos.vn/docs/tich-hop-webhook/kiem-tra-du-lieu-voi-signature/)
- [PayOS Return URL](https://payos.vn/docs/du-lieu-tra-ve/return-url/)
