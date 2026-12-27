# Kế hoạch: UX-2026-12-27 — Quầy ghi nhận một lần và điều hướng theo công việc

**Spec:** [`UX-2026-12-27-counter-ia-overhaul`](../specs/UX-2026-12-27-counter-ia-overhaul.md) · **Decision:** [`PDR-012`](../decisions/PDR-012-counter-deferred-commit-and-task-based-navigation.md) (Proposed)

**Trạng thái:** Chờ duyệt spec và PDR. Không bắt đầu step nào trước khi cả hai chuyển sang `Accepted`.

## Thứ tự và phụ thuộc

```text
Đợt 1 (Quầy)          U1-S01 ─┬─ U1-S02 ── U1-S03
                              └─ U1-S04
                      U1-S05 (BE) ── U1-S06 ── U1-S07
Đợt 2 (Menu/route)    U2-S01 ── U2-S02 ── U2-S03 ── U2-S04
                      U2-S05 (BE) ── U2-S06
Đợt 3 (Gộp luồng)     U4-S01 (component dùng chung) ── U3-S01 ── U3-S02
                      U2-S02 ── U3-S03
                      U3-S04 · U3-S05 (BE) · U3-S06 · U3-S07   (độc lập)
Đợt 4 (Hoàn thiện)    U4-S01 ── U4-S02 · U4-S03 · U4-S04 · U4-S05
```

- Đợt 1 và Đợt 2 chạy song song được (khác file). `U4-S01` (tách component dùng chung) làm **trước** Đợt 3 để không phải sửa ba panel hai lần.
- Mỗi step kết thúc bằng: `dotnet build backend.sln` + test backend nếu có đổi backend; `bun run test`, `bun run lint`, `bun run build`; sinh lại contract nếu đổi API; cập nhật `todo.md`.

## Risks and Mitigations

| Rủi ro | Mức | Giảm thiểu |
| --- | --- | --- |
| Thao tác lạc quan làm thanh toán trên dữ liệu chưa xác nhận | Cao | Khóa thanh toán khi còn dòng "Đang giữ…" hoặc quote lỗi (A1.3); test bắt buộc. |
| Thuê quét trước: bản bị quầy khác lấy trước khi chọn khách | Trung bình | Tạo phiếu nguyên tử kèm `rejectedLines`; hiện lỗi từng dòng (A1.7). |
| Đổi route làm gãy bookmark, link trong thông báo, test | Cao | Bảng redirect một nguồn; test duyệt toàn bộ URL cũ; giữ ≥ 2 bản phát hành. |
| Hộp duyệt hợp nhất chậm khi nhiều loại | Trung bình | Endpoint đọc phân trang, chỉ lấy trường tóm tắt; chi tiết tải khi mở drawer. |
| Tách component lớn gây hồi quy | Trung bình | Tách từng phần theo thứ tự có test; không đổi hành vi trong cùng step. |

---

## Đợt 1 — Quầy không chờ server

## Step U1-S01 — Chọn khách ở hóa đơn bán có hiệu lực ngay

**Mô tả ngắn:** Đổi khách cập nhật giao diện ngay, gửi PATCH ngầm, hoàn tác khi lỗi.

**Tham chiếu:** Feature `SALE-003`; Decision `PDR-012 §1`; Spec A1.1, A1.2; Critique F1.

**Acceptance:**
- [ ] A1.1, A1.2 đạt.
- [ ] Bỏ `updateCustomerMutation.isPending` khỏi `isBusy`; chỉ ô khách hiện trạng thái đang lưu.

**Verification:**
- [ ] Test SSR/mock: PATCH treo thì tên khách mới hiện ngay và các nút khác không bị disabled; PATCH lỗi thì quay lại khách cũ.
- [ ] `bun run test`, `bun run lint`, `bun run build` pass.

**Dependencies:** Không.

**Files:** `src/features/pos/components/PosSalePanel.tsx`, `src/features/pos/pos-sale.hook.ts`, `tests/pos-sale-optimistic.test.mjs`.

**Quy mô:** S.

