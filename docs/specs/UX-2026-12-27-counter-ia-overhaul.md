# Spec: UX-2026-12-27 — Quầy ghi nhận một lần và điều hướng theo công việc

## Status
Đợt 1, Đợt 2, Đợt 3, Đợt 4: Accepted (2026-12-27; Đợt 4 được người phụ trách sản phẩm yêu cầu triển khai cùng ngày).

Quyết định khi triển khai Đợt 4 (2026-12-27):
- **A4.1** Phạm vi đo không gồm nội dung in (`pos-print.ts`) và luồng đăng nhập/đăng ký (`features/auth`), vì luồng đăng ký được giữ nguyên theo yêu cầu của người phụ trách sản phẩm. Chuỗi được đếm bằng AST TypeScript (JSX text, chuỗi và template literal có chữ tiếng Việt).
- **A4.2** Bảng nhãn chung ở `src/lib/status-labels.ts` (trạng thái bản sách, kênh bán/thuê, vai trò). Trạng thái tích hợp ở màn Cấu hình được giữ vì server đã trả về nhãn tiếng Việt.
- **A4.3** Phần xem trước tem mã vạch giữ cỡ chữ in thật (9–10px), vì đó là kích thước trên tem.
- **A4.4** Biểu đồ doanh thu giữ màu indigo cho số liệu của chuỗi dữ liệu, vì đó là màu chú giải của biểu đồ.
- **A4.5** `F2`, `F4`, `F9` không gõ ra ký tự nên dùng được cả khi con trỏ đang ở ô khác (ví dụ từ ô khách nhấn `F2` để về ô quét). `?` là phím chữ nên chỉ mở bảng phím tắt khi không ở trong ô nhập. Phím tắt không chạy khi đang mở hộp thoại.
- **A4.6** Bốn phần dùng chung: `CustomerPicker` = `PosCustomerCombobox`, `CopyPicker` = `EditionCopyPicker`, `CheckoutSummary` = `PosPaymentPanel`, `CartLineGroup` = `components/shared/CartLineGroup`. Bán và Thuê dùng cả bốn. Thu mua chỉ dùng chung ô quét và nút thanh toán, vì người bán không phải khách thành viên và sách chưa có bản vật lý. Logic mỗi panel chuyển sang hook `usePos…` trong `features/pos/hooks/`.
- Thêm `NumberInput` / `NumberField` dùng chung: ô số giữ nguyên chữ đang gõ (xóa được để gõ lại), chỉ chặn min/max khi rời ô. Áp dụng cho số ngày thuê, số tờ tiền, tỷ lệ phạt, giá bìa thu mua, số lượng nhập kho và các ô số ở Cấu hình.

Quyết định khi triển khai Đợt 2 phần B và Đợt 3 (2026-12-27):
- **Hộp Việc cần duyệt** gom 7 loại: thu mua vượt hạn mức, phạt hư hỏng, điều chỉnh kho, đảo/xuất hủy, chênh lệch két, điều chỉnh két, đơn từ nhân sự. Không đưa vào: điều chỉnh lương (Admin tự tạo, không có bước duyệt) và đối soát PayOS (không phải yêu cầu theo từng mục; vẫn ở trang Lịch sử giao dịch). Có bộ lọc **trạng thái** (Chờ duyệt / Đã duyệt / Từ chối / Tất cả) theo yêu cầu của người phụ trách sản phẩm: yêu cầu đã xử lý vẫn xem lại được. Hộp duyệt là tab "Tất cả" đứng đầu trang Phê duyệt (chỉ Admin); các tab theo loại vẫn giữ để xem cột chi tiết riêng.
- **Tab Ca két & Chênh lệch** có thêm bộ lọc trạng thái cho cả hai danh sách (trước đây chỉ hiện yêu cầu đang chờ).
- **Rà bộ lọc các màn:** thêm tìm kiếm + lọc trạng thái cho danh sách phiếu nhập và phiếu xuất gần đây; các danh sách khác đã có đủ.
- **A3.7:** backend đã bắt buộc giá bán (và giá thuê nếu cho thuê) ở mọi dòng trước khi hoàn tất, nên không cần hàng chờ "Cần định giá"; hoàn tất là mở bán luôn (`activateImmediately: true`). Nút "Mở bán các bản còn chờ" chỉ còn cho phiếu cũ.
- **A3.6:** bảng danh mục ở trang Kiểm kê được giữ lại vì nó dùng để chọn phạm vi một phiên kiểm kê; chỉ bỏ các nút lập đề nghị lẻ. Đề nghị cho một bản nằm ở trang chi tiết bản sách.
- **A3.1:** dòng phiếu thuê trả thêm `editionId` để gộp × N.

