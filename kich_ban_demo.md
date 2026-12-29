# Kịch bản demo Cloud Bookstore

Tài liệu này gồm 4 kịch bản demo, đi theo đúng vòng đời của một cuốn sách trong cửa hàng: sách được nhập về kho, được bán hoặc cho thuê ở quầy, rồi được kiểm kê định kỳ. Mỗi kịch bản ghi rõ dùng tài khoản nào, bấm vào đâu và nên nói gì với người nghe.

## Chuẩn bị trước buổi demo

- Chạy backend (cổng `4000`), frontend (`bun run dev`) và Mailpit (`docker compose up -d mailpit`).
- Đăng nhập thử trước cả 3 tài khoản để chắc chắn mật khẩu đúng:

  | Vai trò | Email | Dùng cho kịch bản |
  | --- | --- | --- |
  | Quản lý kho | `inventory@cloud.io` | 1, 4 |
  | Nhân viên quầy | `cashier@cloud.io` | 2, 3 |
  | Admin | `admin@cloud.io` | 4 (duyệt) |

- Nên mở mỗi tài khoản ở một cửa sổ trình duyệt riêng (hoặc một cửa sổ ẩn danh) để chuyển vai nhanh, khỏi phải đăng xuất rồi đăng nhập lại.
- Chuẩn bị sẵn: tên một bộ sách có trong danh mục, số điện thoại một khách hàng có sẵn, và một số CCCD giả để nhập khi cho thuê.

Một ý nên nói ngay từ đầu: hệ thống chỉ dành cho nhân viên cửa hàng, không có trang cho khách tự đặt sách. Mỗi cuốn sách vật lý có một mã riêng gọi là **CopyBarcode**. Mọi thao tác bán, thuê, trả, kiểm kê đều quét mã này chứ không dùng ISBN, vì ISBN chỉ cho biết cuốn sách thuộc ấn bản nào.

---

## Kịch bản 1: Nhập sách từ nhà cung cấp

**Vai trò:** Quản lý kho (`inventory@cloud.io`)

**Mục tiêu:** Cho thấy sách được đưa vào kho thế nào, và mỗi cuốn nhận được một CopyBarcode riêng để dùng về sau.

### Các bước

1. Đăng nhập bằng `inventory@cloud.io`.
2. Ở menu bên trái, chọn **NCC & Kho**, sau đó chọn tab **Nhập kho NCC**. Màn hình "Lập & Quản lý Phiếu nhập kho từ NCC" hiện ra.
3. Trong khung **Thông tin nhà cung cấp**, chọn một nhà cung cấp ở ô **Nhà cung cấp**.
   - Nếu muốn demo thêm, bấm nút tạo nhanh nhà cung cấp, nhập tên (ví dụ "NXB Kim Đồng"), số điện thoại, mã số thuế rồi lưu.
4. Ở ô **Ghi chú / Số hóa đơn NCC**, gõ ví dụ: `Hóa đơn #HD-2026-12, giao tại kho chính`.
5. Thêm sách vào phiếu. Có hai cách, chọn một:
   - Gõ tên đầu sách hoặc ISBN vào ô "Hoặc quét/nhập tên đầu sách, ISBN để thêm nhanh..." rồi chọn ấn bản trong danh sách gợi ý.
   - Hoặc dùng **Nhập theo bộ sách**: chọn bộ sách, điền **Từ tập** và **Đến tập**, nhập **Số bản / tập** (ví dụ 2 bản mỗi tập). Cách này tiện khi nhập cả bộ truyện một lần.
6. Với mỗi dòng sách, nhập **Giá vốn / cuốn** (giá mua từ nhà cung cấp).
7. Kéo xuống khung **Giá bán & mã vạch**. Điền **Giá bán niêm yết** và **Thuê/ngày** cho từng dòng. Hệ thống có ô gợi ý giá bán theo % giá bìa và gợi ý giá thuê theo % giá bán; có thể dùng gợi ý cho nhanh.
   - Ở cột **Kênh sử dụng**, giải thích: mặc định một cuốn vừa bán được vừa cho thuê được, kho có thể giới hạn chỉ bán hoặc chỉ thuê.
