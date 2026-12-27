# PDR-012: Quầy ghi nhận một lần và điều hướng theo công việc

## Status
Accepted (2026-12-27). §1–§4 duyệt khi triển khai Đợt 1; §5 duyệt khi triển khai Đợt 2, kèm hai điều chỉnh: chỉ đổi URL ở nơi cấu trúc thật sự đổi (Quầy, Két tiền, Lịch sử, hộp duyệt), giữ nguyên URL Kho, Báo cáo, Cấu hình, Nhân sự; và cho duyệt hàng loạt các loại rủi ro thấp. Spec liên quan: [`UX-2026-12-27-counter-ia-overhaul`](../specs/UX-2026-12-27-counter-ia-overhaul.md).

## Context
Đánh giá UX ngày 2026-12-27 (`.impeccable/critique/2026-12-27T08-40-01Z__app-frontend-src-features-pos.md`) chấm 20/40. Nguyên nhân chính: giao diện đi theo từng endpoint thay vì theo việc ở quầy. Nhân viên phải bấm "Tạo hóa đơn nháp", chờ server ghi nhận khách, "Lập phiếu" thuê trước khi được quét, và tìm ca két, đối soát, lịch sử trong cùng một header. Menu có 10 mục đặt theo module; việc chờ duyệt nằm ở 3 nơi; "ca làm việc" và "ca két" bị gọi lẫn.

## Decision
1. **Chỉ giữ chỗ khi cần, ghi nhận phần còn lại một lần.**
   - Bán: chọn hoặc đổi khách có hiệu lực ngay trên giao diện. Server được cập nhật ngầm (khi đã có hóa đơn nháp) hoặc khi tạo nháp/thanh toán. Lỗi thì hoàn tác và báo ngay tại ô khách.
   - Quét `CopyBarcode` vẫn gọi server ngay để **giữ bản** (`BR-COPY-002`, tránh hai quầy bán trùng). Dòng hiện ngay ở trạng thái "đang giữ…", chỉ dòng đó chờ, không khóa cả màn hình.
   - Hóa đơn nháp được tạo ngầm ở lần quét đầu. Giá được tính lại tự động khi giỏ đổi; bỏ nút "Tạo hóa đơn nháp" và "Kiểm tra giá".
2. **Cho thuê: quét trước, chọn khách sau.** Trước khi chọn khách, bản đã quét chỉ được kiểm tra trên client theo định nghĩa "thuê được" của `BOOK-004/BOOK-006` và **chưa được giữ**. Khi chọn khách, hệ thống tạo phiếu nháp và giữ tất cả bản trong **một** yêu cầu nguyên tử. Bản nào không còn hợp lệ (đã bị lấy, vượt hạn mức hạng `RENT-002`) được báo theo từng dòng; các bản khác vẫn vào phiếu. Khách vẫn bắt buộc phải có hồ sơ trước khi thu cọc (`RENT-001`).
3. **Số lượng theo ấn bản không thay đổi định danh bản.** Giỏ hàng gộp các dòng cùng ấn bản thành "× N". Nút "+" mở danh sách bản còn giao dịch được **của đúng ấn bản đó** để nhân viên quét hoặc chọn cuốn đang cầm; "−" bỏ bản thêm gần nhất. Hệ thống không bao giờ tự chọn bản thay nhân viên.
4. **Bán và Thuê vẫn là hai giao dịch riêng** trong đợt này. Gộp một giỏ cần một PDR khác.
5. **Điều hướng theo công việc.** Menu gồm 5 nhóm: Tổng quan · Quầy · Kho sách · Khách hàng · Của tôi, cộng nhóm Quản trị chỉ dành cho Admin. Mỗi màn và mỗi tab có URL riêng. "Két tiền" (tiền mặt) và "Chấm công" (ca làm việc) là hai tên riêng. Mọi yêu cầu chờ Admin quyết định nằm trong một hộp "Việc cần duyệt".

## Consequences
- Backend cần nhận danh sách `CopyBarcode` khi tạo phiếu thuê (giữ nguyên tử) và có endpoint danh sách duyệt hợp nhất. Các API bán hiện có đủ dùng cho mục 1.
- Giữa lúc quét (thuê, chưa có khách) và lúc chọn khách, bản có thể bị quầy khác lấy; giao diện phải xử lý lỗi theo từng dòng.
- Đổi URL các màn: route cũ phải chuyển hướng (redirect) để không gãy bookmark và link trong thông báo.
- RBAC không đổi mã quyền; chỉ đổi cách nhóm màn hình.

## Affected Artifacts
`SALE-001`, `SALE-003`, `SALE-007`, `RENT-001`, `RENT-002`, `EXT-*`, `CASH-*`, `ATT-*`, `RBAC-002`, `INV-001`, `INV-004`, `INV-005`; `docs/specs/UX-2026-12-27-counter-ia-overhaul.md`; `docs/plans/UX-2026-12-27-counter-ia-overhaul.md`; `screen-access.policy.ts`, `workspace.route.ts`, `AppRoutes`, các panel POS, `RentalsController`.
