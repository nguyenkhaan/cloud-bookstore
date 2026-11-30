# Câu hỏi và quyết định còn mở

Tài liệu này là hàng đợi quyết định, không phải implementation plan. Mỗi mục phải được giải quyết bằng cập nhật business rule hoặc decision record trước khi triển khai phần bị ảnh hưởng.

| ID | Mức chặn | Câu hỏi cần quyết định | Ảnh hưởng |
| --- | --- | --- | --- |
| OQ-002 | Resolved | JWT trong HttpOnly cookie, synchronizer CSRF token, JTI revoke/rotation và bearer fallback tạm thời được chốt tại `ADR-003`. | AUTH, bảo mật |
| OQ-003 | Resolved 2026-11-30 | Dùng `BookCopy.RentalRate` của từng bản làm đơn giá cho mỗi 24 giờ thực tế; phần 24 giờ lẻ tính thành một ngày; mọi kết quả tiền có phần lẻ làm tròn lên VNĐ nguyên. Chi tiết tại `BR-RENT-009`, `BR-GEN-010`. | Thuê–trả, báo cáo |
| OQ-004 | Resolved 2026-11-30 | Tỷ lệ và trạng thái sau xử lý lấy từ cấu hình `damage_levels` trong database tại lúc tạo quote; tiền bồi thường dựa trên giá bán thực tế của bản sách (giá này phản ánh tình trạng/mức độ mới); làm tròn lên VNĐ nguyên. Snapshot giá trị đã đọc theo revision, không hardcode/default từ seed; thiếu cấu hình thì chặn quote. Chi tiết tại `BR-GEN-009`, `BR-DAMAGE-001`, spec RETURN. | Trả sách, tồn kho, tài chính |
| OQ-005 | P1 | Hoàn cọc có bắt buộc theo phương thức nộp ban đầu không? | Thanh toán, đối soát |
| OQ-006 | Resolved 2026-11-30 | PayOS được chọn cho tiền vào. Webhook dùng chữ ký HMAC-SHA256 theo tài liệu chính thức hiện hành; lưu inbox bền vững trước ACK, retry lỗi tạm thời có backoff, sai lệch/late event đưa vào reconciliation Admin-only có audit. Quyết định tại `ADR-008`; đối chiếu hợp đồng PayOS trước phát hành. | Thanh toán chuyển khoản |
| OQ-007 | P1 | Dùng Zalo OA trực tiếp hay nhà cung cấp trung gian; mẫu tin, lịch nhắc và retry ra sao? | Thông báo khách hàng |
| OQ-008 | P1 | Việc chi tiền mặt vượt số dư lý thuyết của két đang mở được xử lý thế nào? | Ca thu ngân |
| OQ-009 | P1 | Hạn mức giá/tổng phiếu thu mua cho Cashier / Thu ngân và Inventory / Quản lý kho là bao nhiêu? | Thu mua, phê duyệt |
| OQ-010 | P1 | Quy tắc ca qua ngày và cơ chế xác thực check-in/check-out là gì? | Chấm công |
| OQ-011 | P1 | Cọc bị giữ, tiền phạt và bồi thường được phân loại kế toán/thuế thế nào? | Báo cáo tài chính/thuế |
| OQ-012 | P2 | Mẫu Excel/PDF và các cột bắt buộc của từng báo cáo là gì? | Xuất báo cáo |
| OQ-013 | P2 | Module ghi nhận yêu cầu khách hàng cần trường, trạng thái và chính sách xóa nào? | Dịch vụ khách hàng |
| OQ-014 | P1 | Mục tiêu định lượng cho hiệu năng, uptime, backup, RPO/RTO và coverage là gì? | NFR, nghiệm thu |
| OQ-015 | Resolved 2026-11-30 | Giữ PDR-006 hiện hành: không thêm weekly roster, assignment hoặc publish API trong phạm vi này. HR API chỉ nối công theo ca và payroll đã chấp thuận. Schema roster đã được áp dụng theo migration Task 0; giữ nguyên, không drop, nhưng không thêm consumer/API. | Lịch HRM, roster API |

## Quy tắc xử lý

1. `P0`: phải chốt trước khi viết đặc tả hoặc code của vùng ảnh hưởng.
2. `P1`: có thể đặc tả phần không phụ thuộc, nhưng chưa được hoàn tất module.
3. `P2`: có thể trì hoãn tới trước UAT nếu không làm thay đổi mô hình dữ liệu lõi.
4. Khi câu hỏi được giải quyết, ghi decision record hoặc business rule tương ứng, rồi chuyển mục này sang trạng thái đã giải quyết trong lịch sử Git.
