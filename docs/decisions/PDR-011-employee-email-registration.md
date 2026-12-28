# PDR-011: Giữ đăng ký nhân viên bằng email

## Status
Accepted (2026-12-22). Thay thế riêng quyết định bỏ tự đăng ký trong PDR-009.

## Context
PDR-009 chọn Admin tạo tài khoản trực tiếp và bỏ luồng tự đăng ký. Chủ dự án yêu cầu giữ lại trang, API và quy trình đăng ký nhân viên bằng email trong đợt sửa dữ liệu giả trên UI.

## Decision
- Giữ luồng Admin mời nhân viên theo AUTH-002.
- Đồng thời cho phép đăng ký nhân viên qua `/register`, xác minh email qua `/verify-register` và gửi lại thư xác minh. Các endpoint tương ứng là `POST /api/auth/register`, `/verify`, `/verification-resends`.
- Đăng ký chỉ nhận miền email được cấu hình trên backend, kiểm tra chính sách mật khẩu và tạo tài khoản `CASHIER` ở trạng thái `PENDING_OTP`; chỉ kích hoạt sau khi xác minh liên kết email.
- Giữ giới hạn gửi email, thông báo lỗi riêng tư, Origin allowlist và các ràng buộc xác thực hiện có. Không thêm role nghiệp vụ.

## Consequences
Luồng đăng ký và luồng Admin mời nhân viên cùng tồn tại. Các màn hình và API đăng ký phải được kiểm thử cùng nhau; quản trị viên triển khai cần cấu hình miền email được phép và SMTP.

## Affected Artifacts
`AUTH-002`, `AUTH-003` trong `docs/FEATURE.md`; `AuthController`, `AppRoutes`, chính sách route, OpenAPI contract và các test xác thực.