## Step U1-S02 — Dòng bán hiển thị lạc quan và chỉ khóa từng dòng

**Mô tả ngắn:** Quét thêm dòng "Đang giữ…" ngay; lỗi hiện ở dòng; thanh toán khóa khi còn dòng chờ.

**Tham chiếu:** Feature `SALE-001`; Rule `BR-COPY-002`; Spec A1.3; Critique F1.

**Acceptance:**
- [ ] A1.3 đạt; `isBusy` toàn cục chỉ còn cho thanh toán và hủy hóa đơn.

**Verification:**
- [ ] Test: 2 lần quét liên tiếp khi lần đầu chưa trả về; thanh toán bị khóa tới khi cả hai xác nhận.
- [ ] Bộ lệnh frontend pass.

**Dependencies:** `U1-S01`.

**Files:** `PosSalePanel.tsx`, `pos-sale.hook.ts`, test tương ứng.

**Quy mô:** M.

## Step U1-S03 — Bỏ nút tạo nháp, kiểm tra giá và gộp khối tổng

**Mô tả ngắn:** Nháp tạo ngầm, quote tự động có debounce, một khối "Cần thu".

**Tham chiếu:** Feature `SALE-001`, `SALE-004`; Spec A1.4, A1.5; Critique F3, F9.

**Acceptance:**
- [ ] A1.4, A1.5 đạt; quote lỗi thì khóa thanh toán và có nút thử lại.

**Verification:**
- [ ] Test: không còn chuỗi "Tạo hóa đơn nháp", "Kiểm tra giá", "Xem trước hóa đơn"; thay đổi giỏ gọi quote ≤ 1 lần mỗi 300 ms.
- [ ] Bộ lệnh frontend pass.

**Dependencies:** `U1-S02`.

**Files:** `PosSalePanel.tsx`, `PosPaymentPanel.tsx`, test.

**Quy mô:** S.

## Step U1-S04 — Ô tìm khách luôn hiện ở Bán và Thuê

**Mô tả ngắn:** Thay nút "Chọn khách hàng" + vùng mở rộng bằng combobox tìm khách luôn hiện.

**Tham chiếu:** Feature `SALE-003`, `RENT-001`; Critique F15.

**Acceptance:**
- [ ] Ô tìm khách hiển thị sẵn; ↑/↓/Enter chọn; mặc định "Khách vãng lai" ở Bán.

**Verification:**
- [ ] Test render combobox ARIA; bộ lệnh frontend pass.

**Dependencies:** `U1-S01`.

**Files:** `src/features/pos/components/PosCustomerCombobox.tsx` (mới), `PosSalePanel.tsx`, `PosRentalPanel.tsx`.

**Quy mô:** S.

## Step U1-S05 — API tạo phiếu thuê kèm danh sách bản

**Mô tả ngắn:** `POST /api/rentals` nhận `copyBarcodes[]`, giữ nguyên tử các bản hợp lệ, trả `rejectedLines`.

**Tham chiếu:** Feature `RENT-001`, `RENT-002`; Decision `PDR-012 §2`; Spec A1.7, Data and State Changes.

**Acceptance:**
- [ ] Bản hợp lệ được giữ trong một transaction; bản lỗi trả lý do (đang bị giữ, không cho thuê, vượt hạn mức, thiếu giá).
- [ ] Audit như `AddLine` hiện có.

**Verification:**
- [ ] Test unit + PostgreSQL (`CLOUDBOOK_INVENTORY_TEST_POSTGRES`) cho cạnh tranh 2 quầy; `dotnet build` 0 warning.
- [ ] `bun run generate:api`.

**Dependencies:** `PDR-012` Accepted.

**Files:** `RentalDtos.cs`, `RentalService.cs`, `RentalsController.cs`, `RentalServiceTests.cs`.

**Quy mô:** M.

## Step U1-S06 — Thuê quét trước, chọn khách sau

**Mô tả ngắn:** Ô quét mở khi chưa có khách; danh sách chờ local; chọn khách gọi `U1-S05`.

**Tham chiếu:** Spec A1.6, A1.7; Critique F2.

