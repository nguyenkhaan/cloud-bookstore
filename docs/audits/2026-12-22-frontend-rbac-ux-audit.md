# Rà soát lỗi toàn hệ thống: Phân quyền, UX, Dữ liệu giả, Nghiệp vụ — 2026-12-22

## Phạm vi & cách rà soát

- Rà soát tĩnh trên nhánh `dev` (HEAD `78a020f`) cộng với working tree hiện tại (74 file frontend chưa track).
- Đã chạy: `bunx tsc -b --noEmit` (frontend), `dotnet build app/backend`, `dotnet ef migrations has-pending-model-changes`.
- Đối chiếu `[Authorize]` / `[Permission]` của backend với `screen-access.policy.ts`, gating trong page và permission code mà frontend dùng.
- Đối chiếu từng Feature ID trong `docs/FEATURE.md` với controller, service, model của backend và màn hình frontend (mục **A** bên dưới). Lưu ý: `FEATURE.md` đang ở trạng thái *Proposed*.
- **Đợt 2 (sau commit `d1c94f8`):**
  - Đối chiếu logic trong service backend với `BUSINESS_RULES.md`, `WORKFLOWS.md`, PDR-003/005/007/010 (mục **B**).
  - Chấm UX từng trang: KPI, bảng, phân trang, modal, số lượng text phụ (mục **U**).
  - So đường dẫn trong `api-contract.ts` với route backend.
  - Tổng hợp đề xuất tối ưu nghiệp vụ (mục **P**).
- Chưa mở trình duyệt, chưa gọi API thật, chưa sửa code (ngoài R1, R2 đã xử lý).

## Bảng tổng hợp toàn bộ lỗi

| Mức | ID     | Lỗi                                                                                                     | Trạng thái    |
| ---- | ------ | -------------------------------------------------------------------------------------------------------- | --------------- |
| 🔴   | R1     | Frontend không build được (74 file refactor dở)                                                     | ✅ Đã xử lý |
| 🔴   | R2     | Admin bị 403 với endpoint mới sau khi lưu ma trận quyền                                            | ✅ Đã xử lý |
| 🔴   | R3     | Admin có thể tự khoá quyền của chính mình                                                        | ✅ Đã xử lý |
| 🔴   | R4     | Hai hệ phân quyền frontend/backend không đồng bộ → "hiện nhưng bấm 403"                       |                 |
| 🔴   | R5     | POS "Chọn nhanh bộ sách" dùng dữ liệu giả                                                         |                 |
| 🔴   | M1     | Ma trận tập Bộ sách tự bịa số bản sách                                                          |                 |
| 🔴   | M2     | Frontend gán giá bìa 50.000đ khi mở lại phiếu nhập                                               | ✅ Đã xử lý |
| 🔴   | A1     | Duyệt đảo giao dịch chỉ ghi audit log, không đảo thật                                           | ✅ Đã xử lý |
| 🔴   | A2     | Phiếu xuất kho / yêu cầu xuất hủy lưu trong `AuditLogs`                                         | ✅ Đã xử lý |
| 🔴   | A3     | Chưa có phiếu kiểm kê theo phạm vi, không khóa bản sách                                        | ✅ Đã xử lý |
| 🔴   | A4     | Gửi Zalo giả, outbox không có worker                                                                 |                 |
| 🔴   | B1     | "PIN quản lý" thu mua: gõ 4 ký tự bất kỳ là vượt duyệt Admin                                  | ✅ Đã xử lý |
| 🔴   | B2     | Thu mua không khớp ấn bản → tự gán vào ấn bản đầu tiên trong DB                             | ✅ Đã xử lý |
| 🔴   | B3     | Backend tự đặt giá bán 50.000đ và giá thuê = giá bán/15 (trái PDR-010)                       | ✅ Đã xử lý |
| 🔴   | B4     | Sách thu mua vào thẳng Khả dụng với giá bán tự suy (×1,4), bỏ bước định giá              | ✅ Đã xử lý |
| 🔴   | U1     | Danh sách Bộ sách, Đầu sách, Bản sách bị cắt ở 20 bản ghi, không phân trang                | ✅ Đã xử lý |
| 🟠   | O1     | Tiền két 6.065.000đ và hạn mức thu mua viết cứng (cả frontend lẫn backend, xem B5)             |                 |
| 🟠   | O2     | Thu ngân không sửa được khách hàng dù backend cho phép                                         | ✅ Đã xử lý |
| 🟠   | O3     | Policy POS mâu thuẫn với Quản lý kho                                                                | ✅ Đã xử lý |
| 🟠   | O4     | Ma trận RBAC có dòng không có tác dụng                                                            | ✅ Đã xử lý |
| 🟠   | O5     | Nhập/Xuất kho: form trước, danh sách giấu trong modal                                              |                 |
| 🟠   | O6     | Trang Bộ sách: KPI + card, không phân trang                                                          |                 |
| 🟠   | O7     | Lỗi encoding "B?n ch?a ???c c?p quy?n…"                                                                | ✅ Đã xử lý |
| 🟠   | O8     | NuGet `Microsoft.Bcl.Cryptography` có lỗ hổng high                                                  | ✅ Đã xử lý |
| 🟠   | M3     | Gợi ý giá thu mua dùng giá bìa giả 80.000đ                                                       |                 |
| 🟠   | M4     | Nút "Combo Full Set", "Sao chép tập khuyết" không làm gì                                          |                 |
| 🟠   | M5     | KPI tỷ lệ đủ bộ tự đặt mục tiêu 10 tập                                                        |                 |
| 🟠   | A5     | Không có danh sách hóa đơn bán                                                                    | ✅ Đã xử lý |
| 🟠   | A6     | Thiếu báo cáo REPORT-001..004                                                                         | ✅ Đã bổ sung; chờ UAT |
| 🟠   | A7     | Không có thông báo nội bộ, nhật ký gửi, gửi lại                                               |                 |
| 🟠   | A8     | Thiếu cấu hình thu mua                                                                                |                 |
| 🟠   | A9     | Còn luồng tự đăng ký, mâu thuẫn PDR-009                                                          | ✅ Đã xử lý |
| 🟠   | A10    | Admin không mở khóa được tài khoản bị khóa do đăng nhập sai                                 | ✅ Đã xử lý |
| 🟠   | B5     | Backend trả "tiền két trước" = tiền đầu ca + 5.000.000 (số bịa)                                |                 |
| 🟠   | B6     | Đổi ngưỡng hạng thành viên không tính lại hạng khách cũ; không kiểm tra thứ tự ngưỡng | ✅ Đã xử lý |
| 🟠   | B7     | Xuất kho: không có API từ chối, bản sách không bị khóa khi phiếu chờ duyệt                  | ✅ Đã xử lý |
| 🟠   | B8     | Thu mua khớp ISBN bằng `Contains` và tải toàn bộ ấn bản vào bộ nhớ                          |                 |
| 🟠   | U2     | Thu mua chỉ tìm được trong 100 ấn bản đầu tiên                                                 | ✅ Đã xử lý |
| 🟠   | U3     | 8 trang danh sách mở đầu bằng 4–5 thẻ KPI                                                         |                 |
| 🟡   | Y1     | ~210 đoạn text phụ, ~97 badge                                                                         |                 |
| 🟡   | Y2     | Tên người dùng dự phòng viết cứng                                                                |                 |
| 🟡   | Y3     | Code mock còn sót                                                                                      |                 |
| 🟡   | Y4     | Nhãn "Ca làm việc & Két lương" sai nghĩa                                                          |                 |
| 🟡   | Y5     | Screen code trong tên file                                                                              |                 |
| 🟡   | Y6     | `HealthController` chặn Admin                                                                         | ✅ Đã xử lý |
| 🟡   | Y7     | Đọc lại ma trận quyền từ DB mỗi request                                                           |                 |
| 🟡   | Y8     | 20 migration chắp vá                                                                                   |                 |
| 🟡   | Y9     | Hiệu ứng tuyết rơi trên toàn app                                                                   |                 |
| 🟡   | M6–M8 | Fallback giả trong Cấu hình, modal nhập trọn bộ, POS                                               |                 |
| 🟡   | A11    | CSR-001, OPS-002 chưa chốt                                                                             |                 |
| 🟡   | B9     | Chặn thuê "quá hạn" không tính thời gian miễn phạt                                              | ✅ Đã xử lý |
| 🟡   | B10    | Phiếu thu mua lưu dữ liệu có cấu trúc trong chuỗi ghi chú                                       | ✅ Đã xử lý |
| 🟡   | U4     | Thư mục `features/bookseries` không được route (code chết)                                      |                 |
| 🟡   | U5     | Tên trang/breadcrumb kiểu slop ("Hồ sơ 360°", "Lập & Quản lý…")                                 |                 |

**Mức độ**

| Mức     | Ý nghĩa                                                                                   |
| -------- | ------------------------------------------------------------------------------------------- |
| 🔴 Đỏ  | Chặn build/deploy, Admin bị chặn, hoặc nghiệp vụ tiền/kho chạy trên dữ liệu giả |
| 🟠 Cam   | Gây cản trở thao tác, quyền lệch, hiển thị sai rõ ràng                            |
| 🟡 Vàng | Text/badge thừa, code chết, dọn dẹp                                                     |

## Điểm cần biết trước