Quyết định khi duyệt Đợt 2 (vòng `/impeccable shape` ngày 2026-12-27):
- **URL:** chỉ đổi ở nơi cấu trúc thật sự đổi — `/pos/:tab`, `/pos/cash` (thay `/pos/shift`, có redirect), `/pos/history`, và hộp Việc cần duyệt. Giữ nguyên URL Kho (`/catalog/*`, `/stock-*`, `/suppliers`, `/inventory-check`), Báo cáo, Nhật ký, Cấu hình, Nhân sự. Nhóm menu không phụ thuộc URL. Bảng "Cấu trúc đích" bên dưới chỉ còn hiệu lực cho các dòng Quầy.
- **Nhóm menu với người không phải Admin:** Nhân sự hiện thành "Của tôi" (Lịch ca, Chấm công, Đơn từ, Phiếu lương), Phê duyệt thành "Yêu cầu đã gửi", Báo cáo/Nhật ký/Cấu hình (nếu được xem) nằm ở nhóm "Tra cứu". Vì vậy A2.3 được hiểu là: nhóm hiện theo quyền thực tế; thu ngân mặc định thấy Tổng quan, Quầy, Kho sách (xem danh mục), Khách hàng, Của tôi, Tra cứu (chính sách cửa hàng).
- **Màn hình cho khách** chuyển thành mục con của Quầy trong menu (mở cửa sổ mới) thay vì nút trên header.
- **Đối soát PayOS** tạm đặt ở trang Lịch sử giao dịch cho đến khi có hộp Việc cần duyệt (phần B).
- **Duyệt hàng loạt (A2.7):** có, cho đơn từ nhân sự và điều chỉnh kho không đổi giá trị tiền.

Câu hỏi P1 "hạn mức thuê khi chưa có khách" được chốt theo phương án đề xuất: không chặn lúc quét, báo vượt hạn mức theo từng dòng khi chọn khách (A1.7).

## Objective
Nhân viên làm xong việc ở quầy và ở kho với **ít bước hơn, không phải chờ server ở những chỗ không cần**, và nhìn menu là hiểu nghiệp vụ. Mục tiêu đo được: điểm đánh giá UX tăng từ 20/40 lên ≥ 30/40 (chạy lại `/impeccable critique`), và luồng bán 1 cuốn cho khách thành viên giảm từ 6 thao tác xuống tối đa 4 (quét → chọn khách → nhập tiền → thanh toán).

Nguồn phát hiện: đánh giá UX ngày 2026-12-27, các mã `F1`–`F32` trong `.impeccable/critique/2026-12-27T08-40-01Z__app-frontend-src-features-pos.md` và báo cáo toàn dự án cùng ngày.

## References
- Feature IDs: `SALE-001`, `SALE-003`, `SALE-007`, `RENT-001`, `RENT-002`, `EXT-001`, `CASH-001`–`CASH-005`, `ATT-001`, `RBAC-002`, `INV-001`, `INV-002`, `INV-004`, `INV-005`, `BOOK-004`, `BOOK-006`, `CUS-001`.
- Business rule IDs: `BR-COPY-002`, `BR-INV-007`, `BR-PAY-001`.
- Decision records: `PDR-002`, `PDR-003`, `PDR-005`, `PDR-007`, `PDR-010`, `PDR-012` (Proposed), `ADR-007`.
- Spec liên quan: [`BOOK-004-BOOK-006-pos-stock-lookup`](./BOOK-004-BOOK-006-pos-stock-lookup.md) (định nghĩa "bán được / thuê được").

