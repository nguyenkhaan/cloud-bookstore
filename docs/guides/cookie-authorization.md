# Hướng dẫn xác thực bằng cookie và chống CSRF

## Đăng nhập và gửi yêu cầu

1. Gọi `POST /api/auth/login` với email, mật khẩu và chế độ gửi thông tin xác thực (`withCredentials` trên Axios).
2. Trình duyệt lưu `cloudbook_access` và `cloudbook_refresh` từ `Set-Cookie`.
   Hai JWT chỉ nằm trong cookie `HttpOnly`, không được ghi vào `localStorage`, `sessionStorage` hoặc phản hồi JSON.
   Phản hồi JSON chứa `{ csrfToken, user }`.
3. Frontend giữ `csrfToken` trong bộ nhớ và lưu bản sao trong `sessionStorage` riêng của từng tab với khóa `cloud-bookstore.csrf-token`.
   Token đồng bộ này không phải là thông tin xác thực và được gửi qua `X-CSRF-Token` khi gọi các API thay đổi dữ liệu yêu cầu phiên đăng nhập.
   Yêu cầu này phải đến từ `Origin` được cấu hình cho frontend.
   Frontend xóa cả hai bản sao khi đăng xuất hoặc khi phiên không thể khôi phục.

API được bảo vệ chỉ xác thực bằng access cookie.
Header `Authorization` không xác thực người dùng; nếu không có access cookie hợp lệ, API trả `401` mà không gửi `WWW-Authenticate: Bearer`.
Khi gọi API bằng công cụ ngoài trình duyệt, dùng cookie jar để nhận và gửi cookie, cùng `Origin` và `X-CSRF-Token` hợp lệ cho yêu cầu thay đổi dữ liệu.
Không ghi cookie, JWT hoặc CSRF token vào nhật ký.

## Kiểm tra CSRF

`CsrfProtectionMiddleware` chạy sau `UseAuthentication()` và trước `UseAuthorization()`.
Nó kiểm tra `Origin` và CSRF token của phiên đối với yêu cầu đã xác thực trên các endpoint được bảo vệ sử dụng `POST`, `PUT`, `PATCH` hoặc `DELETE`.
Các phương thức `GET`, `HEAD`, `OPTIONS` và `TRACE` không cần CSRF token.
Các luồng công khai như đăng nhập, đăng ký và đặt lại mật khẩu không yêu cầu CSRF token của phiên cũ; luồng refresh tự kiểm tra cookie và CSRF.

Khi thiếu hoặc sai CSRF token, backend trả `403` với `code: "CSRF_TOKEN_INVALID"`.
Frontend đọc lại token qua `GET /api/auth/session` và thử lại đúng một lần.
Token không thay đổi giữa các lần đọc trong cùng một phiên; đăng nhập hoặc refresh tạo token mới.
Xem [`ADR-005`](../decisions/ADR-005-stable-session-csrf-token-and-csrf-scope.md) về phạm vi CSRF.

## Làm mới và đăng xuất

`POST /api/auth/refresh` xác minh refresh cookie và `X-CSRF-Token` trước khi đổi cả hai cookie và CSRF token.
`POST /api/auth/logout` vẫn nhận refresh cookie nếu access cookie không còn sử dụng được, nhưng chỉ thu hồi phiên khi xác minh được `Origin` và CSRF token.
Xem [đặc tả AUTH-001](../specs/AUTH-001-browser-cookie-session.md) về cách xử lý `401`, `403` và `503`.

## OpenAPI và CORS

OpenAPI khai báo `CookieAuth` cho endpoint được bảo vệ và yêu cầu thêm `CsrfToken` cho các thao tác thay đổi dữ liệu.
CORS giới hạn theo origin được cấu hình, cho phép gửi cookie và chấp nhận `Content-Type`, `Accept` và `X-CSRF-Token`.
Xem [`ADR-009`](../decisions/ADR-009-remove-bearer-fallback.md) về quyết định loại bỏ Bearer fallback.
