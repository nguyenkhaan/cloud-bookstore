# Câu hỏi và quyết định còn mở

Tài liệu này là hàng đợi quyết định, không phải implementation plan. Mỗi mục phải được giải quyết bằng cập nhật business rule hoặc decision record trước khi triển khai phần bị ảnh hưởng.

| ID | Mức chặn | Câu hỏi cần quyết định | Ảnh hưởng |
| --- | --- | --- | --- |
| OQ-002 | Resolved | JWT trong HttpOnly cookie, synchronizer CSRF token, JTI revoke/rotation và bearer fallback tạm thời được chốt tại `ADR-003`. | AUTH, bảo mật |
| OQ-003 | Resolved | Bắt buộc `BookCopy.RentalRate > 0`; tính ngày thực tế và ngày quá hạn theo block 24 giờ (làm tròn lên, tối thiểu 1 ngày); làm tròn tiền về số nguyên VNĐ theo [`PDR-010`](./decisions/PDR-010-rental-pricing-rounding-and-damage-policy.md). | Thuê–trả, báo cáo |
| OQ-004 | Resolved | Dùng khung phạt cấu hình tại `SCR-SYS-01` (`SystemSettingsService`), ngoại lệ qua `DamagePenaltyApprovalService`, mọi hư hỏng chuyển `BookCopy` sang `DAMAGED`, sách mất giữ 100% cọc không tính thêm phí thuê/trễ theo [`PDR-010`](./decisions/PDR-010-rental-pricing-rounding-and-damage-policy.md). | Trả sách, tồn kho, tài chính |
| OQ-005 | P1 | Hoàn cọc có bắt buộc theo phương thức nộp ban đầu không? | Thanh toán, đối soát |
| OQ-006 | Resolved | PayOS Hosted Checkout và webhook PayOS HMAC-SHA256; chống trùng theo provider/event và đối soát thủ công chỉ bởi Admin theo `ADR-011`. | Thanh toán chuyển khoản |
| OQ-007 | P1 | Dùng Zalo OA trực tiếp hay nhà cung cấp trung gian; mẫu tin, lịch nhắc và retry ra sao? | Thông báo khách hàng |
| OQ-008 | Resolved | Từ chối với `409 Conflict` khi chi tiền mặt hoặc điều chỉnh rút tiền vượt số dư lý thuyết của két đang mở; nhân viên phải nạp thêm tiền hoặc thanh toán qua chuyển khoản (`BR-CASH-004`, `ADR-010`). | Ca thu ngân |
| OQ-009 | P1 | Hạn mức giá/tổng phiếu thu mua cho Cashier / Thu ngân và Inventory / Quản lý kho là bao nhiêu? | Thu mua, phê duyệt |
| OQ-010 | Resolved | BR-ATT-005. Dùng phiên đăng nhập, chỉ chấm ca bản thân, giờ máy chủ, tối đa 24 giờ kể cả qua ngày. | Chấm công |
| OQ-011 | P1 | Cọc bị giữ, tiền phạt và bồi thường được phân loại kế toán/thuế thế nào? | Báo cáo tài chính/thuế |
| OQ-012 | P2 | Mẫu Excel/PDF và các cột bắt buộc của từng báo cáo là gì? | Xuất báo cáo |
| OQ-013 | Resolved | 2026-12-22: Bỏ module ghi nhận yêu cầu khách hàng (CSR-001) khỏi MVP; chuyển vào "Ngoài phạm vi" của `FEATURE.md`. | Dịch vụ khách hàng |
| OQ-014 | Resolved | 2026-12-22 (phần vận hành): sao lưu PostgreSQL hằng ngày giữ 30 bản, RPO 24 giờ, RTO 4 giờ, audit log giữ tối thiểu 1 năm (`NFR-RES`). Mục tiêu hiệu năng, uptime và coverage vẫn theo `NFR-PERF`/`QUALITY.md`. | NFR, nghiệm thu |

## Quy tắc xử lý

1. `P0`: phải chốt trước khi viết đặc tả hoặc code của vùng ảnh hưởng.
2. `P1`: có thể đặc tả phần không phụ thuộc, nhưng chưa được hoàn tất module.
3. `P2`: có thể trì hoãn tới trước UAT nếu không làm thay đổi mô hình dữ liệu lõi.
4. Khi câu hỏi được giải quyết, ghi decision record hoặc business rule tương ứng, rồi chuyển mục này sang trạng thái đã giải quyết trong lịch sử Git.