8. Nhìn sang khung **Tóm tắt phiếu nhập** bên phải: tổng số đầu sách, tổng số bản và tổng giá trị nhập đã được tính sẵn.
9. Bấm **Lưu bản nháp** để cho thấy phiếu có thể lưu lại làm tiếp sau.
10. Bấm **Hoàn tất nhập kho & mở bán**. Phiếu chuyển trạng thái, các cuốn sách được sinh CopyBarcode và sẵn sàng bán/thuê.
11. Mở phần in nhãn CopyBarcode của đợt nhập để cho xem danh sách tem dán lên từng cuốn.

### Điểm nhấn khi trình bày

- Một ấn bản (cùng ISBN) có thể có nhiều cuốn, mỗi cuốn một CopyBarcode khác nhau.
- Giá bán thực tế của từng cuốn được chốt lúc nhập kho. Con số này dùng để tính tiền cọc ở kịch bản 3.
- Nên ghi lại 2–3 CopyBarcode vừa sinh ra để dùng cho các kịch bản sau.

---

## Kịch bản 2: Bán sách tại quầy

**Vai trò:** Nhân viên quầy (`cashier@cloud.io`)

**Mục tiêu:** Cho thấy một ca làm việc ở quầy: mở két tiền, bán sách, thu tiền, cuối ca đóng két và đối soát.

### Các bước

**Phần A: Mở ca két**

1. Đăng nhập bằng `cashier@cloud.io`.
2. Ở menu bên trái, chọn **Quầy giao dịch** rồi chọn **Két tiền**.
3. Trong khung **Mở ca két**, nhập **Tiền đầu ca** (ví dụ `1.000.000`), có thể ghi thêm **Ghi chú mở ca**.
4. Bấm **Mở ca**. Trạng thái ca chuyển sang **Đang mở**. Giải thích: chưa mở ca thì không thu tiền mặt được, để cuối ngày biết chính xác ai giữ bao nhiêu tiền.

**Phần B: Bán sách**

5. Quay lại **Quầy giao dịch**, chọn tab **Bán hàng**.
6. Ở ô **Quét CopyBarcode bản sách**, quét hoặc gõ một CopyBarcode (lấy từ kịch bản 1). Cũng có thể gõ tên sách hoặc ISBN rồi chọn đúng cuốn trong danh sách.
7. Cuốn sách xuất hiện trong **Giỏ hàng tại quầy**. Quét thêm 1–2 cuốn nữa cho giỏ có nhiều món.
8. Ở khung **Khách hàng & Thanh toán**, gõ số điện thoại hoặc tên khách để chọn khách thành viên.
   - Nếu khách mới, bấm **Khách mới**, nhập **Họ tên** và **SĐT**, bấm **Tạo và chọn**.
   - Nếu khách không muốn để lại thông tin thì để **Vãng lai**.
   - Chỉ cho người nghe thấy hạng thành viên của khách (**Thường**, **Bạc**, **Vàng**) và mức giảm giá được áp vào giỏ.
9. Chọn phương thức thanh toán. Với tiền mặt: nhập **Tiền khách đưa**, hệ thống tự tính **Tiền thối lại**.
   - Có thể nhắc thêm: hệ thống hỗ trợ chuyển khoản qua PayOS (nút **Tạo link PayOS**) và có **Màn hình khách hàng** để khách nhìn số tiền cần trả.
10. Bấm **Xác nhận thanh toán**. Hóa đơn hoàn tất, các cuốn sách vừa bán chuyển sang trạng thái đã bán.

**Phần C: Đóng ca**

11. Vào lại **Két tiền**, bấm **Đóng ca**.
12. Trong bảng **Kiểm đếm tiền mặt**, nhập số tờ theo từng mệnh giá. Hệ thống cộng ra **Tổng tiền kiểm đếm thực tế** và so với **Tiền hệ thống**.
13. Nếu khớp (chênh lệch 0đ), bấm **Xác nhận đóng ca**.
    - Nếu muốn demo trường hợp lệch tiền: cố tình nhập thiếu một tờ. Hệ thống bắt buộc ghi lý do, nút đổi thành **Gửi duyệt đóng ca**, và yêu cầu chuyển cho Admin xử lý.

### Điểm nhấn khi trình bày

- Bán hàng quét theo từng cuốn (CopyBarcode), nên một cuốn đã bán sẽ không bị bán lần nữa.
- Chi tiêu của khách được cộng dồn để tự động lên hạng thành viên.
- Tiền lệch két không được tự sửa, phải qua Admin duyệt.