1. **Lỗi 403 chủ yếu do cơ chế phân quyền, không phải do từng nút riêng lẻ.** Backend dùng ma trận quyền động (lưu trong DB, Admin chỉnh được), còn đa số màn hình frontend dùng bảng quyền viết cứng. Hai bên lệch nhau.
2. **Các trang đang chạy đã nối API gần hết, nhưng vẫn còn chỗ hiển thị dữ liệu giả** — đáng chú ý nhất là ma trận tập trong trang Bộ sách tự bịa số bản sách, và giá bìa mặc định 50.000đ/80.000đ khi nhập kho/thu mua (xem mục **M**). ~~74 file refactor bỏ dở~~ đã được xoá (R1).
3. **Còn thiếu một số nghiệp vụ và API** so với `FEATURE.md`: đảo giao dịch, phiếu xuất kho, phiếu kiểm kê, gửi Zalo thật, danh sách hóa đơn bán và các báo cáo chi tiết (xem mục **A**).
4. **Lõi thuê/trả và bán tính đúng quy tắc, nhưng thu mua và định giá nhập kho sai nặng** (mục **B**): PIN quản lý giả vượt được duyệt Admin, sách gán nhầm ấn bản, giá bán/giá thuê do hệ thống tự đặt. Các danh sách danh mục bị cắt ở 20 bản ghi (mục **U**).

Các mục đã kiểm tra và **không có lỗi**:

- Mọi permission code mà frontend dùng (`can('X.Y')`, `readPermissions`, `updatePermissions`) đều tồn tại ở backend.
- Đường dẫn API trong `api-contract.ts` khớp 164/164 route backend (chưa so chi tiết DTO).
- Công thức thuê/trả đúng PDR-010: block 24h, tối thiểu 1 ngày, thời gian miễn phạt, phạt trễ ≤ giá bán, giảm giá hạng chỉ áp phí thuê, làm tròn VNĐ (`Helpers/RentalPricingHelper.cs`).
- Gia hạn: ≤ 7 ngày/lần, tối đa 2 lần, chặn khi đã quá hạn (`Helpers/RentalReturnWorkflowHelper.cs`).
- Thuê: kiểm tra kênh Thuê, `RentalRate > 0`, giá bán > 0, quá hạn, nợ, hạn mức số bản/số ngày theo hạng, CCCD + địa chỉ khi cọc > 1 triệu.
- Bán: chỉ bán bản `AVAILABLE`, chặn `RENTAL_ONLY`, cộng tổng chi tiêu và tính lại hạng sau khi thanh toán.
- Chi tiền mặt (thu mua, lương, điều chỉnh két) bị chặn khi vượt số dư lý thuyết (BR-CASH-004).
- DB có unique index lọc trạng thái, chặn một bản sách nằm trong hai phiếu thuê hoặc hai hóa đơn đang hiệu lực.
- EF model khớp snapshot, không có pending model change.
- Backend build thành công (0 error).

---

## 🔴 Đỏ — nghiêm trọng

### R1. Frontend không build được: 352 lỗi TypeScript — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** đợt refactor này thuộc nhánh `feat/refactoring-ux` (phần untracked còn sót lại của `stash@{0}`), và được xác định là sai hướng. Đã xoá 74 file trong `app/frontend/src` cùng 9 file test chưa track trong `app/frontend/tests`. Sau khi xoá: `bun run build` ✓, `bun run lint` ✓, `bun run test` 413/413 pass.

- Toàn bộ lỗi nằm trong **74 file chưa track** (đợt refactor bỏ dở). File đã commit không có lỗi.
- Nguyên nhân chính:
  - `DataTable`, `Dialog`, `DescriptionList`, `PageTabs`, `Pagination`, `TableToolbar`, `SearchInput`, `Drawer`, `EmptyState` có thư mục nhưng **chưa được export** từ `@/components/common`.
  - Screen ID chưa khai báo trong `screen-access.policy.ts`: `me`, `meAttendance`, `meSchedule`, `meRequests`, `mePayslip`, `hrSchedule`, `hrAttendanceBoard`, `approvalsHrRequests`, `reportsPaymentReconciliation`, `warehouse`, `supplierDetail`, `catalogCopies`.
  - `src/features/pos/pos-buyback.service.ts` không tồn tại (được `pos-buyback.hook.ts` import).
  - Thiếu export: `warehousePaths`, `supplierPaths`, `mePaths`, `formatCash`, `shiftStateLabels`, `useActiveRentalLookup`, `usePayslipDisputeQueueQuery`, …
- File lỗi nhiều nhất: `approvals/components/ApprovalQueues.tsx` (43), `pos/components/CashSessionHistory.tsx` (25), `approvals/components/HrApprovalQueues.tsx` (25), `catalog/pages/StockReceiptListPage.tsx` (20).
- **Hậu quả:** `bun run build` fail, không deploy được.
- **Hướng xử lý:** quyết định giữ (hoàn thiện, nối vào route) hay bỏ đợt refactor này.

### R2. Admin bị 403 với mọi endpoint mới sau khi ma trận quyền đã được lưu — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** `RolePermissionService.GetItemsAsync` kế thừa `Defaults` cho các quyền mới chưa có trong `rbac.permissions_v1` thay vì đặt `false`; giữ nguyên các quyền đã lưu/thu hồi tường minh. Cập nhật `DynamicPermissionTests`, `CashSessionsControllerAuthTests`, `ADR-007`. `dotnet test backend.sln --no-restore`: 665 passed, 0 failed, 15 skipped.

- `app/backend/src/Services/RolePermissionService.cs:35-37`: quyền nào không có trong ma trận đã lưu sẽ bị đặt
  `CashierAllowed = false, WarehouseAllowed = false, AdminAllowed = item.AdminOnly`.
- Khi Admin đã lưu ma trận một lần, mọi action mới thêm vào backend sau đó sẽ trả 403 cho **cả 3 role, kể cả Admin** (trừ quyền "chỉ Admin").

### R3. Admin có thể tự khoá quyền của chính mình — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Backend `RolePermissionService.IsAllowedAsync` luôn trả `true` cho `ADMIN`, `Validate` chặn tắt `AdminAllowed` trên mọi quyền, và `GetItemsAsync` chuẩn hóa `AdminAllowed = true` khi đọc dữ liệu cũ; Frontend `ScrSys03RbacMatrix` khóa toàn bộ cột checkbox Admin (`disabled` và luôn `checked`). Đã thêm test `DynamicPermissionTests` và `settings-forms.test.mjs`.

- `app/frontend/src/features/settings/components/ScrSys03RbacMatrix.tsx:50`: checkbox cột Admin chỉ bị disable khi `adminOnly`.
- `RolePermissionService.cs:51-64` (`Validate`) chấp nhận `AdminAllowed = false`.
- `RolePermissionService.cs:41-47` (`IsAllowedAsync`) không có ngoại lệ cho Admin.
- Trái quy tắc "Admin luôn có quyền thao tác trên mọi thứ".

### R4. Hai hệ phân quyền không đồng bộ — nguyên nhân gốc của "hiện nhưng bấm bị 403"

- Backend: các controller dùng `[Permission(...)]` đọc ma trận quyền động trong DB.
- Frontend: `app/frontend/src/routes/screen-access.policy.ts` chỉ khoảng 8 màn hình dùng `permissionMode: 'api'`, còn lại là `static` (viết cứng).
- Khi Admin đổi ma trận, giao diện vẫn hiện trang và nút theo bảng cứng, nhưng backend trả 403 (hoặc ngược lại, ẩn thao tác được phép).

### R5. POS "Chọn nhanh bộ sách" dùng dữ liệu giả

- `app/frontend/src/features/pos/pos-transaction.fixture.ts:162`: `quickSeriesFixture` (bộ Conan, giá 20.000đ/tập viết cứng).
- `QuickSeriesPickerModal.tsx` → `PosWorkspacePage.tsx:130`:
  - Tab **Bán**: hiện "Giá dự kiến" giả (`PosSalePanel.tsx:645-648`).
  - Tab **Thu mua**: tạo dòng thu mua thật từ dữ liệu giả (`PosBuybackPanel.tsx:139-156`).

---

## 🟠 Cam — ảnh hưởng thao tác

### O1. Số tiền két và hạn mức thu mua viết cứng

- `app/frontend/src/features/pos/components/buyback/pos-buyback.utils.ts:79-81`:
  - `CASH_DRAWER_BEFORE = 6065000` hiện trên sidebar Thu mua dưới dạng "tiền két trước".
  - `SINGLE_ITEM_APPROVAL_LIMIT = 200000`, `SLIP_TOTAL_APPROVAL_LIMIT = 1000000` viết cứng ở frontend, không lấy từ backend/cấu hình.

### O2. UI ẩn thao tác mà backend cho phép — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** `customerDetail` trong `screen-access.policy.ts` mở mức `U` theo API `Customers.UpdateCustomer` và `CustomerDetailPage.tsx` kiểm tra quyền động `can('Customers.UpdateCustomer')`, khớp với `CustomersController.UpdateCustomer`.

- `screen-access.policy.ts:44` (`customerDetailCeiling`): Thu ngân bị giới hạn ở mức **R** trên hồ sơ khách hàng.
- Backend `CustomersController` cho CASHIER gọi `UpdateCustomer` → Thu ngân không sửa được khách hàng dù có quyền.

### O3. Policy POS mâu thuẫn với Quản lý kho — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Đồng bộ `SCREEN_POLICIES.pos` đặt `access('U', 'U', 'U')` nhất quán với `posBuyback`, `CustomerBuybacksController` và `docs/product/ROLES.md` (Quản lý kho vào `/pos` chỉ thấy tab Thu mua); cập nhật `screen-access-policy.test.mjs`.

- `screen-access.policy.ts`: `pos` đặt Kho = **N**, nhưng `posBuyback` đặt Kho = **U**.
- `getEffectiveAccess` lấy quyền từ màn hình con, nên Quản lý kho vẫn vào được `/pos`.

### O4. Ma trận RBAC hiển thị các dòng không có tác dụng — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** `RolePermissionService.BuildCatalog()` chỉ đưa vào ma trận các action được bảo vệ bằng `[Permission]` hoặc các action bất biến chỉ dành cho Admin (`AdminOnly = true`), chặn hoàn toàn việc xuất hiện dòng `[Authorize(Roles = ...)]` chỉnh sửa được nhưng vô tác dụng. Bổ sung unit test bảo vệ hồi quy `Every_editable_permission_in_rbac_catalog_is_enforced_by_permission_attribute` trong `DynamicPermissionTests.cs`.

