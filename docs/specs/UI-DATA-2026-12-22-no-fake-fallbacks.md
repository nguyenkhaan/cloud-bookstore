# UI-DATA: Dữ liệu hiển thị phải có nguồn thật

## Trạng thái
Accepted theo yêu cầu chủ dự án ngày 2026-12-22. Liên quan `CONFIG-001`, `SALE-004`, `REPORT-005`, `AUTH-003`, `WEB-001`, `CAT-001` và quy trình thu mua.

## Tiêu chí chấp nhận
- Hồ sơ khách hàng và POS bán hiển thị ngưỡng, quyền lợi, giảm giá từ `GET /api/settings/membership-policy`. Khi chính sách chưa tải được, không hiện ngưỡng/giảm giá tự tạo. Hóa đơn đã lập vẫn dùng snapshot chiết khấu từ API hóa đơn.
- POS thu mua chỉ cho in barcode do backend sinh sau khi hoàn tất chi tiền; bản nháp không có barcode giả. Cảnh báo hạn mức dùng `GET /api/settings/buyback-policy`, không tuyên bố trong hạn mức nếu thiếu chính sách. Badge bản nháp khác badge chờ Admin.
- Cấu hình thuê hiển thị thời gian miễn phạt đang nhập và giới hạn hạng từ chính sách thành viên. Các nhãn ngày, phiên bản, người đổi không dùng dữ liệu ví dụ khi thiếu API.
- Tem phiếu nhập giữ Grade từng dòng từ chứng từ. Báo cáo thuế chỉ hiện badge đã đối chiếu khi API trả `true`; dashboard không tự tạo mục tiêu PayOS.
- Sidebar không có email hỗ trợ không được cấu hình; trang giới thiệu không hiển thị tên file ảnh thiếu; trang 404 có nội dung tiếng Việt và lối về tổng quan.
- Xóa các component HR và placeholder không có import runtime. Giữ trọn luồng đăng ký nhân viên, xác minh email, trang, API và test theo `PDR-011`.

## Kiểm chứng
Test helper chính sách với cấu hình thay đổi và thiếu dữ liệu, test route/API đăng ký, test nguồn Grade và in tem, build/lint/frontend/backend test; kiểm tra UI ở trạng thái tải/lỗi và các kích thước màn hình.
