# REPORT-001–004 — Báo cáo nghiệp vụ chi tiết

## Status
Accepted — người dùng yêu cầu triển khai A6 ngày 2026-12-22.

## Phạm vi
Bổ sung vào báo cáo hiện có; không thay đổi chính sách kế toán/thuế, không triển khai A1/A5 hoặc xuất file REPORT-005.

- REPORT-001: từng dòng bán đã thanh toán còn hiệu lực; lọc ngày thanh toán, tên đầu sách, thể loại và nhân viên. Loại dòng đảo, nháp và hủy.
- REPORT-002: bản sách đã giao trong kỳ, sự kiện gia hạn trong kỳ, bản đang quá hạn tại thời điểm đọc, và từng bản đã quyết toán trong kỳ. Tách phí thuê, gia hạn, phạt trễ, hư hỏng và giữ cọc sách mất. Cọc và phí gia hạn dự kiến không phải doanh thu đã quyết toán. Quá hạn là vượt hạn trả, không đồng nghĩa đã phát sinh phạt sau giờ miễn phạt.
- REPORT-003: dòng nhập NCC/thu mua đã hoàn tất trong kỳ, tồn vật lý hiện tại (không gồm đang thuê/đã bán/mất/thanh lý), và chênh lệch của phiên kiểm kê đã đóng trong kỳ. Tồn khả dụng Bán/Thuê tính độc lập theo kênh. Chênh lệch kiểm kê là quan sát, không tự động ghi nhận điều chỉnh tồn.
- REPORT-004: bản ghi công theo ngày làm trong kỳ; bảng lương đã duyệt theo tháng giao với kỳ lọc (tách thực lĩnh/đã trả/chưa trả); các ca két mở trong kỳ với thu/chi tiền mặt và số dư toàn ca. Không cộng chuyển khoản vào két; điều chỉnh chưa duyệt không ảnh hưởng số dư. Ca chưa kiểm đếm hiển thị thiếu dữ liệu, không giả thành 0.

## Quyền và dữ liệu
Các API chi tiết chỉ Admin theo chính sách báo cáo hiện có; nhân viên/kho không được xem dữ liệu lương hoặc báo cáo tài chính toàn cửa hàng. Không thay dữ liệu nguồn. Thời gian lọc theo ngày Việt Nam [00:00 ngày đầu, 00:00 sau ngày cuối). Các view tồn/quá hạn là snapshot hiện tại, UI phải ghi rõ và không giả lập tồn lịch sử.

## Acceptance và kiểm chứng
1. Bốn API `/api/reports/{sales,rentals,inventory,staff-cash}` và bốn màn hình tương ứng hoạt động với dữ liệu thật, có loading/empty/error/retry.
2. Bộ lọc thực hiện trên server; tổng tính trên toàn kết quả lọc, không chỉ trang hiện tại; thứ tự ổn định và trang tối đa 100 dòng.
3. Bộ lọc tiêu đề/thể loại/nhân viên không giới hạn ở danh sách 20/100 phần tử phía client. Mỗi dòng cho xem chứng từ nguồn hoặc bản sách theo quyền API nguồn.
4. Từ chối view sai, ngày đảo hoặc khoảng lớn hơn 367 ngày; không tự đổi kỳ người dùng đã chọn.
5. Dataset kiểm thử bao gồm biên UTC+7, dòng bán đảo, phiếu nháp, quyết toán chưa xong, snapshot tồn, lương nháp và thu/chi két chuyển khoản/điều chỉnh.
6. Chạy test/build backend, test/lint/build frontend, kiểm tra diff; ghi kết quả tại todo.md. Không ghi nhận UAT thật nếu chưa thực hiện.

## Ghi chú đồng bộ contract

OpenAPI được sinh lại từ backend ở cổng riêng 4179 (cổng 4000 dành cho agent khác). Bản A9 đã gỡ endpoint đăng ký nhưng vẫn giữ các form không có route; ba kiểu payload của những form đó được giữ nội bộ trong `auth.type.ts` để không phụ thuộc schema đã biến mất. Không bật lại route/API đăng ký. Các schema và endpoint của agent khác được giữ theo kết quả generator, không sửa contract bằng tay.
