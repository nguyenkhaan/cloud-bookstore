# PR #60 — EMP-001, SHIFT-001, ATT-002, PAYROLL-001–003

Spec: [RBAC-002](../specs/RBAC-002-screen-route-api-enforcement.md), [HRM redesign](../specs/SHIFT-001-ATT-001-figma-hrm-redesign.md), [PAYROLL-001](../specs/PAYROLL-001-standard-and-overtime-pay.md); `PDR-009`, `BR-ATT-004`, `BR-ATT-005`, `BR-CASH-004`. Người dùng yêu cầu review và merge những phần cần thiết của PR #60.

1. Giữ guard chi tiền mặt có ca két, công đã chốt/đã trả lương, bổ sung kỳ lương; giữ lỗi/thử lại, validation, khóa nút khi upload và reset state phiếu lương.
2. Ghép với dev mới nhất, giữ test phân quyền thực tế đã có. Loại lối tắt mở phiếu lương không truyền kỳ vì tiện ích này có thể mở sai tháng.
3. Sửa form inline dùng ngày giờ Việt Nam đầy đủ cho ca qua đêm; kiểm tra thời gian cuối cùng trước khi thay đổi bản ghi, từ chối giờ ra không sau giờ vào. Giữ status HTTP khi dịch lỗi payroll và kiểm tra quyền động gửi lại email.
4. Test hồi quy service (thời gian, ca đã trả lương, không ghi tiền khi thiếu ca két, lỗi Axios), kiểm tra browser ca qua đêm/loading/error và màn hình hẹp/rộng. Chạy toàn bộ backend/frontend, build/lint/diff rồi cập nhật PR và merge.

Không thêm dependency, endpoint, DTO, migration hoặc chính sách nghiệp vụ mới. Không chỉnh workspace gốc đang chứa bản sửa HR đã hoàn thành.

## Verification

- Backend toàn bộ: 736 pass, 16 integration skip theo môi trường. Build 0 warning/error. Test mới bắt giờ ra bằng/trước giờ vào, ca đã trả lương, ca qua đêm và không thay đổi bản ghi khi bị từ chối; chi lương thiếu ca két không tạo batch/payment.
- Frontend: 443/443 pass; lint 0 error/0 warning; build pass (cảnh báo chunk >500 kB có sẵn).
- Chromium với API mô phỏng: timestamp ca 23:00–02:00 ngày kế tiếp đúng UTC+7, khởi tạo trước approve khi exists=false, keyboard và không tràn ngang ở 390/768/1440px. Chạy `PLAYWRIGHT_MODULE=/path/to/playwright-core CHROMIUM_PATH=/path/to/chrome bun run test:hr-browser`.
- Giữ nguyên test HR đã có trên dev và các sửa PR #61. Không đổi backend endpoint/DTO/schema nên không tái sinh contract. Không thay đổi quyết định nghiệp vụ. Chưa UAT PostgreSQL/PayOS/SMTP/Cloudinary thật hoặc kiểm thử đồng thời duyệt công/chốt lương.