- `RolePermissionService.cs:89-92`: catalog gồm cả controller dùng `[Authorize(Roles = ...)]` (ví dụ `AuditLog`).
- Chỉ `[Permission]` đọc ma trận, nên đổi tick ở các dòng này không thay đổi gì, dễ gây hiểu nhầm.

### O5. Nhập kho / Xuất kho làm theo kiểu "form trước", danh sách giấu trong modal

- `app/frontend/src/features/catalog/pages/StockReceiptsPage.tsx:543` ("Lập & Quản lý Phiếu nhập kho từ NCC"): trang mở ra là form lập phiếu, danh sách phiếu nằm trong `RecentStockReceiptsModal`.
- `StockOutPage.tsx` tương tự với `RecentStockOutsModal`.
- Form chia "Bước 1 - Danh mục nhập từ nhà cung cấp" / "Bước 2 - Thiết lập giá bán & Sinh Barcode".
- **Đề xuất:** data table phân trang → trang chi tiết/editor.

### O6. Trang Bộ sách: KPI kiểu dashboard + lưới card, không phân trang

- `app/frontend/src/features/catalog/pages/SeriesListPage.tsx:66-85`:
  - 4 thẻ `Metric` kèm mô tả kiểu marketing ("Manga, Comic, Tiểu thuyết", "Ưu tiên thu mua từ khách", "Đủ bộ sẵn sàng bán combo").
  - Thêm `SeriesVolumeMatrixPanel`, rồi lưới card 3 cột.
  - Không phân trang, dù backend `GET /api/book-series` đã trả `PagedResult`.

### O7. Lỗi encoding hiện ra giao diện — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Sửa chuỗi bị hỏng encoding tại `CustomerDetailPage.tsx` thành `"Bạn chưa được cấp quyền xem lịch sử giao dịch."`.

- `app/frontend/src/features/customers/pages/CustomerDetailPage.tsx:522`:
  `B?n ch?a ???c c?p quy?n xem l?ch s? giao d?ch.`

### O8. Lỗ hổng gói NuGet — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Nâng trực tiếp `Microsoft.Bcl.Cryptography` lên bản vá `10.0.16` trong `app/backend/backend.csproj` (vá GHSA-jhxf-6qff-p2jg / NU1903); `dotnet restore` và `dotnet build` sạch hoàn toàn cảnh báo bảo mật NuGet.

- `app/backend/backend.csproj`: `Microsoft.Bcl.Cryptography 10.0.2` có lỗ hổng mức high (NU1903, GHSA-jhxf-6qff-p2jg).

---

## 🟡 Vàng — text thừa, badge, dọn dẹp

### Y1. Text hướng dẫn và badge thừa

Trên các trang đang chạy có khoảng **210 đoạn text phụ màu xám** (`text-xs/sm text-slate-400..600`) và **97 badge/pill**. Ví dụ:

| Text                                                                                                       | Vị trí                                                                                                 |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| "Ưu tiên quét **CopyBarcode** của từng bản sách vật lý."                                    | `pos/pages/PosWorkspacePage.tsx:107`                                                                   |
| "Ưu tiên thu mua từ khách", "Đủ bộ sẵn sàng bán combo", "Đủ điều kiện cho thuê trọn bộ"  | `catalog/pages/SeriesListPage.tsx:67-70`                                                               |
| "Chọn một dòng nhật ký ở bảng trên để xem đối chiếu Trước / Sau và thông tin thiết bị." | `audit/components/AuditDetailPanel.tsx:36`                                                             |
| "Nhấn vào một phiếu bất kỳ để xem chi tiết, bằng chứng hiện trạng và lịch sử xử lý."     | `catalog/components/stock-out/RecentStockOutsModal.tsx:29`                                             |
| "Lưu ý nghiệp vụ: …"                                                                                  | `approvals/components/DisposalReversalDetailDrawer.tsx:168`                                            |
| "Hãy đổi bộ lọc hoặc tạo bản ghi ca để bắt đầu phân công theo ngày."                       | `hr/components/ShiftRecordsTable.tsx:27`                                                               |
| "Chọn một phiếu đang cho thuê ở bên trái để bắt đầu kiểm định trả sách."                 | `pos/components/PosReturnPanel.tsx:608`                                                                |
| "Hãy quét hoặc nhập CopyBarcode ở trên để thêm vào phiếu xuất."                                | `catalog/components/stock-out/StockOutBookLinesCard.tsx:105`                                           |
| "Bước 1 - …", "Bước 2 - …"                                                                           | `catalog/components/stock-receipts/StockReceiptCatalogCard.tsx:45`, `StockReceiptPricingCard.tsx:48` |

File có nhiều badge/pill nhất: `customers/components/CustomerHistoryRows.tsx`, `PosSalePanel.tsx`, `PosReturnPanel.tsx`, `PosBuybackPanel.tsx`, `ShiftRecordsTable.tsx`.

### Y2. Tên người dùng dự phòng viết cứng

- `pos/pages/PosWorkspacePage.tsx:50`: `{ name: 'Nguyễn Minh Anh', role: 'Thu ngân' }`
- `customers/pages/CustomerDetailPage.tsx:62`: `{ name: 'Nhân viên', role: 'Quản trị viên' }`

### Y3. Code mock còn sót (hiện không render ở đâu)

- `hr/attendance.data.ts`: danh sách chấm công demo (chỉ `AdminAttendanceSection.tsx` dùng, mà component này không được render).
- `hr/components/ShiftRecordDrawer.tsx:14`, `hr/components/ShiftDateToolbar.tsx:17`: danh sách nhân viên viết cứng (`NV-0002 · Trần Hoàng Phong`, …).
- `pos/pos-transaction.fixture.ts`: `copyFixtures`, `saleFixture`, `rentalFixture`, `returnFixture`, `damageReviewFixture`, … không còn nơi dùng.
- Comment slop: `customers/pages/CustomerDetailPage.tsx:54` ("Nếu TS báo không có `roleCode`, đổi theo field thật…").

### Y4. Nhãn sai nghĩa

- `pos/pages/PosWorkspacePage.tsx:74`: nút "Ca làm việc & Két lương" thực ra dẫn tới màn hình ca két tiền mặt (`/pos/shift`), không liên quan lương.

### Y5. Screen code trong tên file và component trùng

- `features/settings/components/ScrSys01RentalPolicy.tsx` … `ScrSys04Integrations.tsx` mang screen code trong tên.
- ~~4 bản trùng chưa track (`RbacMatrixSettings.tsx`, …)~~ đã bị xoá cùng R1.

### Y6. Endpoint chặn Admin — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Đổi `[Authorize(Roles ="CASHIER")]` thành `[Authorize]` tại `HealthController.TestAuthorization` để yêu cầu đăng nhập nhưng không chặn `ADMIN`; bổ sung unit test `HealthControllerAuthTests`.

- `app/backend/src/Controllers/HealthController.cs:55`: `[Authorize(Roles ="CASHIER")]` — Admin bị chặn.

### Y7. Hiệu năng kiểm tra quyền

- `RolePermissionService.cs:21-38`: mỗi request đi qua `[Permission]` đều đọc và deserialize lại cả ma trận quyền từ DB. Nên cache và invalidate khi lưu ma trận.

### Y8. Migration

- Model đã khớp snapshot, không có pending change.
- Có 20 migration, nhiều cái mang tên Fix/Reconcile/Replace (`FixCustomerMembershipTierForeignKey`, `ReconcileDatabaseModels`, `ReplaceAttachmentsWithCloudinaryImages`, `ReplaceVietQrWithPayOs`, …). Nếu DB còn ở giai đoạn dev, nên gộp lại thành một baseline.

### Y9. Hiệu ứng tuyết rơi chạy trên toàn ứng dụng

- `app/frontend/src/main.tsx:12`: `<Snowfall />` được render ở gốc, nên hiện trên mọi màn hình nghiệp vụ (POS, kho, lương…). Đây là trang trí không truyền đạt trạng thái, trái `app/frontend/AGENTS.md`.

---

## M. UI hiển thị dữ liệu giả / không lấy từ backend

Quét lại toàn bộ code đang chạy (sau khi xoá R1): tìm từ khoá `mock/fixture/demo`, tên người, mã chứng từ, số tiền, ngày tháng viết cứng, công thức `%`/`Math.random` tạo số liệu, và các nút chỉ hiện toast mà không gọi API. Các trang danh sách/chi tiết chính (khách hàng, nhân viên, phiếu nhập, nhà cung cấp, phê duyệt, báo cáo, lương, chấm công, ca két, POS bán/thuê/gia hạn/trả) đều lấy dữ liệu qua TanStack Query từ backend.

**Bảng tổng hợp mọi chỗ còn dữ liệu giả**

| Mức | Mục | Chỗ dữ liệu giả                             | Người dùng thấy gì                                                                                         |
| ---- | ---- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 🔴   | M1   | Ma trận tập của Bộ sách                    | Số bản khả dụng, trạng thái "đủ/thiếu" của từng tập là **số bịa**                          |
| 🔴   | M2   | Giá bìa mặc định khi mở lại phiếu nhập | Giá bán bản sách có thể thành 50.000đ không có thật                                                  |
| 🔴   | R5   | POS "Chọn nhanh bộ sách"                     | Bộ Conan, giá 20.000đ/tập giả; tạo dòng thu mua thật từ dữ liệu giả                                 |
| 🟠   | O1   | Sidebar Thu mua                                 | "Tiền két trước" 6.065.000đ giả; hạn mức duyệt viết cứng                                             |
| 🟠   | M3   | Gợi ý giá thu mua                            | Ấn bản thiếu giá bìa được coi như 80.000đ                                                             |
| 🟠   | M4   | Nút trong ma trận Bộ sách                   | "Đóng gói Combo", "Sao chép danh sách tập khuyết" chỉ hiện toast, không làm gì                      |
| 🟠   | M5   | KPI "Tỷ lệ đủ bộ trung bình"              | Bộ chưa đặt số tập bị coi như có 10 tập                                                               |
| 🟡   | M6   | Cấu hình thuê / hạng thành viên           | "Cập nhật gần nhất 01/10/2026 · Nguyễn Minh Anh · Admin" khi chưa có lịch sử                         |
| 🟡   | M7   | Modal nhập trọn bộ                           | Điền sẵn tập 1–5, 5 bản/tập, giá vốn 25.000đ                                                          |
| 🟡   | M8   | POS thuê/gia hạn/trả                         | Khi chính sách chưa tải xong, hiện giá trị cứng (miễn phạt 2h, phạt 150%, 14 ngày, 7 ngày, 2 lần) |
| 🟡   | Y2   | Header POS, hồ sơ khách                      | Tên người dùng dự phòng "Nguyễn Minh Anh · Thu ngân"                                                   |
| 🟡   | Y3   | Code mock không render                         | `attendance.data.ts`, `ShiftRecordDrawer`, `ShiftDateToolbar`, phần lớn `pos-transaction.fixture.ts`  |