## Actors and Permissions
- `CASHIER`, `ADMIN`: Quầy (Bán & Thuê, Phiếu thuê, Thu mua, Két tiền, Lịch sử).
- `INVENTORY_MANAGER`, `ADMIN`: Kho sách.
- Mọi vai trò: Tổng quan, Khách hàng (theo quyền hiện có), Của tôi.
- `ADMIN`: Quản trị (Việc cần duyệt, Nhân sự & lương, Báo cáo, Nhật ký, Cấu hình).
- Không thêm hoặc đổi mã quyền; màn hình vẫn bật/tắt theo `RBAC-002` hiện tại.

## Preconditions
- `PDR-012` được duyệt.
- Không có câu hỏi P0 mở trong vùng ảnh hưởng (đã kiểm tra `OPEN_QUESTIONS.md` ngày 2026-12-27).

---

## Đợt 1 — Quầy không chờ server ở chỗ không cần

### Main Flow — Bán
1. Nhân viên quét hoặc chọn bản ở ô quét. Lần quét đầu tạo hóa đơn nháp ngầm. Dòng xuất hiện ngay với nhãn "Đang giữ…", rồi chuyển sang bình thường khi server xác nhận.
2. Nhân viên chọn khách bằng ô tìm khách luôn hiện sẵn (không cần bấm "Chọn khách hàng" để mở). Tên, hạng và mức giảm hiện **ngay**; server được cập nhật ngầm.
3. Tổng tiền tự tính lại sau mỗi thay đổi giỏ (gọi quote ngầm, có debounce). Không còn nút "Tạo hóa đơn nháp", "Kiểm tra giá".
4. Một khối tổng duy nhất: Tạm tính, Giảm thành viên, **Cần thu**. Bỏ card "Xem trước hóa đơn".
5. Thanh toán như hiện tại.

### Main Flow — Thuê
1. Ô quét dùng được ngay khi chưa có khách. Bản quét được kiểm tra "thuê được" và đưa vào danh sách chờ với nhãn "Chưa giữ — chọn khách để giữ".
2. Nhân viên chọn khách → hệ thống tạo phiếu nháp và giữ tất cả bản trong một yêu cầu (`POST /api/rentals` nhận thêm `copyBarcodes[]`).
3. Bản thất bại hiện lỗi ngay tại dòng (đã bị lấy, vượt hạn mức hạng); các bản còn lại vào phiếu.
4. Đổi số ngày thuê: phí dự kiến cập nhật sau 300 ms ngừng nhập, giữ số cũ trong lúc chờ (không nhấp nháy, không khóa).
5. CCCD/địa chỉ (khi cọc > 1 triệu) nhập ngay trong khối thu cọc và gửi cùng lệnh thu cọc; không còn nút lưu riêng.

### Alternate and Error Flows — Đợt 1
- Đổi khách thất bại: trả lại khách cũ, báo lỗi ngay dưới ô khách, giỏ giữ nguyên.
- Quét thất bại: dòng "Đang giữ…" chuyển sang trạng thái lỗi kèm lý do và nút bỏ dòng; không ảnh hưởng các dòng khác.
- Mất mạng khi đang có dòng "Đang giữ…": nút thanh toán bị khóa cho tới khi mọi dòng được xác nhận.
- Quote lỗi: giữ tổng cũ, hiện "Chưa cập nhật được giá" kèm nút thử lại; nút thanh toán bị khóa.

