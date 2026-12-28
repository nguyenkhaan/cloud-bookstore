# Kịch bản demo — Chọn bản sách khả dụng ngay trong ô quét POS

Tính năng: [`BOOK-004` / `BOOK-006` — spec](../specs/BOOK-004-BOOK-006-pos-stock-lookup.md).

Mỗi mục bên dưới là một kịch bản độc lập: **chuẩn bị**, **thao tác**, và **kết quả cần thấy**. Nên làm theo thứ tự vì kịch bản sau dùng lại dữ liệu của kịch bản trước.

---

## 0. Chuẩn bị chung (làm một lần)

1. **Khởi động lại backend** để nạp 2 endpoint mới (backend đang chạy từ trước chưa có):
   ```bash
   dotnet run --project app/backend
   ```
   Kiểm tra: mở `http://localhost:4000/openapi/v1.json` và tìm thấy `/api/editions/available-copies`.
2. Chạy frontend: `cd app/frontend && bun run dev`, mở `http://localhost:5173`.
3. Chuẩn bị 3 tài khoản: **Admin**, **Thu ngân** (Nhân viên) và **Quản lý kho**.
4. Chọn **một ấn bản để demo** (ví dụ "Thám tử lừng danh Conan — Tập 10"). Ấn bản này cần có ít nhất:
   - 2 bản trạng thái *Khả dụng*, kênh **Bán và cho thuê**, có giá bán và giá thuê;
   - 1 bản kênh **Chỉ bán**;
   - 1 bản kênh **Chỉ cho thuê**.

   Nếu chưa đủ: đăng nhập **Quản lý kho** → *Quản lý sách → Đầu sách* → mở đầu sách → mở ấn bản → mở từng bản sách → **Chỉnh sửa** → đổi **Kênh sử dụng** (*Bán và cho thuê* / *Chỉ bán* / *Chỉ cho thuê*), nhập **Lý do thay đổi** rồi lưu.
5. Ghi lại các `CopyBarcode` của ấn bản này (xem ở bảng "Bản sách vật lý" trên trang ấn bản). Trong tài liệu này giả sử là:

   | CopyBarcode | Kênh | Kệ |
   | --- | --- | --- |
   | `BC-000010` | Bán và cho thuê | A1 |
   | `BC-000011` | Bán và cho thuê | A1 |
   | `BC-000012` | Chỉ bán | A2 |
   | `BC-000013` | Chỉ cho thuê | A2 |

   → Kỳ vọng ban đầu: **Bán được 3** (010, 011, 012), **Thuê được 3** (010, 011, 013).
6. Đăng nhập **Thu ngân** → *Quầy giao dịch* → nút **Mở ca két** → nhập *Tiền đầu ca* → **Mở ca** (bán hàng cần ca két đang mở).

---

## 1. Trang Ấn bản hiển thị đúng tổng số bán được / thuê được

**Mục tiêu:** con số không còn chỉ đếm trong trang hiện tại.

**Thao tác**
1. Đăng nhập **Thu ngân** (hoặc bất kỳ vai trò nào).
2. Vào *Quản lý sách → Đầu sách* → mở đầu sách demo → mở ấn bản demo.
3. Nhìn tiêu đề bảng **"Bản sách vật lý"**.

**Kết quả cần thấy**
- Dòng bên phải tiêu đề: **"Bán được 3 · Thuê được 3 / N bản"** (N là tổng số bản của ấn bản, kể cả đã bán/đang thuê).
- Nếu ấn bản có hơn 20 bản, chuyển sang trang 2 của bảng: hai con số **không đổi** (trước đây chỉ đếm bản trên trang đang xem).

---

## 2. Gõ một phần mã bản sách → dropdown → bấm chọn để bán

**Mục tiêu:** kịch bản chính, thay việc phải gõ đúng toàn bộ mã.

**Thao tác**
1. **Thu ngân** → `http://localhost:5173/pos` → tab **Bán hàng**.
2. Bấm vào ô **"Quét CopyBarcode bản sách"**, gõ `00001` (một phần mã).
3. Chờ khoảng nửa giây.

