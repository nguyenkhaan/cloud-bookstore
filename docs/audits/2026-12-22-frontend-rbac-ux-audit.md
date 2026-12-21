# Rà soát lỗi Frontend, Phân quyền, UX & Nghiệp vụ còn thiếu — 2026-12-22

## Phạm vi & cách rà soát

- Rà soát tĩnh trên nhánh `dev` (HEAD `78a020f`) cộng với working tree hiện tại (74 file frontend chưa track).
- Đã chạy: `bunx tsc -b --noEmit` (frontend), `dotnet build app/backend`, `dotnet ef migrations has-pending-model-changes`.
- Đối chiếu `[Authorize]` / `[Permission]` của backend với `screen-access.policy.ts`, gating trong page và permission code mà frontend dùng.
- Đối chiếu từng Feature ID trong `docs/FEATURE.md` với controller, service, model của backend và màn hình frontend (mục **A** bên dưới). Lưu ý: `FEATURE.md` đang ở trạng thái *Proposed*.
- Chưa mở trình duyệt, chưa sửa code.

**Mức độ**

| Mức     | Ý nghĩa                                                                                   |
| -------- | ------------------------------------------------------------------------------------------- |
| 🔴 Đỏ  | Chặn build/deploy, Admin bị chặn, hoặc nghiệp vụ tiền/kho chạy trên dữ liệu giả |
| 🟠 Cam   | Gây cản trở thao tác, quyền lệch, hiển thị sai rõ ràng                            |
| 🟡 Vàng | Text/badge thừa, code chết, dọn dẹp                                                     |

## Hai điểm cần biết trước

1. **Lỗi 403 chủ yếu do cơ chế phân quyền, không phải do từng nút riêng lẻ.** Backend dùng ma trận quyền động (lưu trong DB, Admin chỉnh được), còn đa số màn hình frontend dùng bảng quyền viết cứng. Hai bên lệch nhau.
2. **Các trang đang chạy đã nối API gần hết, nhưng vẫn còn chỗ hiển thị dữ liệu giả** — đáng chú ý nhất là ma trận tập trong trang Bộ sách tự bịa số bản sách, và giá bìa mặc định 50.000đ/80.000đ khi nhập kho/thu mua (xem mục **M**). ~~74 file refactor bỏ dở~~ đã được xoá (R1).
3. **Còn thiếu một số nghiệp vụ và API** so với `FEATURE.md`: đảo giao dịch, phiếu xuất kho, phiếu kiểm kê, gửi Zalo thật, danh sách hóa đơn bán và các báo cáo chi tiết (xem mục **A**).

Các mục đã kiểm tra và **không có lỗi**:

- Mọi permission code mà frontend dùng (`can('X.Y')`, `readPermissions`, `updatePermissions`) đều tồn tại ở backend.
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

### R3. Admin có thể tự khoá quyền của chính mình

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

### O2. UI ẩn thao tác mà backend cho phép

- `screen-access.policy.ts:44` (`customerDetailCeiling`): Thu ngân bị giới hạn ở mức **R** trên hồ sơ khách hàng.
- Backend `CustomersController` cho CASHIER gọi `UpdateCustomer` → Thu ngân không sửa được khách hàng dù có quyền.

### O3. Policy POS mâu thuẫn với Quản lý kho

- `screen-access.policy.ts`: `pos` đặt Kho = **N**, nhưng `posBuyback` đặt Kho = **U**.
- `getEffectiveAccess` lấy quyền từ màn hình con, nên Quản lý kho vẫn vào được `/pos`.

### O4. Ma trận RBAC hiển thị các dòng không có tác dụng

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

### O7. Lỗi encoding hiện ra giao diện

- `app/frontend/src/features/customers/pages/CustomerDetailPage.tsx:522`:
  `B?n ch?a ???c c?p quy?n xem l?ch s? giao d?ch.`

### O8. Lỗ hổng gói NuGet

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
- 4 bản trùng chưa track (`RbacMatrixSettings.tsx`, `RentalPolicySettings.tsx`, `MembershipTierSettings.tsx`, `IntegrationSettings.tsx`) không được dùng ở đâu.

### Y6. Endpoint chặn Admin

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

### 🔴 M2. Mở lại phiếu nhập nháp: giá bìa thiếu bị thay bằng 50.000đ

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

### 🔴 A1. Đảo giao dịch (hủy hóa đơn đã thanh toán, đảo thu mua, xuất hủy) chưa được hiện thực