**Acceptance:**
- [ ] A1.6, A1.7 đạt; dòng chờ có nhãn "Chưa giữ".

**Verification:**
- [ ] Test mock: 3 bản chờ, 1 bị từ chối → phiếu 2 dòng + 1 lỗi tại dòng. Bộ lệnh frontend pass.

**Dependencies:** `U1-S05`, `U1-S04`.

**Files:** `PosRentalPanel.tsx`, `pos-rental.hook.ts`, `pos-rental.service.ts`, test.

**Quy mô:** M.

## Step U1-S07 — Số ngày thuê debounce và danh tính gửi cùng thu cọc

**Mô tả ngắn:** Phí dự kiến cập nhật sau 300 ms ngừng gõ; CCCD/địa chỉ đi cùng lệnh thu cọc.

**Tham chiếu:** Feature `RENT-003`; Spec A1.8, A1.9; Critique F2, F17.

**Acceptance:**
- [ ] A1.8, A1.9 đạt; backend `complete` nhận `nationalId?`, `address?`.

**Verification:**
- [ ] Test backend cho `complete` có định danh; test frontend đếm số lần gọi xem trước. Build/test hai phía pass.

**Dependencies:** `U1-S06`.

**Files:** `RentalDtos.cs`, `RentalService.cs`, `PosRentalPanel.tsx`, test.

**Quy mô:** M.

---

## Đợt 2 — Menu và route theo công việc

## Step U2-S01 — Bảng route mới và redirect từ URL cũ

**Mô tả ngắn:** Khai báo URL mới theo spec và redirect toàn bộ URL cũ.

**Tham chiếu:** Feature `RBAC-002`; Spec A2.2; Critique F14, F25.

**Acceptance:**
- [ ] A2.2 đạt; `/book-series` bị xóa; `screen-access.policy.ts` dùng URL mới.

**Verification:**
- [ ] Test duyệt từng URL cũ → URL mới (giữ query); test policy hiện có cập nhật. Bộ lệnh frontend pass.

**Dependencies:** `PDR-012` Accepted.

**Files:** `src/routes/AppRoutes.tsx`, `src/routes/screen-access.policy.ts`, `src/routes/legacy-redirects.ts` (mới), các `*.route.ts`, test route.

**Quy mô:** M.

## Step U2-S02 — Tab gắn URL ở mọi màn

**Mô tả ngắn:** Quầy, Phê duyệt, Chi tiết khách, Đơn từ dùng route con hoặc `?tab=`.

**Tham chiếu:** Spec A2.1; Critique F6, F23.

**Acceptance:**
- [ ] A2.1 đạt; không còn `useState` giữ tab chính.

**Verification:**
- [ ] Test: render với URL tab → đúng tab; đổi tab → URL đổi. Bộ lệnh frontend pass.

**Dependencies:** `U2-S01`.

**Files:** `PosWorkspacePage.tsx`, `ApprovalsPage.tsx`, `CustomerDetailPage.tsx`, `HrRequestsPage.tsx`, test.

**Quy mô:** M.

## Step U2-S03 — Menu 5 nhóm theo vai trò

**Mô tả ngắn:** Sidebar nhóm Tổng quan · Quầy · Kho sách · Khách hàng · Của tôi · Quản trị.

**Tham chiếu:** Spec A2.3; Critique F14, F29.

**Acceptance:**
- [ ] A2.3 đạt với 3 vai trò mặc định và với quyền tùy chỉnh.

**Verification:**
- [ ] Test `sidebar-role-nav` cập nhật cho 3 vai trò. Bộ lệnh frontend pass.

**Dependencies:** `U2-S01`.

**Files:** `src/features/workspace/workspace.route.ts`, `src/components/layout/Sidebar/*`, test.

**Quy mô:** S.

## Step U2-S04 — Két tiền tách khỏi header Quầy, có badge trạng thái

**Mô tả ngắn:** `/pos/cash` là màn riêng trong nhóm Quầy; header Quầy chỉ còn badge két và "Giao dịch mới"; "Lịch sử giao dịch" gộp hai drawer.

