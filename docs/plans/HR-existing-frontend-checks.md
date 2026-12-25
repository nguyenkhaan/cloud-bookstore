# SHIFT-001 / PAYROLL-003 — sửa lỗi kiểm tra HR có sẵn

Spec: [SHIFT-001](../specs/SHIFT-001-ATT-001-figma-hrm-redesign.md), [RBAC-002](../specs/RBAC-002-screen-route-api-enforcement.md). Không thay đổi quy tắc nghiệp vụ hoặc UI.

1. Xóa `pageSubtitle` không còn được render và các biến/import chỉ phục vụ nó trong `PayslipPage`.
2. Thay test đòi câu mô tả cũ bằng test render `WeeklyRoster` với provider thật cho ba role, kiểm tra nút toàn cửa hàng/công bố và `employeeId` gửi tới API từ hook thật.
3. Chạy test HR riêng, toàn bộ test, lint, build frontend và `git diff --check`; ghi evidence vào `todo.md`. Không đổi backend hoặc contract.

Rủi ro: dọn code không được render nên không đổi giao diện; test phải bắt được việc nhân viên vô tình nhận phạm vi toàn cửa hàng.

## Verification

- Tái hiện trước sửa: TS6133 `pageSubtitle`; test lịch ca đòi câu mô tả cũ.
- Sau sửa: focused HR 3/3, toàn bộ workspace 438/438, toàn bộ cây dev sau PR #61 441/441.
- Frontend lint 0 error/0 warning; build đạt, còn cảnh báo chunk >500 kB. `git diff --check` đạt.
- Không đổi UI hoặc backend nên không thêm kiểm tra trình duyệt/backend; chưa UAT với dữ liệu thật.