### Acceptance Criteria — Đợt 1
1. **A1.1** Khi đang có hóa đơn nháp, bấm chọn một khách thì tên và hạng hiện trong ≤ 100 ms mà không chờ phản hồi PATCH; các nút khác vẫn bấm được trong lúc PATCH chạy.
2. **A1.2** Khi PATCH khách trả lỗi, khách hiển thị quay về giá trị trước và thông báo lỗi xuất hiện cạnh ô khách.
3. **A1.3** Đang có 1 dòng "Đang giữ…" thì vẫn quét tiếp được dòng khác; nút thanh toán bị khóa cho tới khi hết dòng đang giữ.
4. **A1.4** Không còn nút "Tạo hóa đơn nháp" và "Kiểm tra giá"; thêm hoặc bỏ dòng thì "Cần thu" tự cập nhật.
5. **A1.5** Trên màn Bán chỉ có **một** chỗ hiện số tiền cần thu.
6. **A1.6** Ở tab Thuê chưa chọn khách, quét bản thuê được thì bản vào danh sách chờ; quét bản không thuê được (ví dụ `SALE_ONLY`) thì báo lỗi ngay.
7. **A1.7** Chọn khách khi có 3 bản chờ, trong đó 1 bản vừa bị quầy khác giữ: phiếu được tạo với 2 bản, dòng thứ 3 hiện lỗi tại chỗ.
8. **A1.8** Gõ số ngày thuê 1→7 liên tục chỉ phát sinh tối đa 1 lần gọi xem trước sau khi ngừng gõ.
9. **A1.9** Thu cọc > 1 triệu gửi CCCD/địa chỉ trong cùng một lệnh; không có lệnh lưu danh tính riêng.

---

## Đợt 2 — Tổ chức lại menu và route

### Cấu trúc đích
| Nhóm | Màn | URL mới | URL cũ (redirect) |
| --- | --- | --- | --- |
| Tổng quan | Tổng quan | `/dashboard` | — |
| Quầy | Bán | `/pos/sale` | `/pos` |
| Quầy | Cho thuê | `/pos/rental` | — |
| Quầy | Phiếu thuê (gia hạn, trả) | `/pos/rentals` | — |
| Quầy | Thu mua | `/pos/buyback` | — |
| Quầy | Két tiền | `/pos/cash` | `/pos/shift` |
| Quầy | Lịch sử giao dịch | `/pos/history` | drawer "Hóa đơn bán", "Giao dịch thanh toán" |
| Kho sách | Danh mục | `/inventory/catalog/*` | `/catalog/*` |
| Kho sách | Nhập · Xuất · Kiểm kê · Cảnh báo · NCC | `/inventory/receipts`, `/inventory/stock-out`, `/inventory/counts`, `/inventory/alerts`, `/inventory/suppliers` | `/stock-receipts`, `/stock-out`, `/inventory-check`, `/stock-alerts`, `/suppliers` |
| Khách hàng | Danh sách, chi tiết | `/customers`, `/customers/:id/:tab?` | — |
| Của tôi | Lịch ca · Chấm công · Đơn từ · Phiếu lương | `/me/schedule`, `/me/attendance`, `/me/requests`, `/me/payslip` | `/hr/attendance/personal`, `/hr/payslip` |
| Quản trị | Việc cần duyệt | `/admin/approvals?type=` | `/approvals` |
| Quản trị | Nhân sự & lương | `/admin/hr/*` | `/hr/employees`, `/hr/shifts`, `/hr/attendance`, `/hr/payroll` |
| Quản trị | Báo cáo · Nhật ký · Cấu hình | `/admin/reports/*`, `/admin/audit/*`, `/admin/settings/*` | `/reports/*`, `/audit/*`, `/settings/*` |

- Trạng thái két luôn hiện trên header của nhóm Quầy dưới dạng badge: "Két mở · 08:00 · 1.250.000đ" hoặc "Chưa mở két" kèm nút mở.
- "Đối soát PayOS" chuyển vào Việc cần duyệt (loại "Thanh toán cần đối soát").
- Xóa route `/book-series` (đã tắt quyền cho mọi vai trò).