**Tham chiếu:** Feature `CASH-001`–`CASH-003`; Spec A2.4, A2.5; Critique F5, F21, F24.

**Acceptance:**
- [ ] A2.4, A2.5 đạt; `/pos/history` gộp hóa đơn bán và giao dịch thanh toán.

**Verification:**
- [ ] Test header ≤ 2 nút; không còn chuỗi "Ca làm việc & Két tiền mặt". Bộ lệnh frontend pass.

**Dependencies:** `U2-S02`.

**Files:** `PosWorkspacePage.tsx`, `PosShiftPage.tsx` → `PosCashPage.tsx`, `PosHistoryPage.tsx` (mới, tái dùng 2 drawer), test.

**Quy mô:** M.

## Step U2-S05 — API hộp duyệt hợp nhất

**Mô tả ngắn:** `GET /api/approvals/inbox` trả danh sách tóm tắt mọi loại yêu cầu đang chờ.

**Tham chiếu:** Feature `RBAC-002`, `CASH-004`, `INV-005`, `ATT-002`; Spec A2.6.

**Acceptance:**
- [ ] Gồm 9 loại trong A2.6; phân trang; lọc `type`, `status`; chỉ Admin (và quyền cấu hình được).

**Verification:**
- [ ] Test unit từng loại + test PostgreSQL truy vấn hợp nhất; RBAC catalog test cập nhật. `dotnet build` 0 warning; `bun run generate:api`.

**Dependencies:** `PDR-012` Accepted.

**Files:** `ApprovalsOverviewController.cs`, `Services/ApprovalServices/ApprovalsInboxService.cs` (mới), DTO, test.

**Quy mô:** M.

## Step U2-S06 — Màn Việc cần duyệt

**Mô tả ngắn:** Một danh sách theo thời gian, lọc theo loại, drawer chi tiết, duyệt hàng loạt cho loại rủi ro thấp.

**Tham chiếu:** Spec A2.6, A2.7; Critique F22.

**Acceptance:**
- [ ] A2.6, A2.7 đạt; drawer tái dùng các drawer chi tiết hiện có; badge số lượng trên menu.

**Verification:**
- [ ] Test lọc, mở drawer, duyệt hàng loạt gọi đúng endpoint gốc. Bộ lệnh frontend pass.

**Dependencies:** `U2-S05`, `U2-S01`.

**Files:** `src/features/approvals/pages/ApprovalsInboxPage.tsx` (mới), `approvals.service.ts`, `approvals.hook.ts`, test.

**Quy mô:** M.

---

## Đợt 3 — Gộp luồng

## Step U3-S01 — Nhóm dòng theo ấn bản × N

**Mô tả ngắn:** Giỏ bán và phiếu thuê gộp dòng cùng ấn bản, mở ra thấy từng `CopyBarcode`.

**Tham chiếu:** Rule `BR-COPY-002`; Decision `PDR-012 §3`; Spec A3.1; Critique F4.

**Acceptance:**
- [ ] A3.1 đạt; tổng nhóm đúng khi có giảm giá theo dòng.

**Verification:**
- [ ] Test unit hàm gộp + render. Bộ lệnh frontend pass.

**Dependencies:** `U4-S01`.

**Files:** `src/features/pos/components/CartLineGroup.tsx`, `pos-transaction.utils.ts`, test.

**Quy mô:** S.

## Step U3-S02 — Nút "+" chọn đúng bản, "−" bỏ bản cuối

**Mô tả ngắn:** "+" mở danh sách bản còn giao dịch được của ấn bản; "−" bỏ bản thêm gần nhất.

**Tham chiếu:** Spec A3.2, A3.3; Spec `BOOK-004-BOOK-006`.

**Acceptance:**
- [ ] A3.2, A3.3 đạt.

**Verification:**
- [ ] Test mock availability; hết bản thì "+" bị khóa. Bộ lệnh frontend pass.

**Dependencies:** `U3-S01`.

**Files:** `CartLineGroup.tsx`, `CopyPicker.tsx`, test.

**Quy mô:** S.