> Lưu ý: nên làm Phần C sau kịch bản 3, vì thuê sách cũng thu tiền cọc vào két. Như vậy chỉ cần đóng ca một lần ở cuối.

---

## Kịch bản 3: Cho thuê sách và nhận trả sách

**Vai trò:** Nhân viên quầy (`cashier@cloud.io`, ca két đang mở từ kịch bản 2)

**Mục tiêu:** Cho thấy cách thu tiền cọc khi cho thuê, rồi khi khách trả sách thì hệ thống tự tính phí thuê và hoàn lại phần cọc còn dư.

### Các bước

**Phần A: Cho thuê**

1. Vào **Quầy giao dịch**, chọn tab **Cho thuê**.
2. Ở ô **Quét CopyBarcode bản sách**, quét hoặc gõ mã một cuốn còn cho thuê được. Cuốn sách hiện trong danh sách **Sách thuê**, kèm giá thuê mỗi ngày và tiền cọc.
3. Ở khung **Khách thuê**, chọn khách theo số điện thoại. Khi cho thuê, hệ thống yêu cầu thêm **CCCD / CMND** và **Địa chỉ hiện tại**, nhập đầy đủ.
4. Ở khung **Thời hạn thuê**, kiểm tra **Ngày bắt đầu**, chọn **Số ngày thuê** hoặc **Hạn trả dự kiến**. Hệ thống hiện **Phí dự kiến**.
5. Ở khung **Thu tiền cọc**, chỉ vào dòng **Cọc (100% giá bán)**. Giải thích: tiền cọc bằng đúng giá bán thực tế của cuốn sách, không phải giá in trên bìa.
6. Bấm **Thu cọc & in phiếu**. Phiếu thuê được tạo với mã dạng `RENT-...`.

**Phần B: Trả sách**

7. Chọn tab **Phiếu thuê**.
8. Ở ô tìm kiếm, nhập mã phiếu `RENT-...`, số điện thoại khách hoặc quét CopyBarcode của cuốn đang thuê. Phiếu vừa tạo hiện ra với nhãn **Còn hạn** (hoặc **Quá hạn**).
9. Bấm **Trả sách**.
10. Ở ô **Quét CopyBarcode từng cuốn khách trả**, quét lại mã cuốn sách. Chọn tình trạng sách khi nhận lại (sách còn tốt).
11. Xem khung **Quyết toán tiền cọc** và bảng **Căn cứ khấu trừ**:
    - **Tổng tiền cọc ban đầu**
    - **Phí thuê thực tế** (làm tròn theo khối 24 giờ, đã áp giảm giá theo hạng khách)
    - **Phạt trả trễ** nếu quá hạn
    - Số tiền **Hoàn cọc cho khách**
12. Chọn phương thức (**Tiền mặt** hoặc **Chuyển khoản**), bấm **Xác nhận trả & Hoàn cọc**. Phiếu thuê đóng lại, cuốn sách trở về trạng thái sẵn sàng.

**Tuỳ chọn: demo sách bị hư hỏng**

- Ở bước 10, chọn tình trạng hư hỏng. Một cửa sổ thẩm định hiện ra, yêu cầu **Mô tả tình trạng hư hỏng**, **Tỷ lệ bồi thường đề xuất (%)** và **Lý do đề xuất mức phạt**.
- Bấm **Gửi yêu cầu Admin duyệt**. Yêu cầu sẽ nằm trong **Phê duyệt** của Admin, đúng quy định mọi trường hợp ngoại lệ phải có Admin đồng ý.

### Điểm nhấn khi trình bày

- Phí thuê không thu trước mà được trừ vào tiền cọc lúc khách trả sách.
- Khách có thể gia hạn ngay ở tab **Phiếu thuê** (nút **Gia hạn**).
- Phí thuê hợp lệ cũng được cộng vào tổng chi tiêu để xét hạng thành viên.

---

## Kịch bản 4: Kiểm kê kho và gửi Admin duyệt chênh lệch

**Vai trò:** Quản lý kho (`inventory@cloud.io`) lập đề nghị, Admin (`admin@cloud.io`) duyệt

**Mục tiêu:** Cho thấy khi đếm sách thực tế không khớp với hệ thống thì kho không được tự sửa số liệu. Kho phải lập đề nghị có giải trình, và chỉ khi Admin duyệt thì trạng thái sách mới thay đổi.