### 🔴 M1. Ma trận tập của Bộ sách tự bịa số bản sách

- `app/frontend/src/features/catalog/components/SeriesVolumeMatrixPanel.tsx:89`: tập có đầu sách → `copyCount = Math.max(1, editionCount * 2 - (vol % 3 === 0 ? 1 : 0))`.
- `SeriesVolumeMatrixPanel.tsx:101`: tập không tìm được đầu sách nhưng bộ có `titleCount` → `copyCount = vol % 5 === 0 ? 1 : 2 + (vol % 3)`.
- Trạng thái `READY` / `LOW` của từng ô, tỷ lệ hoàn thiện, danh sách "tập khuyết cần thu mua" đều tính từ số bịa này. Số tập của đầu sách còn được đoán bằng regex trên tên (`:66-77`).
- Panel được render trên trang Bộ sách (`SeriesListPage.tsx:73`).
- **Cần:** API backend trả số bản khả dụng theo từng tập/ấn bản của bộ (Bán/Thuê), hoặc bỏ panel này.

### 🔴 M2. Mở lại phiếu nhập nháp: giá bìa thiếu bị thay bằng 50.000đ — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Xóa `DEFAULT_COVER_PRICE` (60.000đ), `DEFAULT_COST_RATIO` (0,65), fallback `Math.max(line.unitCost, 50000)` và `suggestRentalRate` trong `stock-receipts.utils.ts`; bỏ giá vốn mặc định `25000` ở `BatchSeriesImportModal.tsx`; bổ sung thanh áp dụng gợi ý giá thủ công (P3) trên `StockReceiptPricingCard.tsx`.

- `app/frontend/src/features/catalog/components/stock-receipts/stock-receipts.utils.ts:287-289`: nếu dòng chưa có `coverPrice` thì gán `Math.max(unitCost, 50000)`; nếu chưa có giá bán thì giá bán = giá bìa này.
- Nếu lưu lại phiếu, bản sách vật lý có thể mang giá bán 50.000đ không có thật, ảnh hưởng trực tiếp tới giá bán tại POS và tiền cọc thuê (cọc = 100% giá bán thực tế, PDR-003).
- **Cần:** để trống và bắt nhân viên nhập giá; backend từ chối hoàn tất phiếu khi chưa định giá.

### 🟠 M3. Gợi ý giá thu mua dùng giá bìa giả 80.000đ

- `app/frontend/src/features/pos/components/PosBuybackPanel.tsx:258`: `const cover = ed.coverPrice > 0 ? ed.coverPrice : 80000`, rồi nhân với tỷ lệ theo Grade (`GRADE_META`) để ra giá đề xuất.
- **Cần:** không gợi ý khi thiếu giá bìa; chuyển công thức gợi ý về backend (xem A8).

### 🟠 M4. Nút trong ma trận Bộ sách không gọi API

- `SeriesVolumeMatrixPanel.tsx:199-205`: nút "Đóng gói Combo Bán Full Set" chỉ hiện toast "Đã mở đóng gói Combo…". Không có nghiệp vụ combo trong `FEATURE.md` và không có API.
- `SeriesVolumeMatrixPanel.tsx:327-329`: nút báo "Đã sao chép danh sách … tập khuyết" nhưng không ghi gì vào clipboard.
- `SeriesVolumeMatrixPanel.tsx:280`: bấm ô tập khuyết chỉ hiện toast.

### 🟠 M5. KPI tỷ lệ đủ bộ tự đặt mục tiêu 10 tập

- `app/frontend/src/features/catalog/pages/SeriesListPage.tsx:52`: `expectedVolumeCount ?? Math.max(titleCount, 10)` — bộ chưa khai báo số tập dự kiến bị coi như có ít nhất 10 tập, làm sai KPI "Tỷ lệ đủ bộ trung bình".

### 🟡 M6. Thông tin "Cập nhật gần nhất" giả trong Cấu hình

- `app/frontend/src/features/settings/components/ScrSys01RentalPolicy.tsx:334-335`: fallback `'01/10/2026'` và `'Nguyễn Minh Anh · Admin'`.
- `ScrSys02MembershipTiers.tsx:320`: fallback `'18/10/2026'`.
- Backend đã có `LastUpdatedAt`, `LastUpdatedByName` (`app/backend/src/Dto/Settings/SystemSettingsDto.cs`); khi null nên hiện "Chưa cập nhật".

### 🟡 M7. Modal nhập trọn bộ điền sẵn số liệu

- `app/frontend/src/features/catalog/components/stock-receipts/BatchSeriesImportModal.tsx:27-30`: mặc định tập 1–5, 5 bản/tập, giá vốn `25000`. Dễ bấm nhập nhầm số liệu mẫu.

### 🟡 M8. Giá trị chính sách thuê viết cứng khi chưa tải xong

- `PosReturnPanel.tsx:563` (`?? 2` giờ miễn phạt, `?? 150`% phạt trễ), `PosRentalPanel.tsx:63` (`?? 14` ngày), `PosRenewalPanel.tsx:38-39` (`?? 7` ngày, `?? 2` lần).
- Số tiền vẫn do backend tính; nhưng nhãn hiển thị có thể khác cấu hình thật. Nên hiện trạng thái đang tải thay vì số mặc định.

---

## A. Nghiệp vụ / API còn thiếu so với `docs/FEATURE.md`

Bảng tổng hợp độ phủ (chỉ liệt kê nhóm có thiếu sót; các nhóm khác như danh mục sách, bản sách, nhà cung cấp, phiếu nhập, cho thuê–gia hạn–trả, khách hàng, ca két, nhân sự–lương, PayOS đã có API và màn hình):

| Feature ID                   | Tình trạng                                                             | Mục |
| ---------------------------- | ------------------------------------------------------------------------ | ---- |
| SALE-008, BUY-008, PAY-007   | Duyệt đảo giao dịch chỉ ghi audit log, không đảo thật           | A1   |
| INV-003                      | Phiếu xuất kho không có bảng riêng, lưu trong audit log           | A2   |
| INV-004                      | Không có phiên kiểm kê theo phạm vi                                | A3   |
| INTEGRATION-002, NOTIFY-001  | Gửi Zalo là giả, không có thông báo cho khách                    | A4   |
| SALE-001..007 (tra cứu)     | Không có API/màn hình danh sách hóa đơn bán                     | A5   |
| REPORT-001..004              | Thiếu gần hết báo cáo chi tiết                                     | A6   |
| NOTIFY-002..004              | Không có thông báo nội bộ, nhật ký gửi, gửi lại               | A7   |
| CONFIG-001, BUY-004, BUY-005 | Thiếu cấu hình thu mua                                                | A8   |
| AUTH-002/003                 | Còn luồng tự đăng ký, mâu thuẫn PDR-009                          | A9   |
| AUTH-005                     | Admin không mở khóa được tài khoản bị khóa do đăng nhập sai | A10  |
| CSR-001, OPS-002             | Open policy, chưa làm                                                  | A11  |

### 🔴 A1. Đảo giao dịch (hủy hóa đơn đã thanh toán, đảo thu mua, xuất hủy) chưa được hiện thực — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Bổ sung luồng yêu cầu & thực thi đảo giao dịch thật qua hàng chờ `ApprovalRequests` (P1) trong `DisposalReversalApprovalService`:
>
> - Hóa đơn bán (`POST /api/sales/{id}/reversal-requests` → `SaleService.ExecuteReversalAsync`): kiểm tra cửa sổ 24h (`BR-SALE-005`), đánh dấu dòng `REVERSED`, trả `BookCopy` về `AVAILABLE`, tạo giao dịch hoàn tiền `Direction = OUT` (kiểm tra ca két & số dư lý thuyết khi hoàn tiền mặt), trừ `EligibleSpend` và tính lại hạng khách hàng (`MembershipService.RecalculateCustomerTierAsync`).
> - Phiếu thu mua (`POST /api/customer-buybacks/{id}/reversal-requests` → `CustomerBuybackService.ExecuteReversalAsync`): kiểm tra chưa có bản sách `SOLD`/`RENTED`, chuyển bản sách sang `DISCONTINUED`, tạo giao dịch thu hồi `Direction = IN`, đặt phiếu về `CANCELLED`.
> - Thanh toán độc lập (`POST /api/payments/{id}/reversal-requests` → `PaymentService.ExecuteReversalAsync`): tạo bản ghi `PaymentModel` ngược chiều bất biến (`PAY-007`), kiểm tra ca két/số dư khi đảo chi tiền mặt. Đã thêm `SaleListAndReversalTests`.