- `app/backend/src/Services/ApprovalServices/DisposalReversalApprovalService.cs:203-247`: khi Admin duyệt (`APPROVED`), service **chỉ ghi thêm một dòng audit log**. Không hủy hóa đơn, không tạo giao dịch hoàn tiền, không trả bản sách về trạng thái Khả dụng, không trừ tổng chi tiêu hợp lệ của khách.
- `SaleService.cs`, `PaymentService.cs`, `CustomerBuybackService.cs`: không có hàm reverse/refund nào.
- UI lại ghi "hệ thống tự động hoàn tiền và chuyển các cuốn sách liên quan…" (`approvals/components/DisposalReversalDetailDrawer.tsx:168-172`), tức là **hứa với người dùng điều backend không làm**.
- **Cần thêm:** API đảo hóa đơn bán (SALE-008, trong 24h, cần Admin duyệt), đảo phiếu thu mua (BUY-008), giao dịch đảo/điều chỉnh thanh toán (PAY-007), cập nhật trạng thái bản sách và tổng chi tiêu.

### 🔴 A2. Phiếu xuất kho và yêu cầu xuất hủy/đảo không có bảng dữ liệu

- `app/backend/src/Services/StockOutService.cs:39-90`: phiếu xuất kho được lưu **dưới dạng dòng `AuditLogs`**. Mã phiếu được sinh bằng cách đếm số audit log. Không có `StockOut` / `StockOutLine` trong `AppDbContext`.
- `DisposalReversalApprovalService.cs:25, 121, 218`: yêu cầu xuất hủy/đảo cũng đọc/ghi trực tiếp trong `AuditLogs`.
- Hệ quả: không có ràng buộc dữ liệu, khó lọc/phân trang/báo cáo, audit log bị dùng làm bảng nghiệp vụ.
- **Cần thêm (migration):** bảng `StockOut`, `StockOutLine` (lý do: hỏng/mất/thanh lý/ngừng kinh doanh), bảng yêu cầu phê duyệt (hoặc trạng thái duyệt trên chính chứng từ), và API: danh sách, chi tiết, gửi duyệt, Admin duyệt/từ chối, xác nhận xuất, hủy.

### 🔴 A3. Chưa có phiếu kiểm kê theo phạm vi (INV-004)

- `app/backend/src/Models/InventoryCheckModel.cs`: chỉ là một dòng kiểm tra cho **một** bản sách, được tạo kèm đề nghị điều chỉnh (`InventoryAdjustmentService.cs:69`). Không có controller kiểm kê.
- `app/frontend/src/features/catalog/pages/InventoryCheckPage.tsx`: chỉ liệt kê bản sách (`useBookCopiesPageQuery`) và tạo đề nghị điều chỉnh.
- Thiếu: tạo phiên kiểm kê theo phạm vi (kệ/thể loại/bộ), **khóa bản sách trong thời gian kiểm kê** (để POS không bán/cho thuê), quét CopyBarcode, đóng phiên, sinh bảng chênh lệch thực tế–hệ thống rồi mới tạo đề nghị điều chỉnh (INV-005).
- **Cần thêm (migration):** `InventoryCount` (phạm vi, trạng thái, người lập), `InventoryCountLine`; API tạo/quét/đóng/so sánh; kiểm tra khóa trong `SaleService`/`RentalService`.

### 🔴 A4. Gửi Zalo là giả; không có thông báo cho khách hàng

- `app/backend/src/Helpers/PayrollHelper.cs` (`QueueZaloPayslip`, khoảng dòng 162-175): thêm một dòng `NotificationOutbox` và đặt `Status = SENT` chỉ cần nhân viên có liên hệ Zalo, **không gọi API Zalo nào**. `app/backend/src/Infrastructure/` không có Zalo client.
- `NotificationOutbox` không có worker/dispatcher nào đọc để gửi.
- Không có thông báo nào cho khách (sắp đến hạn trả, quá hạn, hoàn tất quyết toán), dù cấu hình đã có `TemplateOverdue` (`app/backend/src/Dto/Settings/SystemSettingsDto.cs`).
- **Cần thêm:** Zalo client thật (INTEGRATION-002), background worker xử lý outbox (retry, ghi lỗi), sự kiện thông báo cho phiếu thuê.

### 🟠 A5. Không có danh sách hóa đơn bán