### Các bước

**Phần A: Kho kiểm kê**

1. Đăng nhập bằng `inventory@cloud.io`.
2. Vào **NCC & Kho**, chọn tab **Kiểm kê kho**.
3. Bấm **Mở phiên theo phạm vi**. Chọn phạm vi kiểm kê: theo kệ (ví dụ `A1`), theo thể loại, theo bộ sách hoặc các cuốn đã chọn. Ghi chú ví dụ `Kiểm kê kệ A1 tháng 12`.
4. Bấm **Mở đợt & Khóa bản sách**. Giải thích: trong lúc kiểm kê, các cuốn thuộc phạm vi bị khóa để không ai bán hay cho thuê nhầm.
5. Quét lần lượt CopyBarcode từng cuốn đang có trên kệ, bấm **Ghi nhận quét**. Cuốn nào khớp sẽ hiện **Đã quét · Khớp**.
   - Để có chênh lệch mà demo, cố tình bỏ qua không quét một cuốn, hoặc chọn **Trạng thái thực tế** là **Hư hỏng (DAMAGED)** cho một cuốn.
6. Bấm **Hoàn tất & Đối chiếu**. Hệ thống liệt kê các cuốn bị lệch: **Thiếu / Thất lạc**, **Hư hỏng** hoặc **Sai trạng thái**.

**Phần B: Lập đề nghị điều chỉnh**

7. Trong bảng danh mục kiểm kê, tick chọn cuốn bị lệch (hoặc quét mã của nó), bấm **Lập đề nghị cho ... cuốn đã chọn**.
8. Trong cửa sổ hiện ra, chọn **Loại sai lệch** (ví dụ thiếu sách), **Trạng thái đề xuất** (ví dụ **Mất sách (LOST)**) và bắt buộc ghi **Giải trình chênh lệch**, ví dụ: "Đếm kệ A1 không thấy cuốn này, đã tìm ở kho phụ nhưng không có".
9. Bấm **Gửi duyệt**. Nút **Đề nghị điều chỉnh** ở đầu trang hiện thêm số yêu cầu đang chờ duyệt.

**Phần C: Admin duyệt**

10. Chuyển sang cửa sổ đã đăng nhập `admin@cloud.io`.
11. Ở menu bên trái, chọn **Phê duyệt**. Yêu cầu vừa gửi nằm trong danh sách với trạng thái **Chờ duyệt**, có mã yêu cầu, người lập và loại sai lệch.
12. Bấm vào yêu cầu để mở chi tiết: thông tin cuốn sách, trạng thái gốc, trạng thái đề xuất, lý do giải trình và lịch sử xử lý.
13. Nhập nhận xét ở ô quyết định của Admin, rồi bấm **Phê duyệt** (hoặc **Từ chối**).
14. Sau khi duyệt, trạng thái cuốn sách trong kho được cập nhật. Có thể mở **Nhật ký kiểm toán** để cho thấy thao tác này đã được ghi lại: ai lập, ai duyệt, lúc nào.

### Điểm nhấn khi trình bày

- Người lập đề nghị không tự duyệt được. Nếu Admin tự lập đề nghị, hệ thống cũng báo cần một Admin khác duyệt.
- Mọi thay đổi trạng thái sách đều để lại dấu vết trong nhật ký, phục vụ đối soát về sau.
- Cùng trang **Phê duyệt**, Admin còn xử lý chênh lệch két tiền (kịch bản 2) và mức phạt hư hỏng (kịch bản 3). Nên chỉ qua các tab này để khép lại buổi demo.

---

## Gợi ý thứ tự và thời lượng

| Thứ tự | Nội dung | Thời gian gợi ý |
| --- | --- | --- |
| 1 | Kịch bản 1: Nhập sách | 4–5 phút |
| 2 | Kịch bản 2 (Phần A, B): Mở ca, bán sách | 4 phút |
| 3 | Kịch bản 3: Cho thuê và trả sách | 5 phút |
| 4 | Kịch bản 2 (Phần C): Đóng ca két | 2 phút |
| 5 | Kịch bản 4: Kiểm kê và Admin duyệt | 5 phút |

Tổng khoảng 20 phút. Nếu bị giới hạn thời gian, có thể bỏ phần hư hỏng ở kịch bản 3 và phần lệch tiền ở kịch bản 2.
