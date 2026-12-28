# ADR-009: Loại bỏ cơ chế fallback Authorization Bearer, chuẩn hóa xác thực chỉ bằng HttpOnly cookie

## Status

Accepted

## Date

2026-11-29

## Context

`ADR-003` giữ tạm cơ chế fallback `Authorization: Bearer <token>` khi không có access cookie để tương thích chuyển tiếp cho non-browser caller.
Tuy nhiên, toàn bộ endpoint cấp phát phiên (`POST /api/auth/login`, `POST /api/auth/refresh`, `GET /api/auth/session`) hiện chỉ trả `{ csrfToken, user }` và gắn JWT vào HttpOnly cookie, nên không có endpoint nào phát hành JWT ra JSON cho client ngoài trình duyệt.
Theo `PDR-001`, hệ thống chỉ phục vụ nội bộ cửa hàng qua ứng dụng web React tại quầy và không có cổng khách hàng hay consumer độc lập bên ngoài.
Trước quyết định này, mã nguồn duy trì hai đường xác thực với cách áp dụng CSRF khác nhau.
Header `Authorization: Bearer` được ưu tiên hơn cookie `cloudbook_access`, trái với hợp đồng xác thực trình duyệt đã chấp nhận.
Duy trì hai đường xác thực có ngữ nghĩa CSRF khác nhau tạo bề mặt rủi ro leo thang đặc quyền, phình hợp đồng OpenAPI và tăng gánh nặng bảo trì mà không phục vụ nhu cầu thực tế nào.

## Decision

1. **Xác thực chỉ bằng HttpOnly access cookie:** `JwtBearerEvents.OnMessageReceived` chỉ đọc token từ `cloudbook_access` cookie qua `AuthTokenSelector`.
   Khi không có access cookie, handler bắt buộc gọi `context.NoResult()` để ngăn `JwtBearerHandler` mặc định tự đọc `Authorization: Bearer` từ header, đồng thời giữ nguyên luồng anonymous và fallback refresh cookie của `POST /api/auth/logout`.
   Khi có access cookie nhưng rỗng hoặc khoảng trắng, handler gọi `context.Fail("Access cookie is invalid.")` và tuyệt đối không fallback sang header.
2. **Loại bỏ quảng bá và cấu hình Bearer ở tầng HTTP/OpenAPI:**
   - Xóa `WWW-Authenticate: Bearer` khỏi `ApiHandlerException` và xử lý `JwtBearerEvents.OnChallenge` để trả `401 Unauthorized` không quảng bá scheme `Bearer`.
   - Loại bỏ scheme `Bearer` khỏi OpenAPI document và operation security requirements (thay bằng `CookieSecuritySchemeTransformer` và `CookieSecurityOperation` chỉ khai báo `CookieAuth` và `CsrfToken`).
   - Loại bỏ `"Authorization"` khỏi danh sách CORS `WithHeaders(...)` trong `Program.cs`.
3. **Bảo vệ CSRF đồng nhất:** Mọi request unsafe đã xác thực tới endpoint yêu cầu authorization đều phải qua kiểm tra Origin và `X-CSRF-Token` trong `CsrfProtectionMiddleware`; không còn ngoại lệ bypass cho Bearer-only.
4. **Giữ nguyên phần lõi của `ADR-003`, `ADR-005` và `ADR-008`:** Cơ chế HttpOnly access/refresh cookie, Redis JTI allowlist, synchronizer CSRF token ổn định theo phiên, và phân tách `503` vs `401` tiếp tục giữ nguyên hiệu lực.

## Alternatives Considered

### Sửa thứ tự ưu tiên cookie-trước nhưng vẫn giữ Bearer fallback

- *Good:* Giữ khả năng tương thích ngược nếu có caller nội bộ gửi `Authorization: Bearer` khi không gửi cookie.
- *Rejected because:* Không có endpoint nào trong API trả về access JWT trong JSON, `PDR-001` giới hạn phạm vi nội bộ trình duyệt, và việc giữ đường Bearer-only tiếp tục duy trì một luồng xác thực bỏ qua CSRF và làm phức tạp OpenAPI/testing.

## Consequences

- **Good:** Loại bỏ hoàn toàn xung đột ưu tiên giữa cookie và Bearer header, đóng bề mặt bypass CSRF của Bearer-only, và đồng bộ mã nguồn với tài liệu kiến trúc và OpenAPI.
- **Good:** Rút gọn CORS allowed headers và loại bỏ header `WWW-Authenticate: Bearer` gây nhiễu cho client.
- **Bad:** Mọi script hoặc công cụ gọi API trực tiếp không thể gửi `Authorization: Bearer`; thay vào đó phải dùng cookie jar từ `POST /api/auth/login` kèm header `X-CSRF-Token` và `Origin` hợp lệ cho unsafe methods.

## Architectural Invariants

- `AuthTokenSelector` MUST NOT parse or return `Request.Headers.Authorization` Bearer tokens.
- `JwtBearerEvents.OnMessageReceived` MUST call `context.NoResult()` when the access cookie is absent so ASP.NET Core `JwtBearerHandler` cannot fall back to `Request.Headers.Authorization`.
- `JwtBearerEvents.OnChallenge` and `ApiHandlerException` MUST NOT emit `WWW-Authenticate: Bearer`.
- OpenAPI components and operation security requirements MUST NOT expose a `Bearer` security scheme.
- `CsrfProtectionMiddleware` MUST NOT bypass Origin/CSRF checks for authenticated unsafe requests on authorized endpoints.

## Affected Artifacts

- `docs/decisions/ADR-003-browser-cookie-authentication.md` (cập nhật dòng `Status` ghi nhận phần Bearer fallback đã bị thay thế bởi `ADR-009`)
- `docs/decisions/README.md`
- `docs/specs/AUTH-001-browser-cookie-session.md`
- `docs/guides/cookie-authorization.md`
- `app/backend/Program.cs`
- `app/backend/src/Configurations/AuthTokenSelector.cs`
- `app/backend/src/Configurations/CsrfProtectionMiddleware.cs`
- `app/backend/src/Configurations/CookieSecuritySchemeTransformer.cs`
- `app/backend/src/Configurations/CookieSecurityOperation.cs`
- `app/backend/src/Controllers/AuthController.cs`
- `app/backend/src/Exceptions/ApiHandlerException.cs`
- `app/backend.Tests/` and `app/frontend/tests/e2e/auth-hardening.api.mjs`
