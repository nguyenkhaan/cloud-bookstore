# Chuyển báo cáo DOCX sang LaTeX

## REPORT-LATEX-004 — Bảng đóng góp và liên kết GitHub

- Bổ sung mới nhất ngày 29/12/2026: đổi mỗi người thành 20% và thêm `(MSSV - lớp)` sau tên trong bảng đóng góp. MSSV lấy từ bìa; Nguyễn Khả An và Phan Thế Phong thuộc SE100.R11, ba người còn lại thuộc SE100.R12. Biên dịch lại và kiểm tra đủ năm dòng, lớp/MSSV, tổng 100%, mục lục và các trang khác giữ nguyên.
- Kiểm chứng bản bổ sung: XeLaTeX 120 trang, không lỗi/cảnh báo/tràn hộp; đã xem ảnh trang đóng góp và kiểm tra tự động đủ năm dòng đúng tên/MSSV/lớp, mỗi người 20%, tổng 100%. Mục lục không đổi; lớp chữ của cả 119 trang ngoài bảng đóng góp khớp bản trước sửa. Không chạy kiểm tra ứng dụng vì chỉ sửa tài liệu.
- Yêu cầu được người dùng giao ngày 29/12/2026: thêm một trang “Bảng đóng góp” ngay sau mục lục, hai cột “Họ và tên” / “Phần trăm đóng góp”, năm thành viên trên bìa đều 50%; thêm URL remote GitHub dưới danh sách sinh viên trên bìa.
- Phạm vi: `bao-cao-latex/main.tex`, PDF biên dịch, README và `docs/plans/todo.md`; không thay đổi ứng dụng, không có Feature ID ứng dụng áp dụng. Chồng dòng liên kết bằng LaTeX lên tài nguyên bìa hiện có để giữ khung/logo; dùng bảng kẻ ô và font của báo cáo.
- Kiểm chứng: biên dịch XeLaTeX đến khi mục lục ổn định; xác nhận trang mới, đủ năm tên và năm giá trị 50%, liên kết có thể nhấp; xem ảnh bìa/trang đóng góp và đối chiếu nội dung các trang thân báo cáo với PDF trước sửa.
- Sau kiểm chứng: cập nhật evidence, chạy `git diff --check`, thực hiện `git add .` và commit toàn bộ theo danh tính Git hiện tại đúng yêu cầu người dùng.
- Kết quả: XeLaTeX hai lượt tạo PDF 120 trang, mục lục ổn định, không lỗi/cảnh báo/tràn hộp. Đã xem bìa và trang đóng góp (trang PDF 5, số La Mã iv); xác nhận hai cột, đủ năm tên và năm giá trị 50%, URL GitHub là liên kết có thể nhấp trên trang đầu. Đối chiếu tự động: lớp chữ và phân trang của 114 trang thân báo cáo giữ nguyên; lời cảm ơn chỉ đổi số iv thành v. Không chạy kiểm tra ứng dụng vì không thay đổi backend/frontend.

- Phạm vi: tài liệu người dùng `Báo cáo Cuối kỳ.docx`; không thay đổi ứng dụng hay quy tắc nghiệp vụ. Không có Feature ID ứng dụng áp dụng; mã công việc tài liệu: `REPORT-LATEX-001`.
- Yêu cầu đã được người dùng giao: giữ nội dung, bìa, logo, bảng, sơ đồ và bố cục; báo các từ/tên/nội dung nghi vấn trước khi sửa. Không sửa DOCX gốc.
- Sản phẩm: nguồn LaTeX có lớp chữ Unicode, tài nguyên hình/bảng gốc, PDF biên dịch, hướng dẫn và danh sách rà soát riêng trong `bao-cao-latex/`, kèm ZIP.
- Cách thực hiện: xuất DOCX bằng LibreOffice làm bản tham chiếu; phục dựng vị trí chữ trong LaTeX và giữ đồ họa gốc. Kiểm tra toàn bộ trang bằng so sánh raster, số trang, chữ và font. Giữ nguyên mục lục tĩnh theo bản gốc.
- Giới hạn: DOCX lưu thông tin 128 trang nhưng LibreOffice xuất 132 trang; cần PDF xuất trực tiếp từ Microsoft Word để xác nhận trùng bố cục Word. Người dùng đã chọn tiếp tục với DOCX hiện có.
- Bản phục dựng dùng tọa độ cố định để giữ hình thức; khi thay đổi độ dài nội dung cần bố trí lại dòng/trang. Không thêm quy trình hoặc tính năng ứng dụng.
- Kiểm chứng: biên dịch XeLaTeX; đối chiếu tất cả trang với PDF tham chiếu; xác nhận lớp nền không chứa chữ văn bản; đối chiếu chữ đầu ra với bản tham chiếu; giữ riêng các nghi vấn biên tập.

## Kết quả 28/12/2026

