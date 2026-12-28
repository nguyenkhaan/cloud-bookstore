# Kịch bản demo — Đợt 1: Quầy không chờ server

Spec: [`UX-2026-12-27-counter-ia-overhaul`](../specs/UX-2026-12-27-counter-ia-overhaul.md) (Đợt 1, A1.1–A1.9) · Decision: [`PDR-012`](../decisions/PDR-012-counter-deferred-commit-and-task-based-navigation.md) §1–§2.

Mỗi mục là một kịch bản độc lập gồm chuẩn bị, thao tác và kết quả cần thấy.

---

## 0. Chuẩn bị chung

1. **Khởi động lại backend** (`dotnet run --project app/backend`) để nạp API thuê mới (`copyBarcodes`, `rejectedLines`, CCCD gửi kèm thu cọc).
2. `cd app/frontend && bun run dev`, đăng nhập **Thu ngân**, mở ca két (*Quầy giao dịch* → **Mở ca két**).
3. Chuẩn bị:
   - 3–4 bản sách *Khả dụng*, kênh *Bán và cho thuê*, đủ giá bán và giá thuê (ví dụ `BC-000010`…`BC-000013`);
   - 1 bản *Chỉ bán* (ví dụ `BC-000020`);
   - 1 bản có giá bán trên 1.000.000đ (để thử CCCD);
   - 1 khách hạng *Thường* **chưa có CCCD/địa chỉ**, và 1 khách bất kỳ khác.
4. Để thấy rõ hiệu ứng "không chờ", có thể mở DevTools → Network → **Slow 4G**.

---

## 1. Đổi khách ở hóa đơn bán không phải chờ (A1.1)

**Thao tác**
1. Tab **Bán hàng**, quét `BC-000010`.
2. Bên phải, gõ tên khách vào ô **"Đổi khách (SĐT hoặc tên)"**, chọn một khách.

**Kết quả**
- Tên, SĐT và hạng của khách hiện **ngay lập tức**; dưới đó có dòng nhỏ "Đang lưu khách vào hóa đơn…".
- Trong lúc đó vẫn quét tiếp được sách. Chỉ nút thanh toán tạm khóa với lý do "Đang cập nhật khách hàng."
- Không còn nút "Chọn khách hàng" phải bấm để mở ô tìm.

## 2. Đổi khách thất bại thì quay về khách cũ (A1.2)

**Thao tác**
1. DevTools → Network → bật **Offline**.
2. Chọn một khách khác.
3. Tắt Offline.

**Kết quả**
- Khách mới hiện tạm, sau đó quay về khách cũ, kèm dòng đỏ ngay dưới ô khách: "Không đổi được khách…".
- Giỏ hàng giữ nguyên.

## 3. Quét liên tục, dòng hiện ngay (A1.3)

**Thao tác**
1. Bật **Slow 4G**.
2. Quét nhanh liên tiếp 3 mã `BC-000011`, `BC-000012`, `BC-000013`.

**Kết quả**
- Mỗi mã hiện ngay một dòng xám "Đang giữ…", và ô quét **không bị khóa** giữa các lần quét.
- Từng dòng chuyển thành dòng sách bình thường khi server xác nhận.
- Trong lúc còn dòng "Đang giữ…", nút thanh toán bị khóa: "Đang giữ sách, chờ một chút."

## 4. Quét mã lỗi chỉ ảnh hưởng một dòng (A1.3)

**Thao tác**
1. Quét `BC-KHONG-CO` (mã không tồn tại), rồi quét `BC-000010` lần nữa.

**Kết quả**
- Dòng `BC-KHONG-CO` chuyển sang màu đỏ kèm lý do và nút **×** để bỏ dòng.
- Quét lại `BC-000010` báo ngay dưới ô quét: "BC-000010 đã có trong giỏ."
- Các dòng khác không bị ảnh hưởng.

## 5. Không còn nút "Tạo nháp" và "Kiểm tra giá"; chỉ một chỗ hiện tiền (A1.4, A1.5)

