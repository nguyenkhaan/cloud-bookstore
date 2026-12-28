# Spec: BOOK-004 / BOOK-006 — Chọn bản sách khả dụng ngay trong ô quét POS

## Status
Accepted — người phụ trách sản phẩm duyệt ngày 2026-12-27. Bản đầu có khu "Tra cứu tồn kho" riêng dưới ô quét; cùng ngày được thay bằng dropdown gợi ý ngay trong ô "Quét CopyBarcode bản sách" theo yêu cầu UI/UX của người phụ trách. Phần sửa số đếm ở trang Ấn bản giữ nguyên.

## Objective
Nhân viên quầy (`CASHIER`, `ADMIN`) đang bán hoặc cho thuê cần biết ngay **bản vật lý nào còn giao dịch được**, **ở kệ nào**, và **ấn bản đó còn bao nhiêu bản** cho kênh đang làm, mà không rời ô quét. Trước đây POS chỉ nhận đúng `CopyBarcode` gõ đủ; trang Ấn bản chỉ đếm bản sẵn sàng trong trang hiện tại (tối đa 20 bản) nên sai với ấn bản lớn; trang Cảnh báo tồn kho có số liệu nhưng nhân viên quầy không được vào và trang đó chứa nhà cung cấp/gợi ý nhập không thuộc phạm vi quầy.

## References
- Feature IDs: `BOOK-004` (tìm theo CopyBarcode, ISBN, tên, tập, tác giả), `BOOK-006` (ISBN chọn ấn bản; `CopyBarcode` cho bán/thuê), `BOOK-007` (kênh Bán/Thuê), `SALE-001`, `SALE-002`, `RENT-001`, `RENT-002`.
- Business rule IDs: `BR-GEN-004`, `BR-COPY-002`, `BR-INV-007`.
- Decision records: `PDR-005` (ISBN không định danh bản vật lý), `PDR-007` (kênh Bán/Thuê), `ADR-007` (RBAC động).

## Actors and Permissions
| Endpoint | Mã quyền RBAC | ADMIN | CASHIER | INVENTORY_MANAGER |
| --- | --- | :---: | :---: | :---: |
| `GET /api/editions/available-copies` | `Editions.SearchAvailableCopies` | ✔ | ✔ | ✔ |
| `GET /api/editions/{id}/availability` | `Editions.GetEditionAvailability` | ✔ | ✔ | ✔ |

- Hai endpoint chỉ đọc, khai báo `[Permission("ADMIN,INVENTORY_MANAGER,CASHIER")]`; Admin có thể tắt cho từng vai trò trong ma trận phân quyền.
- Không mở `GET /api/editions/stock-alerts` cho `CASHIER`. Response mới **không** chứa nhà cung cấp, ngưỡng tồn hay giá vốn.
- Dropdown gợi ý chỉ bật khi người dùng có `Editions.SearchAvailableCopies`; không có quyền thì ô quét hoạt động như cũ (chỉ nhận mã đầy đủ + Enter).

## Preconditions
- Người dùng đã đăng nhập. Việc thêm bản vào hóa đơn/phiếu vẫn áp dụng đủ điều kiện của `SALE-001`/`RENT-001` (ca két đang mở, phiếu thuê nháp đã có khách…).

## Định nghĩa "giao dịch được"
Một bản sách vật lý (`BookCopy`) được tính là:
- **Bán được** khi: `Status = AVAILABLE`, `Availability ∈ {BOTH, SALE_ONLY}`, `SellingPrice > 0`, và không bị giữ.
- **Thuê được** khi: `Status = AVAILABLE`, `Availability ∈ {BOTH, RENTAL_ONLY}`, `SellingPrice > 0` (cơ sở cọc 100%), `RentalRate > 0`, và không bị giữ.
- **Bị giữ** khi đang nằm trên dòng hóa đơn `SaleInvoiceLine.Status = ACTIVE` hoặc dòng thuê `RentalLine.Status ∈ {PENDING_DEPOSIT, RENTING}` (ví dụ đã quét vào giỏ nháp ở quầy khác). Bản bị giữ vẫn `AVAILABLE` nhưng POS từ chối khi quét, nên không được tính và không được gợi ý.
- Bản cho phép cả hai kênh được tính cho **cả** "bán được" và "thuê được" (giống `BR-INV-006`).