- `app/backend/src/Services/ApprovalServices/DisposalReversalApprovalService.cs:203-247`: khi Admin duyệt (`APPROVED`), service **chỉ ghi thêm một dòng audit log**. Không hủy hóa đơn, không tạo giao dịch hoàn tiền, không trả bản sách về trạng thái Khả dụng, không trừ tổng chi tiêu hợp lệ của khách.
- `SaleService.cs`, `PaymentService.cs`, `CustomerBuybackService.cs`: không có hàm reverse/refund nào.
- UI lại ghi "hệ thống tự động hoàn tiền và chuyển các cuốn sách liên quan…" (`approvals/components/DisposalReversalDetailDrawer.tsx:168-172`), tức là **hứa với người dùng điều backend không làm**.
- **Cần thêm:** API đảo hóa đơn bán (SALE-008, trong 24h, cần Admin duyệt), đảo phiếu thu mua (BUY-008), giao dịch đảo/điều chỉnh thanh toán (PAY-007), cập nhật trạng thái bản sách và tổng chi tiêu.

### 🔴 A2. Phiếu xuất kho và yêu cầu xuất hủy/đảo không có bảng dữ liệu — ✅ Đã xử lý 2026-12-22

> **Đã xử lý (+ P1):** Tạo bảng `stock_outs` (`StockOutModel`), `stock_out_lines` (`StockOutLineModel`), và bảng phê duyệt dùng chung `approval_requests` (`ApprovalRequestModel`). Chuyển `StockOutService`/`StockOutHelper`, `DisposalReversalApprovalService`, và `ApprovalsOverviewService` khỏi việc lưu/đọc trong `AuditLogs`.

- `app/backend/src/Services/StockOutService.cs:39-90`: phiếu xuất kho được lưu **dưới dạng dòng `AuditLogs`**. Mã phiếu được sinh bằng cách đếm số audit log. Không có `StockOut` / `StockOutLine` trong `AppDbContext`.
- `DisposalReversalApprovalService.cs:25, 121, 218`: yêu cầu xuất hủy/đảo cũng đọc/ghi trực tiếp trong `AuditLogs`.
- Hệ quả: không có ràng buộc dữ liệu, khó lọc/phân trang/báo cáo, audit log bị dùng làm bảng nghiệp vụ.
- **Cần thêm (migration):** bảng `StockOut`, `StockOutLine` (lý do: hỏng/mất/thanh lý/ngừng kinh doanh), bảng yêu cầu phê duyệt (hoặc trạng thái duyệt trên chính chứng từ), và API: danh sách, chi tiết, gửi duyệt, Admin duyệt/từ chối, xác nhận xuất, hủy.

### 🔴 A3. Chưa có phiếu kiểm kê theo phạm vi (INV-004) — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Tạo bảng `inventory_counts` (`InventoryCountModel`), `inventory_count_lines` (`InventoryCountLineModel`), `InventoryCountService` và `InventoryCountsController` (`/api/inventory-counts`): lập phiên theo phạm vi (kệ/thể loại/bộ sách/danh sách bản), tự động khóa bản sách sang `INVENTORY_LOCKED` (chặn POS bán/thuê), quét `CopyBarcode`, đóng phiên giải phóng bản khớp và tạo `InventoryAdjustmentRequest` cho bản chênh lệch, hủy phiên giải phóng toàn bộ. Đã thêm `InventoryCountServiceTests` và đăng ký RBAC `InventoryCounts`.

- `app/backend/src/Models/InventoryCheckModel.cs`: chỉ là một dòng kiểm tra cho **một** bản sách, được tạo kèm đề nghị điều chỉnh (`InventoryAdjustmentService.cs:69`). Không có controller kiểm kê.
- `app/frontend/src/features/catalog/pages/InventoryCheckPage.tsx`: chỉ liệt kê bản sách (`useBookCopiesPageQuery`) và tạo đề nghị điều chỉnh.
- Thiếu: tạo phiên kiểm kê theo phạm vi (kệ/thể loại/bộ), **khóa bản sách trong thời gian kiểm kê** (để POS không bán/cho thuê), quét CopyBarcode, đóng phiên, sinh bảng chênh lệch thực tế–hệ thống rồi mới tạo đề nghị điều chỉnh (INV-005).
- **Cần thêm (migration):** `InventoryCount` (phạm vi, trạng thái, người lập), `InventoryCountLine`; API tạo/quét/đóng/so sánh; kiểm tra khóa trong `SaleService`/`RentalService`.

### 🔴 A4. Gửi Zalo là giả; không có thông báo cho khách hàng

- `app/backend/src/Helpers/PayrollHelper.cs` (`QueueZaloPayslip`, khoảng dòng 162-175): thêm một dòng `NotificationOutbox` và đặt `Status = SENT` chỉ cần nhân viên có liên hệ Zalo, **không gọi API Zalo nào**. `app/backend/src/Infrastructure/` không có Zalo client.
- `NotificationOutbox` không có worker/dispatcher nào đọc để gửi.
- Không có thông báo nào cho khách (sắp đến hạn trả, quá hạn, hoàn tất quyết toán), dù cấu hình đã có `TemplateOverdue` (`app/backend/src/Dto/Settings/SystemSettingsDto.cs`).
- **Cần thêm:** Zalo client thật (INTEGRATION-002), background worker xử lý outbox (retry, ghi lỗi), sự kiện thông báo cho phiếu thuê.

### 🟠 A5. Không có danh sách hóa đơn bán — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Bổ sung `GET /api/sales` (`SaleService.GetSalesAsync`, lọc theo từ khóa `InvoiceNo`/khách/SĐT/`CopyBarcode`, trạng thái, khách hàng, thu ngân, khoảng thời gian, phân trang server) và `GET /api/payments` (`PaymentService.GetPaymentsAsync`, lọc và phân trang server). Bổ sung drawer **Tra cứu hóa đơn bán** (`PosSalesHistoryDrawer.tsx`) trên `PosWorkspacePage.tsx` cho phép tìm kiếm, phân trang, xem chi tiết hóa đơn và gửi yêu cầu đảo hóa đơn trực tiếp.

- `app/backend/src/Controllers/SalesController.cs`: chỉ có `GET /api/sales/{id}`, **không có `GET /api/sales`** (danh sách, lọc theo ngày/nhân viên/khách/trạng thái).
- Hệ quả: không có màn hình tra cứu hóa đơn, in lại hóa đơn, tìm hóa đơn để yêu cầu đảo (A1). Hiện chỉ xem được qua lịch sử của từng khách.
- `PaymentsController` cũng không có danh sách giao dịch thanh toán.
- **Cần thêm:** `GET /api/sales` có phân trang + màn hình DataTable "Hóa đơn bán"; tương tự cho thanh toán nếu cần.

### 🟠 A6. Báo cáo chi tiết (REPORT-001..004) — đã bổ sung 2026-12-22

> **Đã bổ sung:** bốn API `/api/reports/sales`, `/rentals`, `/inventory`, `/staff-cash` và bốn màn hình tương ứng, 11 view bán/thuê/gia hạn/quá hạn/quyết toán/nhập-thu mua/tồn hiện tại/chênh lệch kiểm kê/công/lương/ca két. Bộ lọc ngày Việt Nam, đầu sách, thể loại, nhân viên và trạng thái chạy phía server; tổng trên toàn kết quả lọc, phân trang ổn định và mở chứng từ nguồn theo quyền. Phân biệt cọc/phí dự kiến với doanh thu đã quyết toán, tồn/quá hạn hiện tại với dữ liệu theo kỳ; lương theo tháng và số dư toàn ca được ghi rõ. API/màn hình giữ phạm vi Admin như báo cáo hiện có. Không thay dữ liệu nguồn hoặc migration. [Spec](../specs/REPORT-001-004-operational-reports.md).
>
> **Kiểm chứng:** backend 708 đạt, 15 bỏ qua; riêng A6 10 đạt gồm PostgreSQL 17 tạm cho cả 11 view/bộ lọc/tổng/phân trang. Backend build 0 warning/error; frontend 426/426 đạt, lint đạt, build đạt (cảnh báo chunk >500 kB). Chrome với API mô phỏng ở 390/768/1440px: bốn trang không tràn ngang, lọc/phân trang server, xem nguồn, Tab/Escape/focus, rỗng/lỗi/thử lại và chặn Cashier đạt. Chưa UAT với dữ liệu/các tài khoản thật; 15 test bỏ qua thuộc tích hợp ngoài A6.

Nội dung dưới đây là hiện trạng khi lập audit, trước bản vá A6:


- `app/backend/src/Controllers/ReportsController.cs` chỉ có: `overview`, `revenue-expense`, `revenue-expense/documents`, `deposit-reconciliation`, `tax-declaration`.
- Còn thiếu:
  - REPORT-001: bán sách theo đầu sách, thể loại, nhân viên, thời gian.
  - REPORT-002: thuê, gia hạn, quá hạn, phạt, hư hỏng, mất sách.
  - REPORT-003: nhập/thu mua, tồn kho, chênh lệch kiểm kê.
  - REPORT-004: nhân sự, lương, ca thu ngân.

### 🟠 A7. Không có thông báo nội bộ, nhật ký gửi và gửi lại (NOTIFY-002..004)

- Email (`Infrastructure/EmailService.cs`) chỉ được dùng cho xác thực và thiết lập tài khoản nhân viên (`AuthService`, `EmployeeService`).
- Không có thông báo cho Admin khi có yêu cầu chờ duyệt, tồn kho thấp, chênh lệch két, sự kiện đối soát.
- Không có API/màn hình xem nhật ký thông báo (kênh, nội dung, trạng thái, lỗi, số lần thử) hay gửi lại thủ công.

### 🟠 A8. Thiếu cấu hình thu mua (CONFIG-001, BUY-004, BUY-005)

- `SettingsController` chỉ có: chính sách thuê (kèm mức phạt hư hỏng), chính sách thành viên, ma trận quyền, tích hợp.
- Không có cấu hình thu mua: hạn mức 1 cuốn/1 phiếu cần Admin duyệt, khung giá gợi ý theo Grade A/B/C/D. Frontend đang viết cứng các giá trị này (xem **O1**, `GRADE_META` trong `pos-buyback.utils.ts`).
- **Cần thêm:** `GET/PUT /api/settings/buyback-policy` và backend tự kiểm tra hạn mức khi tạo/hoàn tất phiếu thu mua.

