# Kịch bản demo — Đợt 2 phần B và Đợt 3

Spec: [`UX-2026-12-27-counter-ia-overhaul`](../specs/UX-2026-12-27-counter-ia-overhaul.md) (A2.6–A2.7, A3.1–A3.8).

## 0. Chuẩn bị

1. **Khởi động lại backend** (có API mới `/api/approvals/inbox` và dòng thuê trả thêm `editionId`), chạy frontend.
2. Tài khoản **Admin**, **Thu ngân**, **Quản lý kho**; Thu ngân mở két.
3. Tạo sẵn vài yêu cầu chờ duyệt để có dữ liệu: một đơn nghỉ phép (Thu ngân → *Của tôi › Đơn từ*), một đề nghị điều chỉnh kho (Quản lý kho → chi tiết một bản sách → *Lập đề nghị điều chỉnh*), một ca két đóng có chênh lệch.
4. Một ấn bản có ít nhất 3 bản *Bán và cho thuê* còn khả dụng (ví dụ `BC-000010`, `BC-000011`, `BC-000012`).

---

## 1. Hộp "Việc cần duyệt" (A2.6)

**Thao tác:** Admin → menu **Quản trị › Việc cần duyệt** (tab **Tất cả** mở sẵn).

**Kết quả**
- Một danh sách gồm mọi loại yêu cầu đang chờ, mới nhất lên đầu: cột Loại, Yêu cầu, Số tiền, Người gửi, Gửi lúc, Trạng thái.
- Tab **Tất cả** có số đếm tổng (kể cả đơn từ nhân sự).
- Ô **Loại yêu cầu** lọc riêng từng loại (Thu mua, Phạt hư hỏng, Điều chỉnh kho, Đảo / xuất hủy, Chênh lệch két, Điều chỉnh két, Đơn từ).

## 2. Xem lại yêu cầu đã duyệt — lỗi bạn báo (A2.6)

**Thao tác**
1. Ở tab **Tất cả**, bấm **Xem & duyệt** một đề nghị điều chỉnh kho → duyệt trong drawer.
2. Đổi ô **Trạng thái** sang **Đã duyệt**, rồi **Từ chối**, rồi **Tất cả trạng thái**.

**Kết quả**
- Sau khi duyệt, yêu cầu biến khỏi danh sách "Chờ duyệt" nhưng **xuất hiện ở "Đã duyệt"**, kèm tên người duyệt và thời điểm. Bấm **Xem** vẫn mở lại được chi tiết.
- "Tất cả trạng thái" hiện cả chờ, đã duyệt, từ chối, đã hủy.

## 3. Tab Ca két & Chênh lệch có lọc trạng thái

**Thao tác:** tab **Ca két & Chênh lệch**; duyệt một chênh lệch; đổi bộ lọc ở góc phải mỗi thẻ.

**Kết quả**
- Thẻ *Phê duyệt chênh lệch ca két*: lọc **Chờ duyệt / Đã đóng ca**; ca đã xử lý hiện nhãn "Đã duyệt chênh lệch · tên Admin" hoặc "Từ chối chênh lệch".
- Thẻ *Phê duyệt điều chỉnh két*: lọc **Chờ duyệt / Đã duyệt / Từ chối / Tất cả**.

## 4. Mở đúng màn duyệt từ hộp chung

**Thao tác:** ở tab **Tất cả**, bấm **Xem** lần lượt trên từng loại.

**Kết quả**
- Thu mua, phạt hư hỏng, điều chỉnh kho, đảo/xuất hủy, chênh lệch két, điều chỉnh két: mở **đúng drawer duyệt** như ở tab riêng.
- Đơn từ: chuyển sang trang **Đơn từ** ở tab *Đơn cần duyệt*.

## 5. Duyệt hàng loạt (A2.7)

**Thao tác**
1. Lọc Trạng thái = Chờ duyệt. Tick ô chọn ở 2–3 dòng **Đơn từ** / **Điều chỉnh kho** (các loại khác không có ô chọn).
2. Bấm **Duyệt N mục** → nhập ghi chú → **Duyệt N mục**.

**Kết quả**
- Hộp xác nhận ghi rõ chỉ áp dụng cho đơn từ và điều chỉnh kho; nút bị khóa nếu xóa trắng ghi chú.
- Sau khi chạy: thông báo "Đã duyệt N mục"; mục nào lỗi được liệt kê kèm lý do, các mục khác vẫn được duyệt.

## 6. Phiếu nhập / xuất gần đây lọc được (rà bộ lọc)

**Thao tác:** Quản lý kho → **Nhập kho** → mở danh sách phiếu nhập; **Xuất kho** → mở danh sách phiếu xuất.

**Kết quả:** cả hai có ô **Tìm phiếu** và ô **Trạng thái** (nhập: Bản nháp, Chờ duyệt, Hoàn tất, Đã hủy; xuất: Chờ duyệt, Đã duyệt, Đã xuất kho, Từ chối, Đã hủy). Đổi bộ lọc thì về trang 1.

## 7. Gộp số lượng × N trong hóa đơn (A3.1)

**Thao tác:** tab **Bán hàng**, quét `BC-000010` rồi `BC-000011` (cùng ấn bản).

