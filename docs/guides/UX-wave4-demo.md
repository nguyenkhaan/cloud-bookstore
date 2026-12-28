# Kịch bản demo: Đợt 4 và sửa ô nhập số

Spec: [`UX-2026-12-27-counter-ia-overhaul`](../specs/UX-2026-12-27-counter-ia-overhaul.md) (A4.1–A4.6). Chỉ thay đổi frontend, không cần khởi động lại backend vì Đợt 4.

## 0. Chuẩn bị

1. Chạy frontend; đăng nhập **Thu ngân** đã mở két, và **Admin**.
2. Một ấn bản có ít nhất 2 bản *Bán và cho thuê* còn khả dụng.

---

## 1. Ô nhập số xóa được để gõ lại (lỗi bạn báo)

**Thao tác**
1. Tab **Cho thuê**, quét một bản, chọn khách để có phiếu. Ở ô **Số ngày thuê**, xóa hết số rồi gõ `7`.
2. Gõ một số lớn hơn mức tối đa của hạng (ví dụ `99`), rồi bấm ra ngoài.
3. Xóa trắng ô rồi bấm ra ngoài.
4. Lặp lại ở **Két tiền** (ô số tờ của từng mệnh giá) và **Cấu hình › Tham số thuê**.

**Kết quả**
- Bước 1: ô trống được, gõ `7` ra đúng 7 (không còn phải gõ `17` rồi xóa `1`).
- Bước 2: khi rời ô, số tự về mức tối đa của hạng.
- Bước 3: rời ô thì số về giá trị nhỏ nhất (1 ngày; 0 tờ ở két).

## 1b. Tiền đầu ca có dấu chấm, chưa mở két báo bằng toast

**Thao tác**
1. Khi chưa mở ca két, vào **Quầy giao dịch** (tab Bán hàng), rồi quét một bản sách.
2. Bấm vào toast vàng. Ở trang **Két tiền**, gõ `3000000` vào ô **Tiền đầu ca**.

**Kết quả**
- Bước 1: góc màn hình hiện **một** toast cảnh báo "Chưa mở ca két. Bấm vào đây để mở két trước khi thu tiền." Không còn khung đỏ "Mở két ngay" trong giỏ hàng. Quét nhiều lần cũng không chồng nhiều toast.
- Bước 2: bấm toast thì sang trang két; ô hiện `3.000.000 đ` ngay khi gõ, dán `3,000,000` cũng được. Mở ca lưu đúng 3.000.000đ.

## 1c. Mọi ô nhập tiền có dấu chấm

**Thao tác:** gõ `150000` vào: **Tiền khách đưa** (tab Cho thuê và Bán hàng), **Điều chỉnh két**, **Giá vốn / Giá bán niêm yết** ở phiếu nhập, **Giá bán / Giá thuê** khi sửa bản sách, **Lương theo giờ** khi thêm nhân viên, **Hạn mức thu mua** ở Cấu hình.

**Kết quả:** ô hiện `150.000` ngay khi gõ; lưu xong số đúng là 150.000đ.

## 2. Phím tắt ở Quầy (A4.5)

**Thao tác:** ở tab **Bán hàng**:
1. Nhấn `?` (con trỏ không ở trong ô nào), hoặc bấm nút bàn phím cạnh badge két.
2. Đóng bảng (Esc), nhấn `F4`, gõ vài số điện thoại, rồi nhấn `F2`.
3. Quét một bản, chọn tiền mặt, nhập đủ tiền khách đưa, nhấn `F9`.

**Kết quả**
- Bước 1: hộp **Phím tắt ở quầy** liệt kê F2, F4, F9, Esc, ?. Khi đang gõ trong ô, `?` chỉ là một ký tự.
- Bước 2: `F4` đưa con trỏ vào ô tìm khách; `F2` đưa về ô quét sách.
- Bước 3: `F9` bấm nút thanh toán. Khi nút đang khóa (chưa đủ điều kiện) thì không có gì xảy ra. Khi đang mở hộp thoại, phím tắt không chạy.
- Tab **Cho thuê** (nút thu cọc) và **Thu mua** (nút chi tiền) cũng dùng `F9`.

## 3. Nhãn tiếng Việt, không lộ mã kỹ thuật (A4.2)

**Thao tác**
1. Quản lý kho → **Xuất kho** → chọn một bản trong danh sách, hoặc quét một bản đã bán.
2. Admin → **Phê duyệt** → mở một đề nghị điều chỉnh kho do chính mình lập.
3. Admin → **Nhật ký** → mở ô lọc phân hệ.

**Kết quả**
- Bước 1: trạng thái hiện "Sẵn sàng", "Đã bán"…, không còn `AVAILABLE`, `SOLD`. Bản không chọn được báo "…vì bản đang ở trạng thái “Đã bán”" thay vì mã.
- Bước 2: "Bạn tạo đề nghị này nên không tự duyệt được. Cần một Admin khác duyệt." (không còn "SoD").
- Bước 3: chỉ còn tên phân hệ, không kèm mã trong ngoặc.
- Bản mất hiện thống nhất là **Thất lạc** ở mọi màn.

## 4. Câu chữ ngắn, không dấu "·" (A4.1)

**Thao tác:** đi qua Quầy (Bán, Thuê, Phiếu thuê, Thu mua), Phê duyệt, Kho sách, Nhân sự › Bảng lương, Cấu hình.

**Kết quả**
- Thông báo và mô tả gọn trong khoảng một dòng; không còn mã quy định (PDR-…, BR-…) trong thông báo.
- Các dòng thông tin dùng dấu phẩy thay cho "·", ví dụ "Kệ A1, Grade A, 30.000đ"; trả sách xong hiện "Đã quyết toán TS-… (PT-…). Hoàn cọc …".

## 5. Cỡ chữ và màu số tiền (A4.3, A4.4)

**Thao tác:** xem Thu mua (tổng chi), Lịch sử giao dịch (tổng hóa đơn), Duyệt thu mua.

**Kết quả:** số tiền màu đen đậm (không còn tím indigo); không còn chữ nhỏ hơn 11px (trừ phần xem trước tem mã vạch, giữ đúng cỡ in).

## 6. Quầy hoạt động như cũ sau khi tách component (A4.6)

**Thao tác:** chạy lại nhanh kịch bản 7–9 của [UX-wave2b-3-demo.md](./UX-wave2b-3-demo.md): gộp × N, "+ Thêm cuốn", "−", trả và gia hạn.

**Kết quả:** mọi thao tác giống trước. Giỏ bán và phiếu thuê dùng chung một kiểu dòng sách.