### 🟠 A9. Vẫn còn luồng tự đăng ký tài khoản — ✅ Đã xử lý 2026-12-22

> **Cập nhật 2026-12-22 (PDR-011):** Chủ dự án yêu cầu giữ luồng đăng ký. Đã khôi phục 3 endpoint tự đăng ký (`POST /api/auth/register`, `/verify`, `/verification-resends`), route `/register`, `/verify-register` và link đăng ký; `AUTH-003` trở lại Required. Quyết định này thay thế riêng phần bỏ tự đăng ký của `PDR-009`.

- Backend: `POST /api/auth/register`, `/verify`, `/verification-resends` (`AuthController.cs:33-57`). Frontend: route `/register`, `/verify-register` (`routes/AppRoutes.tsx:113-114`).
- `FEATURE.md` AUTH-002 (PDR-009) ghi rõ "Không dùng whitelist email hoặc tự đăng ký", trong khi AUTH-003 vẫn để *Open policy*. Cần chốt, và nếu theo PDR-009 thì gỡ luồng này.

### 🟠 A10. Admin không mở khóa được tài khoản bị khóa do đăng nhập sai (AUTH-005, ADR-004) — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Bổ sung `LockoutEndUtc`, `FailedLoginAttempts` vào `EmployeeDto`; thêm `POST /api/employees/{employeeId:guid}/unlock` (`EmployeesController.Unlock` → `EmployeeService.UnlockAsync`) xóa `LockoutEndUtc`, đặt `FailedLoginAttempts = 0`, mở lại `LOCKED → ACTIVE` (từ chối `REVOKED`) và ghi audit `UNLOCK_EMPLOYEE`. Bổ sung nút **Mở khóa tài khoản** và chỉ báo khóa tạm do đăng nhập sai trên `EmployeeDetailPage.tsx` (`unlockHrEmployee` + `useUnlockEmployeeMutation`). Đã thêm `UnlockAsync_ClearsLoginLockoutAndManualLock_AndWritesAuditLog` trong `EmployeeServiceTests.cs`.

- `EmployeeModel.LockoutEndUtc` được đặt khi đăng nhập sai nhiều lần (`AuthService.cs:63-81`), nhưng `EmployeeService` không bao giờ xóa giá trị này và không có endpoint mở khóa. Admin chỉ đổi được `Status`, nhân viên vẫn phải chờ hết thời gian khóa.

### 🟡 A11. Open policy chưa làm

- CSR-001 (ghi nhận yêu cầu/báo cáo của khách) và OPS-002 (sao lưu, khôi phục, retention) chưa có API. Cần chốt chính sách trong `docs/OPEN_QUESTIONS.md` trước khi làm.

---

## B. Logic nghiệp vụ backend sai quy tắc

Đối chiếu service backend với `BUSINESS_RULES.md`, `WORKFLOWS.md` và PDR. Phần thuê/gia hạn/trả và bán đúng quy tắc (xem "Các mục đã kiểm tra và không có lỗi"). Sai lệch tập trung ở **thu mua** và **định giá khi nhập kho**.

### 🔴 B1. "PIN quản lý" thu mua chỉ kiểm tra độ dài — ai cũng vượt được duyệt Admin — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Xóa `ManagerPin` khỏi `BuybackDtos`, `CustomerBuybackService`, `pos-buyback.api.ts`, `PosBuybackSummarySidebar.tsx`, `PosBuybackPanel.tsx`. Phiếu thu mua vượt hạn mức của nhân viên không phải Admin luôn vào `PENDING_APPROVAL` và chỉ chi tiền được sau khi Admin duyệt.

- `app/backend/src/Services/CustomerBuybackService.cs:62-63` và `:168-169`:
  `pinApproved = !string.IsNullOrWhiteSpace(request.ManagerPin) && request.ManagerPin.Trim().Length >= 4`.
- Không so PIN với bất kỳ dữ liệu nào. Thu ngân nhập "1234" là phiếu vượt hạn mức được coi như **Admin đã duyệt** và chi tiền ngay.
- Trái BR-BUY-003 / RBAC-003 ("chỉ Admin được phê duyệt ngoại lệ nhạy cảm"). Đây vừa là lỗi nghiệp vụ, vừa là lỗ hổng bảo mật tài chính.
- **Sửa:** bỏ `ManagerPin`; phiếu vượt hạn mức luôn vào hàng chờ duyệt (đã có `BuybackApprovalsController`). Xem đề xuất P1.

### 🔴 B2. Thu mua không khớp được ấn bản → tự gán vào ấn bản đầu tiên trong DB — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** `CustomerBuybackHelper.ValidateAndResolveLinesAsync` bắt buộc `EditionId` hợp lệ và đang hoạt động (chỉ truy vấn đúng các `EditionId` được gửi lên, bỏ suy diễn ISBN/tên và bỏ `editions[0]`). `PosBuybackPanel.tsx` bắt buộc chọn/đăng ký ấn bản trước khi thêm dòng hoặc gửi/chi phiếu và bỏ fallback `editions[0]?.id`. Đã thêm test `CustomerBuybackServiceTests` và `pos-buyback-safety.test.mjs`.

- `app/backend/src/Helpers/CustomerBuybackHelper.cs:157`: `matched ??= editions[0];`.
- Nếu `EditionId` không khớp, ISBN không khớp và tên không khớp, cuốn sách thu mua được gắn vào **một ấn bản bất kỳ** (bản đầu tiên trả về từ DB). Bản sách vật lý và CopyBarcode sinh ra sẽ mang sai đầu sách, sai giá bìa.
- Trái PDR-005, BR-BUY-005 và WF-05 bước 3 ("nhân viên xác nhận/tạo ấn bản… không suy diễn").
- **Sửa:** bắt buộc `EditionId` hợp lệ cho từng dòng; không khớp thì trả 400 để nhân viên chọn/tạo ấn bản (luồng `IsbnEditionRegisterModal` đã có ở frontend).

### 🔴 B3. Backend tự đặt giá bán và giá thuê khi nhập kho — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** `StockReceiptValidator.ResolveLinePricing` bỏ toàn bộ giá mặc định (`CoverPrice`/`UnitCost`/`50000L` và `sellingPrice/15`), bắt buộc `SellingPrice > 0` và `RentalRate > 0` (với kênh không phải `SALE_ONLY`). `StockReceiptWorkflowHelper.ApplyActivationAndPricingToCopies` gọi `BookCopyValidator.EnsureAvailableRequirements(copy)` trước khi chuyển `PENDING_RECEIPT` → `AVAILABLE`.

- `app/backend/src/Helpers/StockReceiptValidator.cs:137-140`: giá bán mặc định = giá bìa → nếu không có thì giá vốn → nếu không có thì **50.000đ**.
- `StockReceiptValidator.cs:147-150`: giá thuê/ngày mặc định = `max(2.000, giá bán / 15)` làm tròn 500đ.
- PDR-010 mục "Alternatives Considered" đã **loại bỏ rõ ràng** phương án đơn giá thuê mặc định ("từ chối ở POS giúp đảm bảo kỷ luật định giá kho"). BR-INV-001: bản sách chỉ Khả dụng khi giá bán **được xác nhận**.
- Kết hợp với M2 (frontend cũng gán 50.000đ), một phiếu nhập không ai nhập giá vẫn hoàn tất được và sinh bản sách Khả dụng với giá tự bịa. Giá này quyết định tiền bán, **tiền cọc thuê (100% giá bán)** và giá thuê.
- **Sửa:** bỏ mọi giá mặc định; `CompleteStockReceipt` từ chối khi dòng chưa có giá bán (và giá thuê nếu cho phép Thuê). Nếu muốn gợi ý nhanh, xem đề xuất P3.

### 🔴 B4. Sách thu mua vào thẳng Khả dụng, bỏ bước định giá — ✅ Đã xử lý 2026-12-22

> **Đã xử lý (+ P2):** `CustomerBuybackService.CompleteBuybackAsync` tạo `BookCopy` ở `PENDING_RECEIPT` với `RentalRate = null` và không tự cộng `+25000L`/`+20000L`/`×1,4`/`65000L`/`80000đ` ở cả backend (`CustomerBuybackHelper`) và frontend (`PosBuybackPanel`). `StockReceiptQueryHelper` và `StockReceiptsPage`/`RecentStockReceiptsModal` hỗ trợ lọc nguồn **Thu mua từ khách (`CUSTOMER_BUYBACK`)** để Quản lý kho định giá, in tem và kích hoạt sang `AVAILABLE` trên cùng một màn hình Nhập kho.

- `app/backend/src/Services/CustomerBuybackService.cs:200`: bản sách tạo từ phiếu thu mua có `Status = AVAILABLE` ngay khi chi tiền.
- `CustomerBuybackHelper.cs:159-163`: nếu không nhập giá bán dự kiến → giá bán = `max(giá bìa, giá mua × 1,4)` hoặc `giá mua + 20.000đ`.
- WF-05 bước 7–8: bản sách thu mua phải ở trạng thái **chờ định giá**, chỉ Khả dụng khi giá bán được xác nhận. Ngoài ra, bản thu mua không có `RentalRate` nhưng vẫn mặc định kênh Bán + Thuê, nên lên POS thuê sẽ bị chặn.
- **Sửa:** tạo bản sách ở `PENDING_RECEIPT` (hoặc trạng thái mới `PENDING_PRICING`), để Quản lý kho định giá rồi kích hoạt — dùng lại bước định giá của phiếu nhập (đề xuất P2).

### 🟠 B5. Backend trả "tiền két trước" bịa