## Step U3-S03 — Màn Phiếu thuê gộp Gia hạn và Trả sách

**Mô tả ngắn:** Tra phiếu một lần, hai hành động trên cùng phiếu.

**Tham chiếu:** Feature `EXT-001`, `RETURN-001`–`RETURN-003`; Spec A3.4; Critique F7.

**Acceptance:**
- [ ] A3.4 đạt; tra được bằng mã phiếu, SĐT hoặc `CopyBarcode` đang thuê.

**Verification:**
- [ ] Test luồng gia hạn và trả trên cùng phiếu; test cũ của renewal/return chuyển sang. Bộ lệnh frontend pass.

**Dependencies:** `U2-S02`.

**Files:** `src/features/pos/pages/PosRentalsPage.tsx` (mới), `PosRenewalPanel.tsx`, `PosReturnPanel.tsx`, test.

**Quy mô:** M.

## Step U3-S04 — Tạo khách ngay trong ô tìm khách

**Mô tả ngắn:** Dòng "+ Tạo khách «…»", form họ tên + SĐT, tạo xong chọn luôn.

**Tham chiếu:** Feature `CUS-001`; Spec A3.5; Critique F30.

**Acceptance:**
- [ ] A3.5 đạt; lỗi trùng SĐT hiện tại form và gợi ý chọn khách đã có.

**Verification:**
- [ ] Test tạo và chọn; bộ lệnh frontend pass.

**Dependencies:** `U1-S04`.

**Files:** `PosCustomerCombobox.tsx`, `customers.service.ts`, test.

**Quy mô:** S.

## Step U3-S05 — Hoàn tất phiếu nhập tự kích hoạt bản đủ giá

**Mô tả ngắn:** `complete` kích hoạt bản đủ giá, trả `activatedCount`, `needsPricingCount`.

**Tham chiếu:** Feature `INV-001`, `INV-002`; Spec A3.7; Critique F28.

**Acceptance:**
- [ ] A3.7 đạt; Tổng quan của Thủ kho có ô "Cần định giá".

**Verification:**
- [ ] Test backend kích hoạt một phần; test frontend thông báo một dòng. Build/test hai phía pass; `bun run generate:api`.

**Dependencies:** `PDR-012` Accepted.

**Files:** `StockReceiptService.cs`, `StockReceiptWorkflowHelper.cs`, `useStockReceiptWorkflow.ts`, dashboard, test.

**Quy mô:** M.

## Step U3-S06 — Kiểm kê chỉ còn luồng phiên

**Mô tả ngắn:** Bỏ bảng chọn bản để lập đề nghị lẻ khỏi trang Kiểm kê; chuyển hành động sang chi tiết bản sách.

**Tham chiếu:** Feature `INV-004`, `INV-005`; Spec A3.6; Critique F26.

**Acceptance:**
- [ ] A3.6 đạt; trang chi tiết bản sách có "Lập đề nghị điều chỉnh".

**Verification:**
- [ ] Test `inventory-check-*` cập nhật; bộ lệnh frontend pass.

**Dependencies:** Không.

**Files:** `InventoryCheckPage.tsx`, `CopyDetailPage.tsx`, `useInventoryCheckCatalog.ts`, test.

**Quy mô:** M.

## Step U3-S07 — Đầu sách mở rộng ấn bản tại chỗ và tìm toàn cục

**Mô tả ngắn:** Ấn bản dạng mở rộng trên trang Đầu sách; ô tìm ở header nhận `CopyBarcode`, ISBN, tên.

**Tham chiếu:** Feature `BOOK-004`, `BOOK-006`; Spec A3.8; Critique F27.

**Acceptance:**
- [ ] A3.8 đạt.

**Verification:**
- [ ] Test số lần bấm tới bản sách ≤ 2; test tìm toàn cục điều hướng đúng. Bộ lệnh frontend pass.

**Dependencies:** Không.

**Files:** `TitleDetailPage.tsx`, `src/components/layout/Header/*`, `catalog.service.ts`, test.

**Quy mô:** M.

---

## Đợt 4 — Hoàn thiện

