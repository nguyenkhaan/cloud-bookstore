# Spec: INV-004 — Đợt kiểm kê theo CopyBarcode

## Status
Accepted — phạm vi và triển khai được người yêu cầu xác nhận ngày 2026-12-13.

## Objective
Nhân sự kho và Admin kiểm kê một danh sách bản sách vật lý, không để các bản đó xuất kho trong khi kiểm kê hoặc chờ xử lý chênh lệch.

## References
- `INV-004`, `INV-005`; `BR-COPY-002`, `BR-INV-002`, `BR-INV-003`; `WF-06`; `PDR-005`.
- Kế hoạch `P10-S02` trong `docs/plans/phase-10-kiem-ke-va-dieu-chinh-kho.md`.

## Actors and Permissions
`INVENTORY_MANAGER` và `ADMIN` được mở, xem, quét, hoàn tất và hủy đợt nếu có quyền API tương ứng. `CASHIER` không truy cập.

## Preconditions
Phạm vi là 1–1000 `CopyBarcode` duy nhất của các bản đang `AVAILABLE` hoặc `DAMAGED`. Mỗi bản chỉ thuộc một đợt đang khóa tại một thời điểm. Các bản có giao dịch hoặc trạng thái khác không được đưa vào đợt.

## Main Flow
1. `POST /api/inventory-checks` với `copyBarcodes` tạo đợt, chụp `ExpectedStatus` cho từng bản và chuyển bản sang `INVENTORY_LOCKED` trong cùng transaction.
2. `GET /api/inventory-checks/{id}` trả phạm vi, trạng thái, số bản đã quét và đề nghị điều chỉnh liên kết.
3. `POST /api/inventory-checks/{id}/scans` với `copyBarcode`, tùy chọn `observedStatus` (`AVAILABLE` hoặc `DAMAGED`), ghi nhận bản được tìm thấy.
4. `POST /api/inventory-checks/{id}/complete` đối chiếu: bản không quét đề nghị `LOST`; bản quét `DAMAGED` đề nghị `DAMAGED`; bản khớp được mở khóa. Đề nghị liên kết `inventory_checks` và chờ Admin xử lý theo `INV-005`.
5. `POST /api/inventory-checks/{id}/cancel` chỉ cho đợt `OPEN`, trả mọi bản về trạng thái trước kiểm kê.

## Alternate and Error Flows
- Mã rỗng, trùng, không tồn tại hoặc ngoài phạm vi bị từ chối. Quét trùng và thao tác sau khi đợt đóng trả xung đột.
- Bản đã bị khóa hoặc đổi trạng thái đồng thời không được mở đợt mới; cập nhật trạng thái khác dựa trên bản cũ trả xung đột.
- Đề nghị được duyệt nhưng chưa áp dụng vẫn giữ khóa. Khi Admin áp dụng, trạng thái bản chuyển sang trạng thái được duyệt; khi từ chối hoặc hủy, bản trở về `ExpectedStatus`.
- Hủy đợt sau hoàn tất bị từ chối để bảo toàn các đề nghị đã tạo.

## Data and State Changes
Tạo `inventory_check_batches`; thêm `BatchId` nullable vào `inventory_checks` để giữ tương thích các bản ghi đề nghị điều chỉnh cũ. Mọi bước ghi và audit của đợt thực hiện trong transaction. Không dùng ISBN để xác định bản vật lý.

## Acceptance Criteria
- Mở đợt khóa đúng các `CopyBarcode` được chọn và lưu phạm vi sau khi khởi động lại.
- Không xuất kho hoặc sửa trạng thái thủ công khi bản đang khóa.
- Quét trùng/ngoài phạm vi bị từ chối; tiến độ phản ánh số bản đã quét.
- Hoàn tất không tự áp dụng chênh lệch; đề nghị được duyệt theo luồng Admin hiện có.
- Hủy đợt đang mở giải phóng khóa; từ chối/hủy đề nghị sau hoàn tất giải phóng khóa tương ứng.

## Non-functional Requirements
Khóa và giải phóng khóa phải nguyên tử; các thao tác trong cùng đợt được tuần tự hóa trên PostgreSQL. Quyền API và CSRF theo chính sách backend hiện có.

## Open Questions
Không có câu hỏi chặn phần API. Giao diện quét liên tục của `P10-S02` thuộc một lát cắt sau.
