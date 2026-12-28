# Decision records

Thư mục này lưu lý do và hệ quả của các quyết định khó đảo ngược. Không xóa record cũ; khi thay đổi, tạo record mới và đánh dấu record cũ `Superseded`.

## Tiền tố

- `PDR`: Product Decision Record — phạm vi, vai trò và chính sách nghiệp vụ.
- `ADR`: Architecture Decision Record — framework, database, auth, API và hạ tầng.

## Vòng đời

`Proposed` → `Accepted` → `Superseded` hoặc `Deprecated`

## Mẫu

```markdown
# ADR-NNN: Tên quyết định

## Status
Proposed

## Date
YYYY-MM-DD

## Context
Vấn đề, ràng buộc và lý do cần quyết định.

## Decision
Quyết định cụ thể.

## Alternatives Considered
Các phương án và lý do không chọn.

## Consequences
Hệ quả tích cực, tiêu cực và công việc kéo theo.

## Affected Artifacts
Feature, business rule, spec hoặc mã nguồn bị ảnh hưởng.
```

## Danh sách hiện tại

| Record | Trạng thái | Nội dung |
| --- | --- | --- |
| [`PDR-001`](./PDR-001-internal-store-only.md) | Accepted | Hệ thống chỉ phục vụ nội bộ cửa hàng |
| [`PDR-002`](./PDR-002-three-roles-and-approval.md) | Superseded in part | Ba role và Admin duyệt ngoại lệ; canonical identifiers superseded by PDR-008 |
| [`PDR-003`](./PDR-003-rental-and-membership-policy.md) | Accepted | Chính sách thuê và thành viên |
| [`PDR-004`](./PDR-004-required-integrations-and-fallbacks.md) | Accepted | Tích hợp thật và fallback |
| [`PDR-005`](./PDR-005-title-edition-copy-identification.md) | Accepted | Tách đầu sách, ấn bản và bản vật lý |
| [`PDR-006`](./PDR-006-simple-staff-payroll-and-cash.md) | Accepted | Chấm công, lương và két tối giản cho MVP |
| [`PDR-007`](./PDR-007-dual-channel-book-copy-availability.md) | Accepted | Bản sách mặc định dùng được cho cả bán và thuê |
| [`PDR-008`](./PDR-008-canonical-role-identifiers.md) | Accepted | Canonical `ADMIN`, `CASHIER`, `INVENTORY_MANAGER` role identifiers |
| [`PDR-009`](./PDR-009-periodic-hrm-requests-payroll-and-direct-onboarding.md) | Accepted; registration clause superseded by PDR-011 | Full HRM workflows, direct staff onboarding, requests and periodic payroll |
| [`PDR-010`](./PDR-010-rental-pricing-rounding-and-damage-policy.md) | Accepted | Chốt `OQ-003` và `OQ-004`: đơn giá thuê, tính ngày theo block 24h, làm tròn VNĐ và khung phạt hư hỏng/mất sách |
| [`PDR-011`](./PDR-011-employee-email-registration.md) | Accepted | Giữ đăng ký nhân viên qua email song song với Admin mời nhân viên; thay thế riêng phạm vi bỏ tự đăng ký của PDR-009 |
| [`PDR-012`](./PDR-012-counter-deferred-commit-and-task-based-navigation.md) | Accepted | Quầy ghi nhận một lần (giữ bản khi quét, khách chọn ngay), thuê quét trước chọn khách sau, số lượng theo ấn bản, điều hướng 5 nhóm theo công việc |
| [`ADR-001`](./ADR-001-postgresql-primary-database.md) | Accepted | PostgreSQL là cơ sở dữ liệu chính |
| [`ADR-002`](./ADR-002-aspnet-core-backend.md) | Accepted | ASP.NET Core là backend chính thức |
| [`ADR-003`](./ADR-003-browser-cookie-authentication.md) | Accepted (Bearer fallback superseded by `ADR-009`) | JWT browser session dùng HttpOnly cookie và synchronizer CSRF token |
| [`ADR-005`](./ADR-005-stable-session-csrf-token-and-csrf-scope.md) | Accepted | CSRF token ổn định theo phiên; chỉ kiểm tra CSRF ở endpoint cần đăng nhập |
| [`ADR-006`](./ADR-006-integration-secret-protection.md) | Accepted | Mã hóa secret tích hợp bằng Data Protection và giữ bền bộ khóa |
| [`ADR-007`](./ADR-007-dynamic-role-permissions-and-immediate-config.md) | Accepted | Quyền động theo thao tác API; cấu hình hiệu lực ngay và lưu audit |
| [`ADR-008`](./ADR-008-recoverable-session-outage-503.md) | Accepted | Bổ sung ADR-003: giữ phiên khi lỗi hạ tầng tạm thời trả `503`; kết thúc phiên không hợp lệ với `401` |
| [`ADR-009`](./ADR-009-remove-bearer-fallback.md) | Accepted | Chỉ xác thực bằng HttpOnly cookie; loại bỏ Bearer fallback |
| [`ADR-010`](./ADR-010-vietqr-and-bank-webhook-integration.md) | Superseded by ADR-011 | VietQR EMVCo, webhook ngân hàng idempotent và đối soát Admin |
| [`ADR-011`](./ADR-011-payos-payment-gateway-and-hosted-checkout.md) | Accepted (Superseded in part by ADR-012) | PayOS Hosted Checkout, webhook có chữ ký và đối soát Admin |
| [`ADR-012`](./ADR-012-payos-backend-env-configuration.md) | Accepted | Cấu hình khóa và URL PayOS từ env backend (`PayOS__*`); UI chỉ cấu hình thời hạn link |

Quyết định xác thực vẫn mở tại [`OPEN_QUESTIONS.md`](../OPEN_QUESTIONS.md); backend tuân theo `ADR-002`.