### Acceptance Criteria — Đợt 2
1. **A2.1** Mọi tab trong ứng dụng (Quầy, Phê duyệt, Chi tiết khách, Đơn từ, Cấu hình) gắn với URL; tải lại trang hoặc bấm back thì giữ đúng tab.
2. **A2.2** Mỗi URL cũ trong bảng trên chuyển hướng tới URL mới tương ứng, giữ nguyên query string.
3. **A2.3** Thu ngân thấy đúng 4 nhóm menu (Tổng quan, Quầy, Khách hàng, Của tôi); Thủ kho thấy Tổng quan, Kho sách, Khách hàng, Của tôi; Admin thấy thêm Quản trị. Ẩn hoặc hiện theo quyền như hiện tại.
4. **A2.4** Header của Quầy có tối đa 2 nút hành động (badge két và "Giao dịch mới").
5. **A2.5** Không còn chữ "Ca làm việc & Két tiền mặt"; màn két có tên "Két tiền", màn ca làm việc có tên "Chấm công" hoặc "Lịch ca".
6. **A2.6** Việc cần duyệt hiện mọi loại yêu cầu đang chờ (thu mua vượt hạn mức, phạt hư hỏng, điều chỉnh kho, xuất hủy, đảo hóa đơn, chênh lệch két, đơn từ nhân sự, điều chỉnh lương, đối soát PayOS) trong một danh sách sắp theo thời gian, lọc được theo loại; badge số lượng hiện trên menu.
7. **A2.7** Từ Việc cần duyệt, Admin duyệt hoặc từ chối được mà không rời danh sách (drawer chi tiết); chọn nhiều rồi duyệt hàng loạt áp dụng cho loại rủi ro thấp: đơn từ nhân sự, điều chỉnh kho không đổi giá trị tiền.

---

## Đợt 3 — Gộp luồng bị chia nhỏ

### Acceptance Criteria — Đợt 3
1. **A3.1 Số lượng theo ấn bản** — Giỏ bán và phiếu thuê gộp các dòng cùng ấn bản thành một nhóm "Tên · Tập × N", hiện tổng tiền nhóm. Mở nhóm ra thấy từng `CopyBarcode`.
2. **A3.2** Nút "+" của nhóm mở danh sách bản còn giao dịch được **chỉ của ấn bản đó** (dùng `GET /api/editions/{id}/availability?channel=`); chọn hoặc quét một bản thì thêm vào. Hết bản thì nút "+" bị khóa kèm chữ "Hết bản".
3. **A3.3** Nút "−" bỏ bản thêm gần nhất của nhóm; không bao giờ có chuyện hệ thống tự chọn bản.
4. **A3.4 Phiếu thuê** — Một màn tra phiếu (theo mã phiếu, SĐT hoặc `CopyBarcode` đang thuê), kết quả có hai hành động "Gia hạn" và "Trả sách" trên cùng phiếu; bỏ hai tab riêng.
5. **A3.5 Tạo khách tại quầy** — Ô tìm khách có dòng "+ Tạo khách «<từ khóa>»" khi không tìm thấy; form ngắn (họ tên, SĐT) tạo xong thì khách được chọn luôn vào giao dịch đang làm.
6. **A3.6 Kiểm kê một luồng** — Trang Kiểm kê chỉ còn luồng phiên: mở phiên → quét → đóng phiên → tự tạo đề nghị. "Lập đề nghị điều chỉnh" cho một bản lẻ chuyển sang trang chi tiết bản sách.
7. **A3.7 Nhập kho** — Hoàn tất phiếu nhập thì tự kích hoạt các bản đã có đủ giá bán (và giá thuê nếu kênh cho thuê); bản thiếu giá vào danh sách "Cần định giá" hiện trên Tổng quan của Thủ kho.
8. **A3.8 Danh mục** — Trang Đầu sách hiện các ấn bản dạng mở rộng tại chỗ, kèm "Bán được / Thuê được" và danh sách bản; tới một bản sách từ danh sách đầu sách không quá 2 lần bấm. Ô tìm toàn cục ở header nhận `CopyBarcode`, ISBN hoặc tên.

---

## Đợt 4 — Câu chữ, nhãn và hoàn thiện