Định nghĩa trùng với điều kiện POS kiểm tra khi quét, nên mọi bản được gợi ý đều thêm được tại thời điểm tra cứu (trừ khi bị quầy khác lấy trước).

## Main Flow
### A. Dropdown trong ô quét (tab Bán, tab Thuê ở `/pos`)
1. Nhân viên gõ vào ô **"Quét CopyBarcode bản sách"** một phần `CopyBarcode`, tên sách, tác giả, tên tập hoặc ISBN (Barcode ISBN chỉ dùng để tìm ấn bản; thứ được chọn luôn là một `CopyBarcode`).
2. Khi có từ 2 ký tự và ngừng gõ ~250 ms, hệ thống gọi `GET /api/editions/available-copies?search=…&channel=SALE|RENTAL&limit=8` và mở dropdown ngay dưới ô.
3. Mỗi dòng gợi ý: `CopyBarcode`; tên đầu sách · tập · thông tin ấn bản; kệ · Grade · giá bán (tab Thuê thêm đơn giá thuê/ngày); nhãn **"Còn N bản bán/thuê được"** = số bản giao dịch được của **cả ấn bản** cho kênh hiện tại.
4. Bản có `CopyBarcode` bắt đầu bằng từ khóa xếp đầu, sau đó theo tên đầu sách, tập, `CopyBarcode`.
5. Nhân viên bấm một dòng, hoặc dùng ↑/↓ rồi Enter → POS gửi `CopyBarcode` đó qua đúng luồng quét hiện có (`POST /api/sales/{id}/lines` hoặc `POST /api/rentals/{id}/lines`). Không có đường thêm sách nào khác.
6. Thêm thành công: ô được xóa, dropdown đóng, cache gợi ý/số đếm bị làm mới nên lần gõ sau không còn bản vừa thêm.
7. Máy quét vẫn dùng như cũ: quét mã đầy đủ + Enter (khi không có dòng nào đang được chọn bằng phím mũi tên) gửi thẳng mã đã quét.

### B. Trang Ấn bản (`/catalog/editions/:editionId`)
1. Tiêu đề bảng "Bản sách vật lý" hiển thị **"Bán được X · Thuê được Y / N bản"**; X, Y lấy từ `GET /api/editions/{id}/availability` (toàn ấn bản, không phụ thuộc trang), N là tổng số bản của ấn bản.

## Alternate and Error Flows
- Dưới 2 ký tự: không gọi API, không mở dropdown.
- Không có bản khớp: dropdown hiện "Không có bản nào bán/thuê được khớp “…”".
- Lỗi mạng/API khi gợi ý: dropdown hiện thông báo lỗi (`role="alert"`); vẫn có thể nhập mã đầy đủ + Enter.
- Escape hoặc rời khỏi ô: đóng dropdown, giữ nguyên chữ đã gõ.
- Tab Thuê chưa có phiếu nháp: ô quét bị vô hiệu như trước, không có gợi ý.
- Tab Bán khi hóa đơn không còn `DRAFT`: ô quét bị vô hiệu, không có gợi ý.
- Bản bị quầy khác lấy giữa lúc gợi ý và lúc chọn: API quét trả lỗi như hiện tại, hiển thị dưới ô quét; danh sách gợi ý được làm mới.
- `channel` không hợp lệ: `400`. `GET /api/editions/{id}/availability` với id không tồn tại: `404`.

## Data and State Changes
- Hai endpoint chỉ đọc: không thay đổi dữ liệu, không ghi audit.
- `GET /api/editions/available-copies` — query: `search` (≥ 2 ký tự, ít hơn trả mảng rỗng), `channel?` (`SALE` | `RENTAL`; bỏ trống = bán **hoặc** thuê được), `limit` (mặc định 8, tối đa 20). Trả mảng `AvailableCopySearchItemResponse`:
  `copyId, copyBarcode, shelfCode, conditionGrade, availability, sellingPrice, rentalRate, canSell, canRent, editionId, titleName, volumeLabel, editionStatement, isbn, editionAvailableForSale, editionAvailableForRental`.
  - So khớp không phân biệt hoa thường với `CopyBarcode`, tên đầu sách, tên tập, tác giả; và với ISBN sau khi bỏ `-`/khoảng trắng.
