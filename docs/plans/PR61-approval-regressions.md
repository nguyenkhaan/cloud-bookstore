# PR #61 — RBAC-002, RETURN-003, SALE-008

Spec: [RBAC-002](../specs/RBAC-002-screen-route-api-enforcement.md), [RENT-001](../specs/RENT-001-rental-extension-return.md), [SALE-001](../specs/SALE-001-pos-sales.md). Sửa theo yêu cầu review/xử lý/merge PR #61, không thay đổi chính sách nghiệp vụ.

1. Dùng audit tạo yêu cầu phạt mới nhất cho người gửi/thời điểm gửi trên danh sách, chi tiết và kiểm soát không tự duyệt. Yêu cầu thiếu audit không được duyệt; phải gửi lại. Dữ liệu lịch sử thiếu audit hiển thị người gửi không xác định và thời điểm phiếu thuê để giữ contract cũ.
2. Yêu cầu đảo hóa đơn từ API Approvals phải có hóa đơn gốc và gọi `SaleService.RequestReversalAsync`: cùng cửa sổ 24 giờ, chống yêu cầu trùng, lấy mã và tiền từ hóa đơn, giữ phương thức hoàn tiền.
3. Test hồi quy: người thuê khác người gửi, gửi lại, thiếu audit, biên 24 giờ, yêu cầu trùng, tiền giả từ client, thiếu hóa đơn và đảo thực tế. Chạy backend build/test, frontend test/lint/build và kiểm tra diff; tách lỗi có sẵn trên base.

Phạm vi: hai approval service, test liên quan và SSOT. Không migration hoặc thay đổi DTO/endpoint/schema. Rủi ro: yêu cầu phạt lịch sử thiếu audit cần gửi lại trước khi duyệt. Chưa thay đổi các module ngoài PR.

## Verification

- Backend toàn bộ: 729 pass, 16 integration tests skip theo môi trường; build đạt, 2 warning NU1900 do không truy cập NuGet.
- Frontend toàn bộ: 440/441; lỗi `hr-shift-ui.test.mjs` thiếu chuỗi UI, build fail TS6133 `pageSubtitle` và lint 1 warning HR. Các file gây lỗi khớp byte với base `b265aaf`, không phải hồi quy của PR.
- `git diff --check` đạt; không đổi frontend, API contract hoặc database schema. Chưa UAT trình duyệt/PostgreSQL thật.