- `app/backend/src/Controllers/SalesController.cs`: chỉ có `GET /api/sales/{id}`, **không có `GET /api/sales`** (danh sách, lọc theo ngày/nhân viên/khách/trạng thái).
- Hệ quả: không có màn hình tra cứu hóa đơn, in lại hóa đơn, tìm hóa đơn để yêu cầu đảo (A1). Hiện chỉ xem được qua lịch sử của từng khách.
- `PaymentsController` cũng không có danh sách giao dịch thanh toán.
- **Cần thêm:** `GET /api/sales` có phân trang + màn hình DataTable "Hóa đơn bán"; tương tự cho thanh toán nếu cần.

### 🟠 A6. Thiếu báo cáo chi tiết (REPORT-001..004)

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

### 🟠 A9. Vẫn còn luồng tự đăng ký tài khoản

- Backend: `POST /api/auth/register`, `/verify`, `/verification-resends` (`AuthController.cs:33-57`). Frontend: route `/register`, `/verify-register` (`routes/AppRoutes.tsx:113-114`).
- `FEATURE.md` AUTH-002 (PDR-009) ghi rõ "Không dùng whitelist email hoặc tự đăng ký", trong khi AUTH-003 vẫn để *Open policy*. Cần chốt, và nếu theo PDR-009 thì gỡ luồng này.

### 🟠 A10. Admin không mở khóa được tài khoản bị khóa do đăng nhập sai (AUTH-005, ADR-004)

- `EmployeeModel.LockoutEndUtc` được đặt khi đăng nhập sai nhiều lần (`AuthService.cs:63-81`), nhưng `EmployeeService` không bao giờ xóa giá trị này và không có endpoint mở khóa. Admin chỉ đổi được `Status`, nhân viên vẫn phải chờ hết thời gian khóa.

### 🟡 A11. Open policy chưa làm

- CSR-001 (ghi nhận yêu cầu/báo cáo của khách) và OPS-002 (sao lưu, khôi phục, retention) chưa có API. Cần chốt chính sách trong `docs/OPEN_QUESTIONS.md` trước khi làm.

---

## Thứ tự sửa đề xuất

- [x] ~~**R1** — Quyết định giữ hay bỏ 74 file refactor dở, đưa `bun run build` về xanh.~~ ✅ Đã bỏ.
- [ ] **R2–R4, Y6** — Sửa cơ chế quyền:
  - [x] **R2** — Quyền mới chưa có trong ma trận đã lưu lấy giá trị mặc định thay vì `false`.
  - [ ] **R3** — Backend: Admin luôn được phép trong `IsAllowedAsync` & không cho tắt `AdminAllowed`; UI: khoá cột Admin trong ma trận.
  - [ ] **R4** — Frontend: toàn bộ màn hình và nút lấy quyền từ API (`my-permissions`), bỏ bảng quyền tĩnh lệch backend.
  - [ ] **Y6** — Bỏ `[Authorize(Roles = "CASHIER")]` chặn Admin ở `HealthController`.
- [ ] **R5, O1, A8, M1–M5** — Bỏ toàn bộ dữ liệu giả: POS chọn nhanh, số két, giá bìa mặc định 50k/80k, ma trận tập Bộ sách (thêm API tồn theo tập hoặc bỏ panel), nút toast không làm gì; thêm cấu hình thu mua ở backend.
- [ ] **A2, A3 + Y8** — Chốt lại schema rồi chạy lại migration: thêm bảng phiếu xuất kho, phiếu kiểm kê, yêu cầu phê duyệt; gộp migration nếu DB còn ở giai đoạn dev.
- [ ] **A1, A5** — Thêm danh sách hóa đơn bán và luồng đảo giao dịch thật (bán, thu mua, thanh toán).
- [ ] **O5, O6** — Chuyển các trang danh sách sang `DataTable` có phân trang.
- [ ] **A4, A7** — Zalo client thật, worker cho outbox, thông báo nội bộ và nhật ký gửi.
- [ ] **A6** — Bổ sung các báo cáo REPORT-001..004.
- [ ] **O2, O3, O4, O7, O8, A9, A10** — Sửa các chỗ lệch quyền còn lại, lỗi encoding, nâng gói NuGet, chốt luồng đăng ký, thêm mở khóa tài khoản.
- [ ] **Y1–Y5, Y7, Y9, M6–M8, A11** — Dọn text, badge, code mock, nhãn sai, file trùng, hiệu ứng tuyết, fallback giả; cache quyền; chốt các open policy.
