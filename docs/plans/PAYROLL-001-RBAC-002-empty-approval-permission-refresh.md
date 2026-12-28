# PAYROLL-001 and RBAC-002 Empty Approval and Permission Refresh Plan

## Mục tiêu

Ngăn Admin gửi yêu cầu duyệt cho kỳ lương chưa tồn tại hoặc không có nhân viên, trong khi backend vẫn là lớp bảo vệ cuối cùng; giảm tải truy vấn quyền bằng payload tối thiểu và đúng một observer polling trong ứng dụng.

## Phạm vi và ràng buộc

- Feature: `PAYROLL-001`, `RBAC-002`; quyết định `PDR-009`, `ADR-007`.
- Không thay đổi route hoặc hợp đồng OpenAPI: `GET /api/settings/my-permissions` vẫn trả `string[]`.
- Backend phải tiếp tục từ chối mọi request duyệt kỳ không hợp lệ.
- UI dùng `exists` và `allRowsCount` từ API, không dùng danh sách đang bị filter.
- Quyền cập nhật ma trận phải invalidate query quyền ngay sau khi lưu.

## Step FIX-01 — Bảo vệ dữ liệu backend

**Acceptance:** Khởi tạo một kỳ không có chấm công tạo kỳ rỗng; duyệt kỳ đó ném `ConflictException` với thông báo hướng dẫn khởi tạo từ chấm công. Endpoint quyền chỉ đọc cấu hình `rbac.permissions_v1`, không tải metadata ma trận hoặc nhân viên.

**Files:** `app/backend/src/Services/SystemSettingsService.cs`, `app/backend/src/Controllers/SettingsController.cs`, `app/backend.Tests/Services/HrPayrollServiceTests.cs`, test service settings phù hợp.

**Verification:** Focused backend test mới, sau đó `dotnet test backend.sln` và `dotnet build backend.sln`.

## Step FIX-02 — Ngăn request UI không hợp lệ

**Acceptance:** Nút duyệt bị khóa khi kỳ không tồn tại, không có nhân viên, không còn nháp, hoặc initialize/approve đang pending; trạng thái trống hiển thị hướng dẫn chính xác. Kỳ có nhân viên vẫn duyệt được.

**Files:** `app/frontend/src/features/hr/components/PayrollTableSection.tsx`, `app/frontend/tests/hr-payroll-ui.test.mjs`.

**Verification:** Test payroll UI focused, sau đó `bun run test`, `bun run lint`, `bun run build`.

## Step FIX-03 — Một observer quyền và đồng bộ sau đổi RBAC

**Acceptance:** `usePermissions` đọc trạng thái từ một provider đặt sau `AuthProvider`; chỉ provider có `refetchInterval`, đặt 15 giây theo spec và refresh khi focus. Lưu RBAC invalidate cùng query key; consumer vẫn dùng API hook hiện tại.

**Files:** `app/frontend/src/hooks/usePermissions.ts`, provider mới dưới `app/frontend/src/context/`, `app/frontend/src/App.tsx`, test hook/structure phù hợp.

**Verification:** Focused quyền UI, sau đó toàn bộ frontend gates.

## SSOT

`BR-PAYROLL-004` là quy tắc periodic payroll đang có hiệu lực theo PDR-009; đánh dấu `BR-PAYROLL-001` là superseded để tránh mâu thuẫn với Feature Catalog.