- XeLaTeX biên dịch 132 trang, không lỗi/cảnh báo/thiếu glyph. Chuỗi chữ và thứ tự ký tự của cả 132 trang khớp bản tham chiếu; khôi phục 112 vùng liên kết, đúng URL và trang đích. DOCX gốc không đổi SHA-256.
- So sánh raster đủ 132 trang: trung bình 0,6545% pixel chênh trên ngưỡng 16/255, lớn nhất 2,3229%; không tuyên bố trùng tuyệt đối. Độ lệch tọa độ chữ lớn nhất 0,07770 bp. Đã xem bìa, bảng chi tiết và ảnh thu nhỏ tất cả trang.
- [Bằng chứng và giới hạn](../../bao-cao-latex-giu-bo-cuc-word/KIEM-CHUNG.md), [danh sách nghi vấn chưa sửa](../../bao-cao-latex-giu-bo-cuc-word/RA-SOAT-NOI-DUNG.md), [hướng dẫn biên dịch](../../bao-cao-latex-giu-bo-cuc-word/README.md).
- Không chạy test/build ứng dụng vì không đổi backend/frontend. Chưa OCR toàn bộ ảnh, chưa kiểm tra trực tiếp Microsoft Word/Overleaf; giữ nguyên nội dung và chờ duyệt riêng việc biên tập.

## REPORT-LATEX-002 — Dàn lại báo cáo, giữ nguyên nội dung

Người dùng đã cho phép bỏ bố cục Word để làm báo cáo chuyên nghiệp, không màu mè: chỉnh font/cỡ chữ, giãn dòng, khoảng cách, bảng và đánh số trang; tuyệt đối không thay nội dung hoặc bìa/logo trường.

- Giữ bản phục dựng trước trong `bao-cao-latex-giu-bo-cuc-word/`. Bản mới vẫn ở `bao-cao-latex/` để dễ mở trong VS Code.
- Dùng nguyên trang bìa của PDF trước như tài nguyên vector, không thay đổi chữ/ảnh/logo/bố cục bìa. Trích ảnh gốc từ DOCX, không vẽ lại.
- Chuyển thân tài liệu sang LaTeX tự dàn dòng/trang; Times New Roman, A4, đen trắng, cỡ thân bài 13 pt, giãn dòng khoảng 1,3; tiêu đề đồng bộ, mục lục và số trang tự cập nhật.
- Theo bổ sung của người dùng: cả 44 bảng phải có đầy đủ viền ngoài, đường kẻ dọc/ngang; đệm ô 5 pt. Bảng đặt trong luồng tài liệu, cho ngắt giữa các hàng và lặp đầu bảng. Chia các hàng quá dài theo ranh giới đoạn để tránh tràn trang; giữ nguyên thứ tự và chữ trong từng ô. Không ép bảng thành float hoặc giữ cả bảng trên một trang.
- Bỏ các ngắt trang/khoảng trắng thuần định dạng, giữ ngắt trang theo chương. Số thứ tự tiêu đề/danh sách, mục lục và chân trang được sinh lại như định dạng; không sửa nội dung tác giả, lỗi gõ hoặc nghi vấn đã ghi nhận.
- Kiểm chứng: so sánh chữ và tài nguyên ảnh nguồn trước/sau; biên dịch PDF; xem trang bìa, mục lục, đoạn dài, bảng use case dài, bảng CSDL, hình/sơ đồ và trang cuối; kiểm tra tràn lề, mất chữ, trang rỗng, đầu mục cô lập và các bảng dài.
- Không chạy test backend/frontend vì không thay đổi ứng dụng.

### Kết quả REPORT-LATEX-002

- Bản mới tại `bao-cao-latex/`: PDF 102 trang, nguồn `main.tex`/`content.tex` tự dàn trang, Times New Roman 13/17 pt, lề 28/22/24/24 mm, mục lục tự cập nhật và số trang giữa chân trang. Bìa không số, phần đầu i–iv, thân bài 1–97.
- Đủ 44 bảng có viền ngoài, đường dọc/ngang; đầu cột lặp lại, các ô gộp và phần tiếp tục của hàng dài giữ đúng dữ liệu. Không dùng float để đặt bảng.
- Kiểm đếm 2.275 đoạn nguồn khớp số lượng trong bộ sinh LaTeX và tìm thấy đủ trong PDF; không thiếu tiêu đề. Cả 58 PNG khớp từng byte với DOCX; 57 hình phần thân được dùng. Bìa so raster 144 dpi với bản trước không sai khác pixel. Tám URL đích bên ngoài giữ nguyên.
- Lần biên dịch cuối không lỗi/cảnh báo/tràn hộp; mục lục ổn định. Không phát hiện chữ vượt lề, trang rỗng hoặc tiêu đề cô lập. Đã rà ảnh thu nhỏ toàn bộ 102 trang và trang bảng chi tiết.
- [Kiểm chứng](../../bao-cao-latex/KIEM-CHUNG.md), [kết quả máy kiểm tra](../../bao-cao-latex/validation.json), [hướng dẫn](../../bao-cao-latex/README.md). ZIP đã kiểm tra CRC. Không sửa ngôn từ; không chạy kiểm tra ứng dụng hoặc thử Overleaf/máy khác.
