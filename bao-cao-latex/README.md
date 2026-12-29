# Báo cáo cuối kỳ — bản dàn trang lại

Đây là bản **LaTeX tự dàn dòng và trang**, theo yêu cầu chỉnh hình thức của người dùng. Nguồn nội dung là `Báo cáo Cuối kỳ.docx`. Không sửa ngôn từ, lỗi gõ, tên riêng, số liệu, quy tắc nghiệp vụ hoặc nội dung hình ảnh.

**Cập nhật 28/12/2026:** nội dung đã được đối chiếu với code và sửa cho khớp: thanh toán VietQR đổi thành PayOS; mục thiết kế CSDL mô tả đủ 46 bảng hiện có; sơ đồ CSDL (`erd-*.png`) và các sơ đồ kiến trúc (`kt-*.png`, `react-vite.png`) được vẽ lại; bỏ các đoạn và hình thuộc đề tài khác (Next.js, SQL Server, eBoard, quản lý học sinh); điền danh sách use case, các giai đoạn thực hiện, cây thư mục frontend và viết lại Chương 5. Các tệp ảnh cũ không còn dùng vẫn giữ trong `assets/images/`. `KIEM-CHUNG.md` và `RA-SOAT-NOI-DUNG.md` mô tả bản trước lần cập nhật này.

## Các tệp chính

- `main.tex`: lề, font, cỡ chữ, tiêu đề, mục lục và số trang.
- `content.tex`: toàn bộ phần thân báo cáo, bảng và vị trí hình. Có thể sửa trực tiếp bằng LaTeX thông thường.
- `main.pdf`: PDF đã biên dịch; cập nhật 29/12/2026 thêm trang “Bảng đóng góp” ngay sau mục lục, năm thành viên đều 20%, sau mỗi tên có `(MSSV - lớp)`. Nguyễn Khả An và Phan Thế Phong thuộc SE100.R11; ba thành viên còn lại thuộc SE100.R12.
- `assets/cover.pdf`: nguyên trang bìa của bản trước, gồm khung, logo trường và toàn bộ chữ. `main.tex` đặt thêm link GitHub dưới danh sách sinh viên khi biên dịch.
- `assets/images/`: các PNG gốc từ DOCX. Giữ cả tệp logo gốc; phần thân dùng 57 hình, bìa dùng nguyên trang PDF.
- `assets/fonts/`: font Times New Roman đi kèm để không phải tìm font trên máy khác.
- `content-manifest.json`, `validation.json`, `KIEM-CHUNG.md`: bằng chứng kiểm tra nội dung, ảnh và bố cục.
- `RA-SOAT-NOI-DUNG.md`: danh sách nghi vấn của lần rà soát trước; **chưa áp dụng sửa nội dung**.

Bản giữ bố cục Word trước đây được lưu riêng ở `../bao-cao-latex-giu-bo-cuc-word/`.

## Quy cách trình bày

- Khổ A4, lề trái 28 mm, phải 22 mm, trên và dưới 24 mm.
- Times New Roman; thân bài 13 pt, khoảng cách hai dòng cơ sở 17 pt, tương đương khoảng 1,3 dòng. Đầu đoạn lùi 6 mm, cách đoạn 4 pt.
- Chương 19 pt; các mức tiêu đề chính 16/14/13 pt, chữ đen. Các số hiệu đề mục được sinh lại theo phân cấp để không bị đánh số trùng; phần chữ tiêu đề giữ nguyên.
- **Tất cả 44 bảng kẻ ô đầy đủ**, có viền ngoài, đường dọc và đường ngang. Nét kẻ 0,4 pt; đệm ngang trong ô 5 pt; chữ bảng 11 pt, cơ sở dòng 14 pt, giãn hàng 1,12 và thêm 2 pt cuối hàng.
- Bảng nằm trong luồng văn bản bằng `longtable`, không phải đối tượng trôi. Bảng có thể tiếp tục qua trang và lặp đầu cột; hàng quá dài được chia tại ranh giới đoạn/danh sách. Ô gộp theo chiều dọc được giữ bằng cách không kẻ ngang xuyên qua ô đang tiếp tục. Chữ trong từng ô giữ đúng thứ tự.
- Hình giữ nguyên tệp và tỷ lệ; hai hình có cắt khung trong Word vẫn dùng đúng khung cắt gốc. Không vẽ lại sơ đồ hoặc thay hình công nghệ, kể cả những hình có nội dung nghi vấn.
- Bìa không đánh số; mục lục/lời cảm ơn dùng số La Mã thường, thân báo cáo bắt đầu từ 1 bằng số Ả Rập. Số trang ở giữa chân trang, 11 pt.
- Mục lục tự cập nhật theo trang và tiêu đề thực tế; không giữ các số trang cũ. Mục lục thể hiện đến ba cấp chương/mục/tiểu mục. Không thêm đầu trang trang trí hoặc màu cho phần chữ/bảng.

Ngắt trang theo chương và một ngắt trước phần kiến trúc hệ thống giúp giữ tiêu đề với nội dung. Các khoảng trắng/ngắt trang thuần định dạng trong Word được bỏ. Các ghi chú nháp vẫn giữ nguyên vì là nội dung tác giả.

## Biên dịch

Mở `main.tex`, chọn **XeLaTeX**. Trên Overleaf, chọn `main.tex` làm Main document và XeLaTeX làm compiler. Biên dịch ít nhất hai lần để mục lục cập nhật:

```sh
xelatex -no-shell-escape -interaction=nonstopmode -halt-on-error main.tex
xelatex -no-shell-escape -interaction=nonstopmode -halt-on-error main.tex
```

Nếu trang mục lục tăng/giảm sau lần chạy đầu, chạy thêm một lần. Các gói dùng trong TeX Live: `fix-cm`, `geometry`, `fontspec`, `graphicx`, `array`, `longtable`, `titlesec`, `enumitem`, `fancyhdr`, `hyperref`, `bookmark`. Không cần Python, Pandoc hoặc LibreOffice để biên dịch bộ nguồn được giao.

Chưa kiểm thử trực tiếp trên Overleaf hoặc máy khác. Ảnh gốc có chữ nhỏ vẫn cần phóng to để đọc; dàn trang không thay đổi nội dung hay vẽ lại các hình đó.