- `GET /api/editions/{id}/availability` — query `channel?`. Trả `EditionAvailabilityDetailResponse`: thông tin ấn bản, `availableForSale`, `availableForRental`, và `copies[]` (`copyId, copyBarcode, shelfCode, conditionGrade, availability, sellingPrice, rentalRate, canSell, canRent`) lọc theo kênh, sắp theo kệ rồi `CopyBarcode`.

## Acceptance Criteria
1. **Đếm theo kênh** — Given ấn bản có 1 bản `BOTH`, 1 `SALE_ONLY`, 1 `RENTAL_ONLY` đều `AVAILABLE` và đủ giá, Then số bán được = 2 và thuê được = 2.
2. **Loại trạng thái khác** — Bản `RENTED`, `SOLD`, `INVENTORY_LOCKED`, `DAMAGED` không được tính, không được gợi ý.
3. **Loại bản bị giữ** — Bản `AVAILABLE` đang ở dòng hóa đơn `ACTIVE` hoặc dòng thuê `PENDING_DEPOSIT` không được tính, không được gợi ý; dòng hóa đơn `REVERSED` không giữ bản.
4. **Thiếu giá** — `SellingPrice` rỗng: không tính cho kênh nào. Có `SellingPrice` nhưng thiếu `RentalRate`: chỉ "bán được".
5. **Tìm theo mã, tên, ISBN** — `search=bc-re` trả các bản có `CopyBarcode` chứa `BC-RE`, bản bắt đầu bằng từ khóa đứng đầu; `search=9786042123456` khớp ISBN `978-604-2-12345-6`; tìm được theo tác giả và tên tập.
6. **Lọc kênh** — `channel=RENTAL` không trả bản `SALE_ONLY`; `channel=SALE` không trả bản `RENTAL_ONLY`.
7. **Giới hạn** — `limit=2` trả tối đa 2 bản; `search` 1 ký tự trả rỗng.
8. **Quyền** — `CASHIER` gọi được hai endpoint theo mặc định; Admin tắt `Editions.SearchAvailableCopies` cho `CASHIER` thì nhận `403` và ô quét không còn dropdown.
9. **POS chọn bản** — Given hóa đơn nháp, When gõ một phần mã rồi bấm (hoặc ↓ + Enter) một dòng, Then hóa đơn có dòng mới đúng `CopyBarcode` đó; gõ lại cùng từ khóa thì bản đó không còn trong dropdown và nhãn "Còn N bản" giảm 1.
10. **Máy quét không đổi** — Quét mã đầy đủ + Enter vẫn thêm bản như trước; tab Trả sách và Gia hạn không có dropdown.
11. **Trang Ấn bản** — Ấn bản có nhiều hơn 20 bản bán được: tiêu đề bảng hiển thị đúng tổng ở mọi trang.
12. **Không lộ dữ liệu kho** — Response không có trường nhà cung cấp, ngưỡng tồn, giá vốn.

## Non-functional Requirements
- Gợi ý dùng một truy vấn có giới hạn `limit` và một truy vấn đếm theo các ấn bản xuất hiện trong kết quả; không tải toàn bộ bản sách vào bộ nhớ. Đã kiểm chứng trên PostgreSQL 17.
- Ô quét là combobox ARIA (`role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`; dropdown `role="listbox"`/`option`); dùng được hoàn toàn bằng bàn phím; mỗi dòng cao tối thiểu 44 px; mã dài tự xuống dòng, không cuộn ngang ở 390/768/1440 px.

## Open Questions
- Không có câu hỏi P0. P2: có thể hiển thị thêm số bản đang cho thuê và ngày trả dự kiến gần nhất để nhân viên hẹn khách.