**Thao tác:** quan sát màn Bán hàng sau khi đã có vài dòng.

**Kết quả**
- Không còn nút **Tạo hóa đơn nháp**, **Kiểm tra giá**, và không còn card **Xem trước hóa đơn**.
- Cột phải chỉ có: Tạm tính, Giảm thành viên, rồi một ô **Cần thu** duy nhất (số tiền màu đen đậm).
- Nếu giá trong danh mục vừa đổi (Quản lý kho sửa giá một bản đang ở trong giỏ), sau khoảng nửa giây sẽ hiện băng vàng "Giá vừa thay đổi…" kèm nút **Cập nhật theo giá mới**.

## 6. Thuê: quét sách trước khi chọn khách (A1.6)

**Thao tác**
1. Tab **Cho thuê**, chưa chọn khách.
2. Quét `BC-000011`, `BC-000012`, rồi `BC-000020` (bản *Chỉ bán*).

**Kết quả**
- Ô quét dùng được ngay. Hai bản đầu hiện tên sách, cọc, giá thuê, kèm nhãn "Chưa giữ · chọn khách để giữ".
- `BC-000020` hiện đỏ: "Bản này chỉ để bán."
- Cuối bảng hiện "… bản sách · cọc dự kiến" và tổng cọc.

## 7. Chọn khách thì giữ tất cả trong một lần (A1.7)

**Thao tác**
1. Tiếp kịch bản 6: ở ô **"Tìm khách"**, chọn một khách.

**Kết quả**
- Hiện "Đang lập phiếu và giữ sách…", rồi phiếu nháp xuất hiện với 2 bản hợp lệ.
- Khung vàng **"Không giữ được 1 bản"** liệt kê `BC-000020` kèm lý do; bấm **Đã hiểu** để ẩn.
- Thử biến thể: trước bước chọn khách, ở một trình duyệt khác cho thuê hoặc bán `BC-000012` (chưa thanh toán). Khi chọn khách, `BC-000012` nằm trong danh sách "Không giữ được" vì đang bị giữ, còn `BC-000011` vẫn vào phiếu.
- Khách bị chặn thuê hiện trong danh sách tìm kiếm với dòng đỏ "Đang bị chặn thuê" và không chọn được.

## 8. Đổi số ngày thuê không nhấp nháy (A1.8)

**Thao tác**
1. Khi đã có phiếu nháp, ở ô **Số ngày thuê**, gõ nhanh hoặc bấm mũi tên liên tục từ 1 lên 7.

**Kết quả**
- Bảng và phiếu giữ nguyên trên màn hình, không bị trắng hay nhảy.
- Phí thuê dự kiến cập nhật **một lần** sau khi ngừng gõ (khoảng 0,3 giây). DevTools → Network chỉ thấy 1 lần gọi `GET /api/rentals/{id}?previewDays=…`.
- Trong lúc chờ, nút thu cọc tạm khóa: "Đang tính lại phí thuê…".

## 9. CCCD gửi kèm khi thu cọc (A1.9)

**Thao tác**
1. Phiếu thuê mới cho khách **chưa có CCCD**, quét bản giá trên 1.000.000đ.
2. Ở khung vàng bên phải, nhập **CCCD** và **Địa chỉ** (không có nút "Lưu" riêng).
3. Thu cọc bằng tiền mặt → **Thu cọc & in phiếu**.

**Kết quả**
- Khi chưa nhập đủ, nút thu cọc bị khóa: "Nhập CCCD và địa chỉ (cọc trên 1.000.000đ)."
- Thu cọc thành công trong **một** lần bấm. Mở hồ sơ khách (*Khách hàng*) thấy CCCD và địa chỉ đã được lưu.
- Với **PayOS**: bấm tạo link thì hệ thống lưu CCCD trước rồi mới tạo link (vì PayOS xác nhận qua webhook).

## 10. Các tab khác không đổi

**Thao tác:** mở tab **Gia hạn** và **Trả & quyết toán**.

**Kết quả:** hai tab này hoạt động như trước.
