# Kiểm chứng bản dàn trang lại

Thực hiện ngày 28/12/2026, theo yêu cầu chỉ sửa hình thức và dùng bảng kẻ ô đầy đủ. Không sửa ngôn từ hoặc nội dung hình ảnh.

| Hạng mục | Kết quả |
| --- | --- |
| PDF hoàn chỉnh | 102 trang vật lý: bìa, 4 trang đầu dùng số La Mã i–iv, 97 trang thân bài dùng số 1–97 |
| Biên dịch | XeLaTeX / TeX Live 2026 thành công; lần cuối không lỗi/cảnh báo, không thiếu glyph, không overfull/underfull box |
| Mục lục | Tự cập nhật; checksum tệp `.toc` không đổi giữa hai lần biên dịch cuối |
| Bảng | Đủ 44 bảng có viền ngoài, đường dọc và đường ngang; 44 đầu bảng tiếp tục được định nghĩa cho trang sau |
| Hàng dài | 6 phần tiếp tục của các hàng dài được chia ở ranh giới đoạn/danh sách, không cắt bỏ chữ |
| Nguồn DOCX → nội dung trung gian | Khớp đủ 96.404 ký tự phần thân sau khi bỏ khoảng trắng, gồm cả tiêu đề, bảng và lỗi gõ gốc |
| Nội dung trung gian → nguồn LaTeX | Kiểm đếm các đoạn nguồn khớp, không bỏ hoặc lặp đoạn tác giả; số hiệu đề mục được sinh lại như định dạng |
| PDF → đoạn nguồn | Tìm thấy đủ 2.275/2.275 đoạn sau chuẩn hóa khoảng trắng và ký tự Unicode tương đương; đủ phần chữ các tiêu đề |
| Ảnh | Cả 58 tệp PNG trùng từng byte với DOCX; 57 hình phần thân được dùng, logo/bìa được giữ trong trang bìa nguyên bản |
| Khung cắt | Giữ nguyên hai khung cắt hình từ Word, không sửa tệp PNG |
| Bìa | So sánh với trang bìa PDF trước ở 144 dpi: sai khác pixel bằng 0; chữ, logo trường và khung giữ nguyên |
| URL | 8 địa chỉ đích bên ngoài khớp nguồn; liên kết dài được xuống dòng để không tràn lề |
| Lề chữ | Không phát hiện dòng chữ vượt lề ngoài dung sai 0,7 pt |
| Trang rỗng / tiêu đề cô lập | Không có trang rỗng hoặc ứng viên tiêu đề bị bỏ lại cuối trang theo phép kiểm tra tự động |
| Rà trực quan | Đã xem ảnh thu nhỏ toàn bộ 102 trang và bản lớn của trang bìa, bảng use case và bảng CSDL |
| Tài liệu gốc | DOCX không đổi; bản LaTeX/PDF giữ bố cục Word cũ nằm riêng trong `../bao-cao-latex-giu-bo-cuc-word/` |

Các số trang cũ trong mục lục/chân trang được thay bằng số trang thực tế. Số hiệu các đề mục được sinh lại theo phân cấp, giữ phần chữ. Dấu ngoặc kép ASCII và các lỗi gõ gốc được giữ; không tự sửa bằng quy tắc dấu câu của TeX. Những nghi vấn đã báo vẫn nằm trong `RA-SOAT-NOI-DUNG.md`, chưa áp dụng.

Kiểm tra văn bản dùng lớp chữ PDF; không OCR lại nội dung chữ trong ảnh. Việc giữ nguyên ảnh được xác minh bằng so sánh từng byte. Không kiểm chứng lại tính đúng của các phát biểu, số liệu, công nghệ hoặc nội dung nghiệp vụ của tác giả. Chưa chạy trực tiếp trên Overleaf hoặc máy khác; chưa đánh giá độ dễ đọc của từng chữ nhỏ trong sơ đồ ở bản in thực tế.

Không chạy test/build backend/frontend vì không thay đổi ứng dụng. Đã kiểm tra `git diff --check` và tính toàn vẹn ZIP.

SHA-256 DOCX gốc:

```text
0c9135e59327a4fe9c6c3beb532dab6c395c5e52bca65c7153d1264f99c2bffb
```