## Step U4-S01 — Tách component dùng chung của Quầy

**Mô tả ngắn:** `CustomerPicker`, `CartLineGroup`, `CheckoutSummary`, `CopyPicker` một nguồn; Bán, Thuê, Thu mua dùng chung.

**Tham chiếu:** Spec A4.6; Critique F16, F32.

**Acceptance:**
- [ ] Không đổi hành vi; mỗi panel ≤ 400 dòng.

**Verification:**
- [ ] Toàn bộ test POS cũ pass không sửa kỳ vọng; bộ lệnh frontend pass.

**Dependencies:** `U1-S03`, `U1-S07` (tránh xung đột file).

**Files:** `src/features/pos/components/shared/*`, các panel POS.

**Quy mô:** M.

## Step U4-S02 — Bảng nhãn trạng thái và chặn mã kỹ thuật

**Mô tả ngắn:** Một bảng nhãn tiếng Việt cho mọi enum; test chặn mã cấm trong JSX.

**Tham chiếu:** Spec A4.2; Critique F11.

**Acceptance:**
- [ ] A4.2 đạt.

**Verification:**
- [ ] Test quét `src/features/**` với danh sách mã cấm; bộ lệnh frontend pass.

**Dependencies:** Không.

**Files:** `src/lib/status-labels.ts` (mới), các file hiển thị trạng thái, `tests/no-raw-enum-copy.test.mjs`.

**Quy mô:** M.

## Step U4-S03 — Rà câu chữ toàn dự án

**Mô tả ngắn:** Áp quy tắc câu chữ cho toast, banner, phụ đề, tiêu đề, dialog.

**Tham chiếu:** Spec A4.1, Quy tắc câu chữ; Critique F10, F31.

**Acceptance:**
- [ ] A4.1 đạt.

**Verification:**
- [ ] Script đếm chuỗi ≥ 75 ký tự trước và sau; test chuỗi > 100 ký tự. Bộ lệnh frontend pass.

**Dependencies:** `U4-S02`.

**Files:** chia theo feature: `pos` → `catalog` → `hr` → còn lại (mỗi feature một commit).

**Quy mô:** M (mỗi feature).

## Step U4-S04 — Cỡ chữ, màu số tiền và gradient

**Mô tả ngắn:** Bỏ `text-[10px]`, số tiền màu ink, bỏ gradient Sidebar.

**Tham chiếu:** Spec A4.3, A4.4; DESIGN.md; Critique F12, F13, F18.

**Acceptance:**
- [ ] A4.3, A4.4 đạt; `impeccable detect` không còn cảnh báo ở các file đã sửa.

**Verification:**
- [ ] `impeccable detect --json app/frontend/src`; bộ lệnh frontend pass.

**Dependencies:** Không.

**Files:** các file có `text-[10px]` (23 chỗ), `PosSalePanel.tsx`, `PosPaymentPanel.tsx`, `Sidebar.tsx`.

**Quy mô:** S.

## Step U4-S05 — Phím tắt ở Quầy

**Mô tả ngắn:** `F2`, `F4`, `F9`, `Esc`, `?`.

**Tham chiếu:** Spec A4.5; Critique F20.

**Acceptance:**
- [ ] A4.5 đạt; phím tắt không kích hoạt khi đang gõ trong ô khác (trừ `Esc`).

**Verification:**
- [ ] Test hook phím tắt; bộ lệnh frontend pass.

**Dependencies:** `U2-S04`.

**Files:** `src/features/pos/hooks/usePosShortcuts.ts` (mới), `PosWorkspacePage.tsx`, test.

**Quy mô:** S.

---

## Kiểm chứng cuối mỗi đợt
- Chạy lại `/impeccable critique` cho `app/frontend/src/features/pos` và cho cấu trúc điều hướng; ghi điểm vào `todo.md`. Mục tiêu: sau Đợt 1 ≥ 24/40, sau Đợt 2 ≥ 27/40, sau Đợt 4 ≥ 30/40.
- Người phụ trách sản phẩm UAT trên trình duyệt theo các tiêu chí chấp nhận của đợt đó.