- `app/backend/src/Helpers/CustomerBuybackHelper.cs:25`: `DefaultDrawerBalance = 6_065_000L`.
- `CustomerBuybackHelper.cs:340-342`: `drawerBefore = OpeningBalance + 5_000_000` (cộng cứng 5 triệu), không có ca mở thì dùng 6.065.000đ.
- Số dư lý thuyết thật đã có ở `CashSessionBalanceHelper.CalculateAsync` (đang dùng để chặn chi vượt két). Phần hiển thị nên dùng cùng nguồn đó.
- Hạn mức duyệt `SingleItemApprovalLimit = 200_000`, `SlipTotalApprovalLimit = 1_000_000` cũng viết cứng (`:23-24`) → cùng gốc với A8 / O1.

### 🟠 B6. Đổi ngưỡng hạng thành viên không tính lại hạng khách cũ — ✅ Đã xử lý 2026-12-22

> **Đã xử lý (+ P5):** `SystemSettingsService` bổ sung kiểm tra chặt thứ tự hạng (`REGULAR.MinSpend == 0`, `Thường < Bạc < Vàng`, quyền lợi sách/ngày/chiết khấu không giảm dần), tự động tính lại `TierId` cho toàn bộ khách hàng trong cùng transaction khi lưu và ghi `RecalculatedCustomers`/`UpgradedCount`/`DowngradedCount` vào audit log. Bổ sung API `POST /api/settings/membership-policy/preview` và hiển thị xem trước số khách hàng nâng/hạ hạng ngay trong modal xác nhận của `ScrSys02MembershipTiers.tsx`.

- `app/backend/src/Services/SystemSettingsService.cs:186-207` (`UpdateMembershipPolicyAsync`): chỉ cập nhật bảng `MembershipTiers`, **không tính lại `TierId` của khách hàng**. Khách giữ hạng và mức giảm cũ cho tới giao dịch kế tiếp → giảm giá sai.
- Không kiểm tra tính hợp lệ giữa các hạng: hạng Thường có `MinSpend = 0`, `Thường < Bạc < Vàng`, mức giảm/hạn mức không giảm dần. Admin có thể lưu cấu hình khiến `ResolveTierAsync` trả hạng sai.
- **Sửa:** validate thứ tự ngưỡng; sau khi lưu chạy tính lại hạng cho toàn bộ khách (một câu `UPDATE` theo khoảng `MinSpend`) và ghi audit.

### 🟠 B7. Xuất kho: không từ chối được, không khóa bản sách khi chờ duyệt — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Khi lập phiếu xuất kho, các `BookCopy` được khóa sang `INVENTORY_LOCKED` (lưu `PreviousStatus`). Bổ sung `POST /api/stock-out/{id}/approve`, `POST /api/stock-out/{id}/reject` (bắt buộc lý do, Admin-only), `POST /api/stock-out/{id}/cancel`; từ chối hoặc hủy tự động mở khóa bản sách về `PreviousStatus` và đồng bộ `ApprovalRequest`. Đã cập nhật `StockOutServiceTests`.

- `app/backend/src/Services/StockOutService.cs`: chỉ có `Create` và `Confirm`. Trạng thái `REJECTED` được kiểm tra (`:114-117`) nhưng **không có API nào đặt `REJECTED`**; "duyệt" của Admin thực chất là Admin tự bấm xác nhận.
- Khi tạo phiếu (`:26-95`), bản sách không đổi trạng thái → trong lúc chờ duyệt, bản sách vẫn bán/cho thuê được; tới lúc xác nhận mới báo xung đột.
- Gộp vào A2 khi làm lại bảng phiếu xuất kho.

### 🟠 B8. Thu mua: khớp ISBN bằng `Contains`, tải toàn bộ ấn bản vào bộ nhớ

- `CustomerBuybackHelper.cs:114-118`: tải **tất cả** ấn bản đang hoạt động kèm đầu sách vào RAM cho mỗi phiếu.
- `:141-146`: khớp ISBN bằng `Contains` → ISBN ngắn/không đầy đủ khớp nhầm ấn bản khác. `:149-155`: khớp tên bằng `Contains` hai chiều → càng dễ nhầm.
- Sẽ hết tác dụng khi B2 được sửa (bắt buộc `EditionId`).

### 🟡 B9. Chặn thuê "quá hạn" không tính thời gian miễn phạt — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** `RentalValidator.EnsureCustomerEligibleForRentalAsync` áp dụng `overdueCutoffUtc = NowUtc.AddHours(-GracePeriodHours)` và `RentalService` truyền `GracePeriodHours` từ `SystemSettingsService.GetRentalPolicyAsync` (khớp công thức phạt `PDR-010`). Đã thêm test `OverdueBlock_RespectsConfiguredGracePeriodHours_BeforeBlockingNewRental` trong `RentalServiceTests.cs`.

- `app/backend/src/Helpers/RentalValidator.cs:167-180`: khách bị chặn thuê mới ngay khi `DueAt < now`, trong khi PDR-010 cho 2 giờ miễn phạt. Khách đang trả trong giờ miễn phạt (chưa bị phạt) vẫn bị chặn lập phiếu mới.
- **Sửa:** dùng `DueAt + gracePeriodHours` như công thức phạt.

### 🟡 B10. Phiếu thu mua nhét dữ liệu có cấu trúc vào chuỗi ghi chú — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Thêm cột `DisplayTitle` và `ExpectedSellingPrice` trực tiếp trên `StockReceiptLineModel` (`stock_receipt_lines`), cập nhật `CustomerBuybackService` & `CustomerBuybackHelper` ghi/đọc trực tiếp từ cột riêng (giữ fallback đọc ghi chú cũ cho dữ liệu lịch sử).

- `CustomerBuybackHelper.cs:171` (`BuildEncodedConditionNote`): tên hiển thị và giá bán dự kiến được mã hoá vào ghi chú tình trạng rồi parse lại khi đọc. Nên là cột riêng trên dòng phiếu (`ExpectedSellingPrice`, `DisplayTitle`).

---

## U. UX từng trang và phân trang

### 🔴 U1. Danh sách Bộ sách, Đầu sách, Ấn bản, Bản sách bị cắt ở 20 bản ghi — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Bổ sung `listSeriesPage`, `listTitlesPage`, `listEditionsPage` cùng `useSeriesPageQuery`, `useTitlesPageQuery`, `useEditionsPageQuery` và thanh phân trang `CatalogPagination` cho `SeriesListPage`, `TitleListPage`, `TitleDetailPage`, `EditionDetailPage`. Nâng cấp `SelectBox` hỗ trợ `onSearchChange`/`isLoading` để toàn bộ dropdown Bộ sách & Ấn bản (`TitleListPage`, `TitleEditorDialog`, `InventoryCheckPage`, `StockReceiptsPage`, `BatchSeriesImportModal`) tìm trực tiếp từ server (typeahead).

- Backend mặc định `PageSize = 20` (`Dto/BookSeriesDto/BookSeriesQuery.cs:11`, `Dto/TitleDto/TitleQuery.cs:14`, `Dto/EditionDto/*Query*.cs:14`, `Dto/BookCopyDto/BookCopyQuery.cs:23`).
- Frontend gọi **không truyền `PageSize`** và không có phân trang (`app/frontend/src/features/catalog/catalog.service.ts`):
  - `listSeries` (`:188-193`) → trang Bộ sách và **mọi dropdown chọn bộ** (`TitleListPage.tsx:23`, `TitleDetailPage.tsx:27`, `StockReceiptsPage.tsx:69`, `InventoryCheckPage.tsx:96`).
  - `listTitles` (`:349-362`) → trang Đầu sách.
  - `listEditions` (`:415-422`) → ấn bản của một đầu sách.
  - `listCopies` (`:636-642`) → danh sách bản sách trong `EditionDetailPage.tsx:31`.
- Hệ quả: từ bản ghi thứ 21 trở đi **không hiện và không chọn được**, không có thông báo. Nhà sách có > 20 bộ / > 20 đầu sách là gặp ngay.
- **Sửa:** chuyển các danh sách này sang DataTable phân trang phía server; dropdown dùng ô tìm kiếm có gọi API (typeahead).

### 🟠 U2. Thu mua chỉ tìm được trong 100 ấn bản đầu tiên — ✅ Đã xử lý 2026-12-22

> **Đã xử lý:** Bổ sung tham số `Search` cho `EditionQuery` và `EditionService.GetEditionsAsync` (tìm theo tên đầu sách, tập, tác giả, ISBN chuẩn hóa, NXB, lần xuất bản + phân trang server). `PosBuybackPanel` và `StockReceiptsPage` bỏ tải 100 ấn bản cố định (`listAllEditions` / `useAllEditionsQuery`), chuyển sang tìm ấn bản theo từ khóa trực tiếp từ server qua `useEditionsPageQuery`. Đã thêm test `EditionSearchPaginationTests` và `catalog-pagination-typeahead.test.mjs`.

- `catalog.service.ts:424-431` (`listAllEditions`, `PageSize: 100` = mức trần backend) được `PosBuybackPanel.tsx` dùng để tra ấn bản khi thu mua. Quá 100 ấn bản thì phần còn lại không tra được qua danh sách này.
- **Sửa:** tìm theo ISBN/tên qua API (`listEditionsByIsbn` đã có), bỏ tải toàn bộ.

### 🟠 U3. Trang danh sách mở đầu bằng hàng thẻ KPI

Số thẻ KPI ở đầu trang (đếm `Metric`/`SummaryCards`/`StatsCards`):

