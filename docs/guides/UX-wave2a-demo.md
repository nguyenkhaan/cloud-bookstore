# Kịch bản demo — Đợt 2, phần A: Menu và đường dẫn theo công việc

Spec: [`UX-2026-12-27-counter-ia-overhaul`](../specs/UX-2026-12-27-counter-ia-overhaul.md) (A2.1–A2.5) · Decision: [`PDR-012`](../decisions/PDR-012-counter-deferred-commit-and-task-based-navigation.md) §5.

Phần này chỉ đổi frontend: không cần khởi động lại backend (nếu đã khởi động lại sau Đợt 1). Chạy `cd app/frontend && bun run dev`.

---

## 1. Menu nhóm theo công việc — Admin (A2.3)

**Thao tác:** đăng nhập **Admin**, nhìn thanh bên trái.

**Kết quả**
- Các nhóm theo thứ tự: *Tổng quan* → **QUẦY** (Quầy giao dịch) → **KHO SÁCH** (Quản lý sách, NCC & Kho) → **KHÁCH HÀNG** → **QUẢN TRỊ** (Việc cần duyệt, Nhân sự & lương, Báo cáo & thuế, Nhật ký kiểm toán, Cấu hình hệ thống).
- Không còn dòng "Không gian làm việc"; khung hỗ trợ cuối menu không còn nền gradient.

## 2. Menu nhóm theo công việc — Thu ngân và Quản lý kho (A2.3)

**Thao tác:** đăng nhập **Thu ngân**, rồi **Quản lý kho**.

**Kết quả**
- Thu ngân thấy: Tổng quan, **QUẦY**, **KHO SÁCH** (chỉ Quản lý sách, để tra cứu), **KHÁCH HÀNG**, **CỦA TÔI** (*Ca làm & lương*, *Yêu cầu đã gửi*), **TRA CỨU** (*Chính sách cửa hàng*).
- Mở *Ca làm & lương*: mục con có tên dễ hiểu với nhân viên là **Lịch ca · Chấm công · Đơn từ · Phiếu lương** (không còn "Phân công ca", "Đơn xét duyệt").
- Quản lý kho thấy thêm NCC & Kho, và trong TRA CỨU có Nhật ký kiểm toán. Mục con QUẦY chỉ có *Thu mua*.
- Không vai trò nào thấy mục mình không có quyền.

## 3. Mỗi nghiệp vụ quầy có đường dẫn riêng (A2.1)

**Thao tác**
1. Thu ngân bấm **Quầy giao dịch** trên menu.
2. Bấm lần lượt các tab Bán hàng → Cho thuê → Gia hạn.
3. Nhấn **F5**, rồi bấm nút **Back** của trình duyệt.

**Kết quả**
- Địa chỉ đổi theo tab: `/pos/sale`, `/pos/rental`, `/pos/renewal`…
- F5 vẫn ở đúng tab đang làm; Back quay về tab trước.
- Tab nằm ngay dưới tiêu đề trang, kiểu gạch chân (không còn dạng nút tím).
- Trên menu, nhóm Quầy tự mở ra các mục con; mục đang xem được tô đậm.

## 4. Đường dẫn cũ vẫn dùng được (A2.2)

**Thao tác:** gõ trực tiếp vào thanh địa chỉ:
1. `http://localhost:5173/pos`
2. `http://localhost:5173/pos/shift`
3. `http://localhost:5173/pos/khong-co`

**Kết quả**
1. Tự chuyển tới `/pos/sale` (tab đầu tiên được phép). Với Quản lý kho: tới `/pos/buyback`.
2. Tự chuyển tới `/pos/cash`.
3. Tự chuyển về tab đầu tiên, không lặp vô hạn.
- Thanh toán PayOS xong quay về `/pos?paymentId=…` vẫn mở đúng tab Bán hàng và giữ thông tin thanh toán.

## 5. Header Quầy chỉ còn 2 hành động (A2.4)

**Thao tác:** ở `/pos/sale`, nhìn góc phải tiêu đề.

**Kết quả**
- Chỉ còn: **badge trạng thái két** (chấm xanh "Két mở · 08:00 · 1.250.000đ", chấm vàng "Két chờ duyệt chênh lệch", hoặc chấm xám "Chưa mở két") và nút **Giao dịch mới**.
- Bấm badge → sang trang `/pos/cash`.
- Không còn các nút "Hóa đơn bán", "Giao dịch thanh toán", "Màn hình chuyển khoản", "Đối soát PayOS" trên header.

## 6. Trang Két tiền (A2.5)

**Thao tác:** menu **Quầy → Két tiền**.

**Kết quả**
- Tiêu đề trang và breadcrumb là **"Két tiền"** (không còn "Ca làm việc & Két tiền mặt").
- Mở/đóng két, sổ quỹ, điều chỉnh két hoạt động như trước.

## 7. Trang Lịch sử giao dịch (A2.4)

**Thao tác**
1. Menu **Quầy → Lịch sử giao dịch**.
2. Chuyển giữa hai tab **Hóa đơn bán** và **Thanh toán**; nhấn F5.
3. (Admin) bấm **Đối soát PayOS** ở góc phải.

**Kết quả**
- Danh sách hóa đơn và danh sách thanh toán hiện ngay trong trang (không còn drawer trượt từ phải). Tìm kiếm, lọc, phân trang, xem chi tiết, yêu cầu đảo giao dịch dùng như trước.
- Địa chỉ là `/pos/history?tab=sales` hoặc `?tab=payments`; F5 giữ đúng tab.
- Nút Đối soát PayOS chỉ hiện với Admin, kèm số sự kiện chờ.

## 8. Màn hình cho khách mở từ menu

**Thao tác:** Thu ngân, menu **Quầy → Màn hình cho khách**.

**Kết quả:** mở **tab trình duyệt mới** hiển thị màn hình chuyển khoản cho khách (có biểu tượng mũi tên ra ngoài bên cạnh tên mục).

## 9. Tab trong các trang khác cũng giữ khi F5 (A2.1)

**Thao tác**
1. **Phê duyệt** (Admin: Việc cần duyệt): chọn tab *Ca két & Chênh lệch*, nhấn F5.
2. **Khách hàng** → mở một khách → chọn tab lịch sử khác (ví dụ *Mua sách*), nhấn F5.
3. **Đơn từ**: (Admin) chọn *Đơn cần duyệt*, nhấn F5.

**Kết quả:** cả ba trang giữ đúng tab sau F5 (địa chỉ có `?tab=…`); bấm Back quay về tab trước.

## 10. Thu gọn menu và màn hình nhỏ

**Thao tác**
1. Bấm **Thu gọn thanh bên**.
2. DevTools → kích thước 390 px, mở menu bằng nút trên header.

**Kết quả**
- Khi thu gọn: chỉ còn biểu tượng, giữa các nhóm có vạch ngăn mỏng; rê chuột hiện tên mục.
- Trên điện thoại: menu trượt ra, bấm một mục thì menu tự đóng; thanh tab Quầy cuộn ngang được, trang không bị cuộn ngang.