**Kết quả cần thấy**
- Dropdown mở ngay dưới ô, mỗi dòng có:
  - `CopyBarcode` in đậm (ví dụ `BC-000010`);
  - tên sách · tập · thông tin ấn bản;
  - *Kệ A1 · Grade A · 30.000đ*;
  - nhãn xanh **"Còn 3 bản bán được"**.
- **Không** có `BC-000013` (bản *Chỉ cho thuê*).

**Thao tác tiếp**

4. Bấm vào dòng `BC-000010`.

**Kết quả cần thấy**
- Dòng `BC-000010` xuất hiện trong bảng giỏ hàng, ô quét được xóa trắng, dropdown đóng.

---

## 3. Bản vừa thêm biến khỏi gợi ý và số còn lại giảm

**Mục tiêu:** số đếm phản ánh đúng bản đang bị giữ trong giỏ.

**Thao tác** (ngay sau kịch bản 2)
1. Gõ lại `00001` vào ô quét.

**Kết quả cần thấy**
- `BC-000010` **không còn** trong dropdown.
- Các dòng của cùng ấn bản giờ ghi **"Còn 2 bản bán được"**.
- Quay lại trang Ấn bản (kịch bản 1) và tải lại: **"Bán được 2 · Thuê được 2"**, vì `BC-000010` đang nằm trong hóa đơn nháp nên tạm thời không bán/thuê được ở quầy khác.

---

## 4. Tìm theo tên sách hoặc ISBN

**Mục tiêu:** không nhớ mã vẫn tìm được bản.

**Thao tác**
1. Tab **Bán hàng**, xóa ô quét, gõ `conan` (hoặc tên tác giả, hoặc `tập 10`).
2. Xóa, rồi gõ ISBN của ấn bản **có hoặc không có dấu gạch**, ví dụ `9786042123456` hoặc `978-604-2-12345-6`.

**Kết quả cần thấy**
- Cả hai cách đều hiện các bản còn bán được của ấn bản đó.
- Thứ được chọn vẫn là **một `CopyBarcode` cụ thể** (ISBN chỉ dùng để tìm ấn bản, không dùng để bán).

---

## 5. Chọn bằng bàn phím (↑ / ↓ / Enter / Esc)

**Mục tiêu:** thao tác nhanh không cần chuột.

**Thao tác**
1. Gõ `conan` vào ô quét để mở dropdown.
2. Nhấn **↓** hai lần: dòng thứ 2 được tô nền tím nhạt.
3. Nhấn **Enter**.
4. Gõ `conan` lần nữa, nhấn **Esc**.

**Kết quả cần thấy**
- Bước 3: bản ở dòng đang tô được thêm vào giỏ.
- Bước 4: dropdown đóng, chữ đã gõ vẫn còn trong ô.

---

## 6. Máy quét vẫn hoạt động như cũ

**Mục tiêu:** dropdown không cản trở quét mã vạch.

**Thao tác**
1. Tab **Bán hàng**, quét (hoặc gõ đầy đủ) `BC-000012` rồi nhấn **Enter** ngay, không chọn dòng nào bằng phím mũi tên.

**Kết quả cần thấy**
- `BC-000012` được thêm vào giỏ như trước đây.

---

## 7. Tab Cho thuê chỉ gợi ý bản thuê được

**Mục tiêu:** đếm và lọc theo kênh (PDR-007).

**Chuẩn bị:** để kịch bản rõ ràng, hủy hóa đơn nháp ở tab Bán hàng (nút hủy hóa đơn) để giải phóng các bản đã giữ ở kịch bản 2–6.

**Thao tác**
1. Tab **Cho thuê** → chọn một khách hàng → **Lập phiếu** (ô quét chỉ mở khi đã có phiếu nháp).
2. Gõ `00001` vào ô **"Quét CopyBarcode bản sách"**.

**Kết quả cần thấy**
- Dropdown có `BC-000010`, `BC-000011`, `BC-000013`; **không có** `BC-000012` (bản *Chỉ bán*).
- Mỗi dòng có thêm *"thuê 3.000đ/ngày"* và nhãn **"Còn 3 bản thuê được"**.
- Bấm một dòng → bản đó vào phiếu thuê nháp.