| Trang                                           | KPI | Ghi chú                                              |
| ----------------------------------------------- | --- | ----------------------------------------------------- |
| `customers/pages/CustomerListPage.tsx`        | 4   | Bảng có phân trang, nhưng bị đẩy xuống dưới |
| `hr/pages/EmployeeListPage.tsx`               | 4   |                                                       |
| `approvals/pages/ApprovalsPage.tsx`           | 4   | 5 bảng + 6 drawer trong một trang                   |
| `catalog/pages/InventoryCheckPage.tsx`        | 4   |                                                       |
| `catalog/pages/StockAlertsPage.tsx`           | 4   | Không có bảng, hiển thị dạng card               |
| `catalog/pages/SeriesListPage.tsx`            | 4   | Xem O6, M1, M5, U1                                    |
| `hr/pages/PayrollPage.tsx`                    | 4   | 6 modal/drawer                                        |
| `customers/pages/CustomerDetailPage.tsx`      | 4   |                                                       |
| `dashboard/pages/DashboardPage.tsx`           | 5   | Hợp lý cho trang tổng quan                         |
| `reports/pages/DepositReconciliationPage.tsx` | 5   |                                                       |

- Với nhân viên quầy/kho, việc chính là tìm và thao tác trên một dòng. Đề xuất: bỏ KPI khỏi các trang danh sách (giữ ở Dashboard/Báo cáo), đưa thanh tìm kiếm + bộ lọc + bảng lên đầu.
- Các trang dài nhất cần tách: `CategoryTreePage.tsx` (782 dòng), `StockReceiptsPage.tsx` (704 dòng, 6 modal), `SuppliersPage.tsx` (609 dòng), `PosReturnPanel.tsx` (758 dòng), `PosBuybackPanel.tsx` (764 dòng), `PosSalePanel.tsx` (834 dòng).

### 🟡 U4. Thư mục `features/bookseries` là code chết

- `app/frontend/src/features/bookseries/` (page, hook, service, components) không được import ở đâu và không có route; policy `bookSeries` đặt N cho cả 3 role. Trùng chức năng với `catalog/pages/SeriesListPage.tsx`. Nên xoá.

### 🟡 U5. Tên trang và breadcrumb kiểu slop

- "Hồ sơ khách hàng 360°" (`CustomerDetailPage.tsx`), "Lập & Quản lý Phiếu nhập kho từ NCC" (`StockReceiptsPage.tsx:543`), "Quản lý Bộ sách & Tiến độ đủ bộ" (`SeriesListPage.tsx`), breadcrumb "Không gian làm việc" lặp ở mọi trang. Nên dùng tên ngắn: "Khách hàng", "Phiếu nhập", "Bộ sách".

---

## P. Đề xuất tối ưu nghiệp vụ

Các đề xuất dưới đây sửa tận gốc nhiều lỗi cùng lúc. Mục có ghi **cần PDR** là thay đổi quyết định đã duyệt, phải tạo PDR mới trước khi code (theo `AGENTS.md` mục 4.5).

| ID | Đề xuất                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Giải quyết                      | Cần PDR?                                                        |
| -- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------- |
| P1 | **Một hàng chờ phê duyệt duy nhất.** Gộp đảo hóa đơn, đảo thu mua, xuất kho/xuất hủy, điều chỉnh kiểm kê, phạt hư hỏng ngoài khung, thu mua vượt hạn mức vào bảng `ApprovalRequest` (loại, chứng từ nguồn, số tiền, người lập, người duyệt, lý do, trạng thái). Bỏ PIN quản lý; Admin duyệt trong Trung tâm phê duyệt. Khi duyệt, service của từng loại thực thi thay đổi thật trong cùng transaction. | B1, B7, A1, A2, O4 (phần duyệt) | Không (đúng RBAC-003)                                         |
| P2 | **Thu mua = phiếu nhập nguồn "Khách hàng".** Backend đã lưu phiếu thu mua trong `StockReceipts`; nên dùng chung luồng: thu mua tạo bản sách `PENDING_RECEIPT`, Quản lý kho định giá + in tem trong màn hình phiếu nhập rồi kích hoạt. Một màn hình định giá cho cả hai nguồn.                                                                                                                                                    | B4, B10, M3                       | Không (đúng WF-05)                                            |
| P3 | **Bỏ giá mặc định, thêm gợi ý có cấu hình.** Không tự điền giá. Nếu cần nhập nhanh, thêm cấu hình `Giá bán gợi ý = % giá bìa` và `Giá thuê/ngày gợi ý = % giá bán` trong Cấu hình; UI chỉ **gợi ý**, nhân viên phải bấm xác nhận.                                                                                                                                                                              | B3, M2, M7                        | **Có** — PDR-010 đã loại đơn giá thuê mặc định |
| P4 | **Cấu hình thu mua trong Settings** (hạn mức 1 cuốn, hạn mức phiếu, khung % theo Grade A/B/C/D, Grade D từ chối hay thanh lý). Backend tính giá gợi ý và kiểm tra hạn mức; frontend chỉ hiển thị.                                                                                                                                                                                                                                                 | A8, O1, B5, M3                    | Không (CONFIG-001)                                              |
| P5 | **Tính lại hạng hàng loạt** khi đổi chính sách thành viên, có xem trước "bao nhiêu khách đổi hạng" trước khi lưu.                                                                                                                                                                                                                                                                                                                                 | B6                                | Không                                                           |
| P6 | **Danh sách mặc định là DataTable phân trang server**, mở chi tiết trong trang riêng; KPI chỉ ở Dashboard/Báo cáo; dropdown lớn dùng typeahead.                                                                                                                                                                                                                                                                                                          | U1, U2, U3, O5, O6                | Không                                                           |
| P7 | **Chốt số két / quầy.** DB hiện chỉ cho phép **một ca két mở trên toàn cửa hàng** (unique index `CashSessions.Status <> CLOSED`, `Data/AppDbContext.cs:434-436`). Nếu cửa hàng có từ 2 quầy thu tiền cùng lúc thì cần ca két theo quầy; nếu chỉ 1 quầy thì giữ nguyên và ghi rõ vào `BUSINESS_RULES.md`.                                                                                                                | Làm rõ phạm vi                 | Có thể — cần xác nhận                                      |
| P8 | **Bỏ tính năng không có trong `FEATURE.md`**: ma trận tập/"Combo Full Set", KPI "tiến độ đủ bộ". Nếu thật sự cần theo dõi đủ bộ, đặc tả thành feature mới với API tồn theo tập.                                                                                                                                                                                                                                                          | M1, M4, M5                        | Có thể — nếu giữ thì cần spec                             |
| P9 | **Chốt tự đăng ký**: theo PDR-009 thì gỡ `/register`, `/verify-register` và `POST /api/auth/register`; AUTH-003 chuyển sang "Out of scope".                                                                                                                                                                                                                                                                                                              | A9                                | Cập nhật `FEATURE.md`                                        |

---

## Thứ tự sửa đề xuất

- [X] ~~**R1** — Quyết định giữ hay bỏ 74 file refactor dở, đưa `bun run build` về xanh.~~ ✅ Đã bỏ.
- [ ] **R2–R4, Y6** — Sửa cơ chế quyền:
  - [X] **R2** — Quyền mới chưa có trong ma trận đã lưu lấy giá trị mặc định thay vì `false`.
  - [X] **R3** — Backend: Admin luôn được phép trong `IsAllowedAsync` & không cho tắt `AdminAllowed`; UI: khoá cột Admin trong ma trận.
  - [ ] **R4** — Frontend: toàn bộ màn hình và nút lấy quyền từ API (`my-permissions`), bỏ bảng quyền tĩnh lệch backend.
  - [X] **Y6** — Bỏ `[Authorize(Roles = "CASHIER")]` chặn Admin ở `HealthController`.
- [X] **B1, B2** — Vá ngay hai lỗi thu mua nguy hiểm: bỏ `ManagerPin` giả, bắt buộc `EditionId` hợp lệ (không gán `editions[0]`).
- [X] **B3, B4, M2 (+ P2, P3)** — Bỏ mọi giá tự đặt ở backend và frontend; bản sách thu mua vào trạng thái chờ định giá.
- [X] **U1, U2** — Phân trang server cho Bộ sách, Đầu sách, Ấn bản, Bản sách; dropdown dùng typeahead.
- [X] **R5, O1, A8, B5, M1, M3–M5 (+ P4, P8)** — Bỏ dữ liệu giả còn lại: POS chọn nhanh, số két, giá bìa 80k, ma trận tập Bộ sách, nút toast; thêm cấu hình thu mua ở backend.
- [X] **B6, B9 (+ P5)** — Tính lại hạng khi đổi chính sách, validate ngưỡng; chặn quá hạn theo thời gian miễn phạt.
- [X] **A2, A3, B7, B10 + Y8 (+ P1)** — Chốt lại schema rồi chạy lại migration: bảng phiếu xuất kho, phiếu kiểm kê, `ApprovalRequest` dùng chung, cột riêng cho dòng thu mua (đã tạo migration `AddStockOutInventoryCountApprovalAndBuybackColumns`, giữ nguyên migration cũ để bảo toàn tương thích `HrmWaveA/BContractTests`).
- [X] **A1, A5** — Thêm danh sách hóa đơn bán và luồng đảo giao dịch thật (bán, thu mua, thanh toán) qua hàng chờ P1.
- [X] **O5, O6, U3, U5 (+ P6)** — Chuyển các trang danh sách sang `DataTable` có phân trang, bỏ KPI khỏi trang danh sách, đổi tên trang.
- [ ] **A4, A7** — Zalo client thật, worker cho outbox, thông báo nội bộ và nhật ký gửi.
- [x] **A6** — Bổ sung các báo cáo REPORT-001..004; đã kiểm chứng tự động và Chrome mô phỏng, chờ UAT dữ liệu thật.
- [X] **O2, O3, O4, O7, O8, A9, A10 (+ P9)** — Sửa các chỗ lệch quyền còn lại, lỗi encoding, nâng gói NuGet, chốt luồng đăng ký, thêm mở khóa tài khoản.
- [ ] **Y1–Y5, Y7, Y9, M6–M8, U4, B8, A11 (+ P7)** — Dọn text, badge, code mock, nhãn sai, file trùng, hiệu ứng tuyết, fallback giả, thư mục `bookseries` chết; cache quyền; chốt số két/quầy và các open policy.