**Kết quả**
- Chỉ còn **một dòng** "Tên sách, Tập **× 2**"; bên dưới là 2 thẻ mã `BC-000010`, `BC-000011`, mỗi thẻ có nút × để bỏ riêng.
- Cột Thành tiền là tổng của 2 bản. Không có ô gõ số lượng: mỗi cuốn là một bản vật lý cụ thể.

## 8. "+ Thêm cuốn", "Hết bản" và nút "−" (A3.2, A3.3)

**Thao tác**
1. Bấm **+ Thêm cuốn** ở dòng vừa gộp.
2. Quét `BC-000012` vào ô **Quét cuốn đang cầm** (hoặc bấm vào mã trong danh sách bên dưới).
3. Bấm **Đóng** (hoặc Esc), rồi bấm nút **−**.

**Kết quả**
- Bước 1: khung chọn hiện ngay dưới dòng, **tự cuộn tới và con trỏ nằm sẵn trong ô quét**; bên dưới là các bản còn bán được của đúng ấn bản (mã, kệ, Grade, giá).
- Bước 2: dòng thành × 3, mã vừa thêm biến khỏi danh sách; khung vẫn mở để quét tiếp cuốn khác.
- Khi ấn bản không còn bản nào, nút đổi thành **Hết bản** và bị khóa; nếu khung đang mở thì chỉ còn dòng "Hết bản để bán." (hoặc "Hết bản để thuê.").
- Bước 3: nút **−** (chỉ hiện khi có từ 2 cuốn) bỏ cuốn thêm gần nhất; nút "Hết bản" trở lại "Thêm cuốn" nếu có bản được trả về kho.
- Tab **Cho thuê** (đã có phiếu nháp, backend đã khởi động lại) hoạt động tương tự, danh sách chỉ gồm bản thuê được.

## 9. Màn "Phiếu thuê": tra một lần, trả hoặc gia hạn (A3.4)

**Thao tác**
1. Menu **Quầy › Phiếu thuê (trả, gia hạn)** (hoặc gõ `/pos/return` — tự chuyển về đây).
2. Quét một `CopyBarcode` đang được thuê (hoặc nhập SĐT khách).
3. Ở thanh trên cùng, chuyển giữa **Trả sách** và **Gia hạn**.

**Kết quả**
- Nếu chỉ có 1 phiếu khớp: mở phiếu luôn; nhiều phiếu thì chọn trong danh sách.
- Cùng một phiếu, bấm Trả sách → màn kiểm định & quyết toán; bấm Gia hạn → màn gia hạn. Không phải tra lại phiếu.
- Gia hạn hoặc quyết toán xong → về màn tìm phiếu. **Chọn phiếu khác** để đổi phiếu.
- F5 giữ đúng việc đang làm (`?action=return` / `renew`).

## 10. Tạo khách ngay tại quầy (A3.5)

**Thao tác**
1. Tab **Bán hàng**, ô **Đổi khách**, gõ một SĐT chưa có, ví dụ `0909123456`.
2. Bấm (hoặc ↓ rồi Enter) dòng **Tạo khách "0909123456"**.
3. Nhập họ tên → **Tạo và chọn**.

**Kết quả**
- Form ngắn hiện ngay dưới ô tìm, SĐT đã điền sẵn (nếu gõ tên thì tên được điền sẵn).
- Tạo xong: khách được gắn luôn vào hóa đơn đang làm. SĐT trùng → báo lỗi ngay trong form.

## 11. Hoàn tất nhập kho là mở bán luôn (A3.7)

**Thao tác:** Quản lý kho → **Nhập kho** → lập phiếu, nhập đủ giá → **Hoàn tất nhập kho & mở bán**.

**Kết quả:** thông báo "Đã hoàn tất NK-…, N bản sẵn sàng bán và thuê."; các bản mới ở trạng thái Khả dụng ngay — Thu ngân quét bán được liền, không còn bước "Xác nhận giá bán" thứ hai.

## 12. Kiểm kê một luồng; đề nghị lẻ ở trang bản sách (A3.6)

**Thao tác**
1. Quản lý kho → **Kiểm kê**.
2. Mở một bản sách bất kỳ (*Quản lý sách* → đầu sách → ấn bản → bản).

**Kết quả**
- Trang Kiểm kê: không còn nút "Lập đề nghị điều chỉnh" trên header và trong bảng; bảng vẫn dùng để **chọn bản** đưa vào một phiên kiểm kê.
- Trang chi tiết bản sách có nút **Lập đề nghị điều chỉnh** (ẩn với bản đã bán/đang thuê/đã thanh lý); gửi xong đề nghị xuất hiện trong Việc cần duyệt của Admin.

## 13. Tới bản sách nhanh hơn (A3.8)

**Thao tác**
1. **Quản lý sách › Đầu sách** → mở một đầu sách → ở một ấn bản bấm **Xem bản sách**.
2. Gõ vào ô tìm trên header (màn hình ≥ 768 px): một `CopyBarcode`, rồi một ISBN, rồi một phần tên sách — mỗi lần nhấn Enter.

**Kết quả**
- Bước 1: ngay trong thẻ ấn bản hiện "Bán được X, thuê được Y trên N bản." và 10 bản đầu; bấm một mã là sang chi tiết bản (2 lần bấm từ danh sách đầu sách).
- Bước 2: CopyBarcode → mở thẳng bản sách; ISBN có đúng 1 ấn bản → mở ấn bản; còn lại → danh sách đầu sách đã lọc theo từ khóa.