---

## 8. Bản đang nằm trong giỏ ở quầy khác không được gợi ý

**Mục tiêu:** hai quầy không chọn trùng một cuốn.

**Thao tác**
1. Mở **2 trình duyệt** (hoặc một cửa sổ ẩn danh), đăng nhập 2 tài khoản Thu ngân (hoặc Thu ngân và Admin).
2. Quầy 1: tab **Bán hàng**, thêm `BC-000011` vào giỏ (không thanh toán).
3. Quầy 2: tab **Bán hàng** hoặc **Cho thuê**, gõ `00001`.

**Kết quả cần thấy**
- Quầy 2 **không thấy** `BC-000011` trong dropdown, số "Còn … bản" đã trừ đi bản này.
- Nếu Quầy 2 cố gõ đủ `BC-000011` + Enter: hiện lỗi từ backend như trước (bản đang bị giữ).

---

## 9. Không tìm thấy / gõ quá ngắn

**Thao tác**
1. Gõ 1 ký tự, ví dụ `B`.
2. Gõ một chuỗi không tồn tại, ví dụ `zzzz-khong-co`.

**Kết quả cần thấy**
- Bước 1: không mở dropdown (cần ít nhất 2 ký tự).
- Bước 2: dropdown hiện **"Không có bản nào bán được khớp “zzzz-khong-co”."** (tab Cho thuê ghi "thuê được").

---

## 10. Bản bị đổi kênh / đổi trạng thái thì gợi ý cập nhật theo

**Mục tiêu:** chứng minh gợi ý dùng dữ liệu kho thật, không phải số tĩnh.

**Thao tác**
1. **Quản lý kho** mở bản `BC-000010` → **Chỉnh sửa** → **Kênh sử dụng** = *Chỉ cho thuê* → nhập lý do → lưu.
2. **Thu ngân** ở tab **Bán hàng** gõ `00001`.

**Kết quả cần thấy**
- `BC-000010` không còn trong gợi ý ở tab **Bán hàng**, nhưng vẫn có ở tab **Cho thuê**.
- Trang Ấn bản: "Bán được" giảm 1, "Thuê được" giữ nguyên.
- (Dọn dẹp: đổi lại *Bán và cho thuê* sau khi demo.)

---

## 11. Admin tắt quyền gợi ý của Thu ngân

**Mục tiêu:** tính năng tuân theo ma trận phân quyền động.

**Thao tác**
1. **Admin** → *Cấu hình hệ thống* → tab **Ma trận phân quyền**.
2. Tìm dòng **"Xem · Ấn bản · tìm bản sách giao dịch được"** (mã `Editions.SearchAvailableCopies`), bỏ tick cột **Thu ngân** → **Xem lại & Lưu quyền**.
3. **Thu ngân** tải lại trang `/pos`, tab **Bán hàng**, gõ `00001`.

**Kết quả cần thấy**
- Không còn dropdown, ô quét trở về kiểu cũ (gõ đủ mã + Enter vẫn thêm được).
- Bật lại quyền → tải lại trang → dropdown hoạt động trở lại.
- Dòng **"Xem · Ấn bản · bản khả dụng của ấn bản"** (`Editions.GetEditionAvailability`) điều khiển con số ở trang Ấn bản theo cách tương tự.

---

## 12. Các tab khác không bị ảnh hưởng

**Thao tác**
1. Tab **Gia hạn** và **Trả & quyết toán**: gõ vài ký tự vào ô quét.

**Kết quả cần thấy**
- Không có dropdown, hai tab này vẫn chỉ nhận mã đầy đủ + Enter như trước.

---

## 13. Hiển thị trên màn hình nhỏ

**Thao tác**
1. Mở DevTools, chuyển sang kích thước điện thoại (~390 px) rồi tablet (~768 px).
2. Ở tab **Bán hàng**, gõ `conan`.

**Kết quả cần thấy**
- Dropdown nằm gọn trong chiều ngang màn hình, mã dài tự xuống dòng, trang không bị cuộn ngang.
- Mỗi dòng gợi ý đủ cao để bấm bằng ngón tay (tối thiểu 44 px).