### Quy tắc câu chữ
- Thông báo (toast, banner, phụ đề) tối đa **1 dòng / khoảng 80 ký tự**. Nói **kết quả**, không nói cơ chế. Không lặp lại điều nhãn đã nói.
- Không hiện mã kỹ thuật cho người dùng: `DRAFT`, `PAID`, `SOLD`, `AVAILABLE`, `PENDING_DEPOSIT`, "Backend", "request", "SoD", "checksum"… Dùng nhãn tiếng Việt từ một bảng nhãn trạng thái dùng chung.
- Tiêu đề viết hoa kiểu câu, ≤ 4 từ: "Phiếu nhập", "Phiếu xuất", "Cảnh báo tồn", "Kiểm kê".

### Acceptance Criteria — Đợt 4
1. **A4.1** Không còn chuỗi hiển thị nào dài hơn 100 ký tự trong `src/features/**` (trừ nội dung in hóa đơn); số chuỗi dài từ 75 ký tự giảm từ 83 xuống ≤ 15.
2. **A4.2** Không còn mã enum tiếng Anh hiển thị trong giao diện; có test quét JSX/template string chặn các mã trong danh sách cấm.
3. **A4.3** Không còn `text-[10px]` hoặc nhỏ hơn (sàn 11px theo DESIGN.md).
4. **A4.4** Số tiền dùng màu ink và chữ đậm; indigo chỉ dùng cho hành động chính, focus và vị trí hiện tại. Bỏ gradient ở Sidebar.
5. **A4.5** Phím tắt ở Quầy: `F2` focus ô quét, `F4` focus ô khách, `F9` thanh toán khi hợp lệ, `Esc` đóng dropdown hoặc dialog; có danh sách phím tắt mở bằng `?`.
6. **A4.6** Các phần dùng chung được tách thành component một nguồn: `CustomerPicker`, `CartLineGroup`, `CheckoutSummary`, `CopyPicker`. Bán, Thuê, Thu mua dùng cùng component; không panel nào vượt 400 dòng.

---

## Data and State Changes
- `POST /api/rentals`: thêm trường tùy chọn `copyBarcodes: string[]` (tối đa theo hạn mức hạng); trả về phiếu cùng danh sách `rejectedLines[] { copyBarcode, reason }`. Giao dịch nguyên tử cho phần được nhận; audit như thêm dòng hiện tại.
- `POST /api/rentals/{id}/complete`: thêm `nationalId?`, `address?` khi cọc cần định danh (thay cho lệnh cập nhật khách riêng).
- `GET /api/approvals/inbox?type=&status=&page=`: danh sách hợp nhất `{ type, sourceId, referenceCode, title, amount?, requestedBy, requestedAt, status }`, chỉ đọc; duyệt hoặc từ chối vẫn gọi endpoint gốc của từng loại.
- `POST /api/stock-receipts/{id}/complete`: tự kích hoạt bản đủ giá; trả về `activatedCount`, `needsPricingCount`.
- Không đổi schema các bảng hiện có, ngoại trừ chỗ cần thiết cho inbox (có thể là view hoặc truy vấn hợp nhất, không cần bảng mới).

## Non-functional Requirements
- Thao tác lạc quan phải có trạng thái hiển thị rõ (đang giữ / lỗi) và không cho thanh toán khi còn dòng chưa xác nhận: an toàn tiền và kho quan trọng hơn tốc độ.
- Redirect route cũ được giữ tối thiểu 2 bản phát hành.
- Kiểm tra ở 390/768/1440 px; bàn phím dùng được toàn bộ; chữ ≥ 11px; vùng chạm ≥ 44 px.
- Chạy lại `/impeccable critique` sau mỗi đợt; ghi điểm vào `todo.md`.

## Open Questions
- **P1 — hạn mức thuê khi chưa có khách:** khi quét trước, chưa biết hạn mức hạng. Đề xuất: không chặn lúc quét; báo vượt hạn mức theo từng dòng khi chọn khách (A1.7). Cần xác nhận.
- **P2 — duyệt hàng loạt:** danh sách loại được phép duyệt hàng loạt (A2.7) cần Admin xác nhận.
- **P2 — đường dẫn tiếng Việt hay tiếng Anh:** spec dùng tiếng Anh (`/inventory/...`) cho thống nhất với code hiện có; đổi được nếu muốn.
