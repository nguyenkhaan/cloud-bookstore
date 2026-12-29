# Các nội dung cần duyệt trước khi sửa

**Chưa sửa bất kỳ mục nào dưới đây.** Bản LaTeX/PDF giữ nguyên nội dung. Đây là kết quả đọc lớp chữ của DOCX và đối chiếu bản xuất PDF, không phải xác nhận mọi phát biểu nghiệp vụ hoặc số liệu là đúng.

Vị trí trang dưới đây là **thứ tự trang trong bản PDF 132 trang trước khi dàn lại** (xem `../bao-cao-latex-giu-bo-cuc-word/bao-cao.pdf`), không phải số trang của bản mới. Đây là thứ tự trong bản tham chiếu, tính bìa là trang 1. Không dùng nhãn số ở chân trang vì nhãn đó thường chênh một trang. Tên mục giúp tìm lại trong Word dù phân trang khác.

## 1. Tên người

| Vị trí | Nội dung | Nhận xét / đề nghị chờ duyệt |
| --- | --- | --- |
| Bìa, trang 1 | Nguyễn Khả An; Nguyễn Đăng Khánh; Thân Nhật Minh; Phan Thế Phong; Phạm Hoàng Thái | Thuộc danh sách sinh viên thực hiện, có ngữ cảnh rõ. Giữ nguyên; không coi “An”, “Minh” là tên thừa. |
| Bìa và lời cảm ơn, trang 1, 6 | Huỳnh Hồ Thị Mộng Trinh | Tên giảng viên hướng dẫn; có ngữ cảnh rõ. Giữ nguyên. |
| Mục 2.8, trang 73 | “Mô tả nghiệp vụ mua sách cũ từ khách hàng (Phong)” | Có vẻ là tên người được phân công còn sót trong tiêu đề. Đề nghị bỏ riêng “(Phong)” nếu người dùng đồng ý. |
| Mục 2.9, trang 77 | “Mô tả nghiệp vụ bán sách tại quầy (Phong)” | Tương tự; cần duyệt trước khi bỏ. |
| Mục lục, trang 3 | Hai mục 2.8 và 2.9 cũng có “(Phong)” | Nếu duyệt bỏ, cần sửa đồng thời hai mục này. Tổng cộng 4 lần “(Phong)” trong lớp chữ DOCX. |

Trong lớp chữ DOCX, không tìm thấy tên riêng “An”, “Minh”, “Khánh”, “Thái” bị sót ngoài các ngữ cảnh bìa nêu trên. “Hồ Chí Minh” là địa danh. Nhận xét này không bao gồm việc OCR toàn bộ chữ trong ảnh chụp giao diện/sơ đồ hoặc metadata tác giả.

## 2. Nội dung có vẻ sót từ đề tài khác — ưu tiên duyệt

| Vị trí | Nội dung gốc / dấu hiệu | Nhận xét và hướng xử lý cần duyệt |
| --- | --- | --- |
| Mục 1.3.3, trang 43 | Ba đoạn “Yêu cầu chức năng: điểm danh, nhập hồ sơ học sinh, xem lịch thi, cảnh báo vi phạm, quản lý ngoại khóa, quản lý quỹ lớp,…” | Nội dung về trường học, không tương ứng với đề tài cửa hàng sách. Đề nghị viết lại theo các giai đoạn thực hiện thực tế; chưa đủ dữ liệu để tự điền. |
| Mục 1.3.4, trang 43 | Đề tài “Quản lý học sinh tiểu học” | Có vẻ tên đề tài cũ; đề nghị thay bằng tên đề tài trên bìa sau khi duyệt. |
| Mục 4.2.1, trang 127 | “nghiệp vụ Class/Student” | Thuật ngữ lớp/học sinh không khớp nghiệp vụ sách; cần đối chiếu cả sơ đồ đi kèm. |
| Mục 4.2.2, trang 127–128 | Tiêu đề “Sơ đồ thành phần Back-End”, nhưng đoạn mô tả mở đầu “Sơ đồ kiến trúc Web Frontend” và nói về “Next.js App Router”, Pages, Components | Có vẻ dán nhầm mô tả frontend sang backend. Cần viết lại dựa trên sơ đồ/backend thực tế. |
| Mục 4.3, trang 128 | “Hệ thống eBoard” | Tên sản phẩm khác với đề tài báo cáo; cần xác nhận tên hệ thống chính thức trước khi thay. |
| Mục 4.3, trang 129 | “SQL Server”, “User, Class, Student...” | Không nhất quán với PostgreSQL được mô tả trong báo cáo; Class/Student thuộc nghiệp vụ trường học. Cần kiểm tra đồng thời đoạn và hình triển khai. |
| Toàn bộ các mục 5.1–5.3, trang 130–131 | Quản lý học sinh tiểu học, website cho giáo viên, ứng dụng cho phụ huynh; điểm danh, điểm học tập, ngoại khóa, vi phạm, quỹ lớp, lịch thi, thời khóa biểu; hướng phát triển cho nhà trường | Phần lớn Chương 5 có vẻ lấy từ báo cáo khác. Cần soạn lại cả phần kết quả, ưu/khuyết điểm và hướng phát triển theo chức năng đã thực hiện của cửa hàng sách. Không nên chỉ thay tên đề tài. |
| Mục 4.1.1, 4.2, 4.3 và tài liệu tham khảo [2], trang 124, 127–128, 132 | Next.js, ảnh/logo Next.js, Next.js App Router | Các phần trước mô tả React; mã dự án hiện có dùng React/Vite. Cần xác nhận công nghệ thực tế tại thời điểm báo cáo rồi sửa đồng bộ chữ, hình, sơ đồ và tài liệu tham khảo. |

## 3. Chỗ còn để nháp hoặc thiếu dữ liệu

| Vị trí | Nguyên văn / dấu hiệu | Đề nghị chờ duyệt |
| --- | --- | --- |
| Mục 1.1.2, trang 11 | “xx lượt phản hồi” | Điền số phản hồi thực tế; không tự suy đoán. |
| Mục 1.1.2, trang 11 | “khoảng ... từng thuê”, “tình trạng ....”, “Gần ... chủ cửa hàng” | Còn chỗ trống trong kết quả khảo sát. Cần số liệu và mô tả gốc. |
| Mục 1.3.3, trang 43 | “Giai đoạn 1: Tiêu đề giai đoạn” lặp 3 lần; “Nhiệm vụ trong giai đoạn 1.” lặp 6 lần | Mẫu chưa được điền; cần thông tin giai đoạn và nhiệm vụ thực tế. |
| Đầu Chương 2, trang 45 | “Sau khi họp tổng kết thì thực hiện viết danh sách usecase vào đây” | Ghi chú nội bộ còn sót; danh sách/bảng use case chưa hoàn thiện. |
| Mục 3.3.2.2, trang 121 | “Chụp trong repo dán vào sau” | Ghi chú nhắc việc; cần ảnh cây thư mục thực tế trước khi bỏ/thay. |
| Một số hình và tiêu đề sơ đồ | Có tiêu đề nhưng phần hình trống, chẳng hạn hai tiêu đề sơ đồ cuối mục 2.10 ở trang 83 | Cần xác nhận chủ ý để trống hay chưa bổ sung; bản chuyển đổi giữ nguyên. |

## 4. Lỗi gõ và dùng từ đáng chú ý

Các từ thay thế dưới đây là **đề nghị**, chưa được áp dụng. Trích đoạn được giữ đúng từ bản gốc.

| Vị trí | Bản gốc | Đề nghị |
| --- | --- | --- |
| 1.1.1, trang 7 | “bảng tính hóặc trí nhớ” | “bảng tính hoặc trí nhớ” |
| 1.1.1, trang 7 | “Thu muc sách cũ trự tiếp từ cửa hàng” | Có thể là “Thu mua sách cũ trực tiếp từ khách hàng”; cần duyệt cả chủ thể “cửa hàng/khách hàng”. |
| 1.1.1, trang 7–8 | “thấm thoát tài chính”, “thấm thoát sách” | “thất thoát tài chính”, “thất thoát sách” |
| 1.1.1, trang 7 | “hệ thống wbe nội bộ” | “hệ thống web nội bộ” |
| 1.1.1, trang 7 | “thống nhấ các nghiệp vụ” | “thống nhất các nghiệp vụ” |
| Bảng vấn đề thực tế, trang 8 | “sách cũ thu mau từ khách” | “sách cũ thu mua từ khách” |
| Bảng vấn đề thực tế, trang 8 | “Khó đói chiếu tiền vào” | “Khó đối chiếu tiền vào” |
| Bảng khảo sát phần mềm, trang 9 | “Nhóm tiền hành tìm hiểu” | “Nhóm tiến hành tìm hiểu” |
| Bảng khảo sát phần mềm, trang 10 | “hư honghr sách” | “hư hỏng sách” |
| 1.1.2, trang 11 | “người được kháo sát” | “người được khảo sát” |
| 1.1.2, trang 11 | “tron đó gần 2/3” | “trong đó gần 2/3” |
| 1.1.2, trang 11 | “Tải nghiêm thuê sách hiện tại” | “Trải nghiệm thuê sách hiện tại” |
| 1.1.3, trang 11 | “quản lý từng bản sách vật” | Có thể thiếu “lý”: “quản lý từng bản sách vật lý”. |
| 1.2, trang 12 | “văn vòng phẩm” | “văn phòng phẩm” |
| 1.2, trang 12 | “thanh toàn tiền thuê” | “thanh toán tiền thuê” |
| Bảng đối tượng sử dụng, trang 22 | “quản lý dang mục” | “quản lý danh mục” |
| Ghi chú use case 2.1 | “bảo vệ ành cho admin gốc” | “bảo vệ dành cho admin gốc” |
| 3.3.1.1, trang 119 | “Cả hài phia sddeeuf thực hiện triển khai” | “Cả hai phía đều thực hiện triển khai” |
| 3.3.2.3, trang 121 | “khi mất kết nối, giao diện không giả định giao diện thất bại” | Có thể định nói “không giả định giao dịch thất bại”; cần xác nhận ý nghĩa. |
| Bìa, trang 1 | “Hồ Chí Minh. tháng 10 năm 2026” | Có thể thay dấu chấm bằng dấu phẩy; cần giữ đúng mẫu bìa nếu có quy định. |

## 5. Mâu thuẫn nội bộ nên xác nhận riêng

Không tự sửa quy tắc nghiệp vụ hoặc số liệu bằng suy đoán.

| Vị trí | Dấu hiệu | Cần xác nhận |
| --- | --- | --- |
| 2.10, trang 82 so với 1.3.2.1, trang 24 | Use case ghi cọc “100% giá vốn”; luồng thuê ghi “100% giá bán thực tế” | Hai cơ sở tính khác nhau. Quy tắc dự án quy định giá bán thực tế, nhưng cần người dùng duyệt sửa nội dung báo cáo. |
| 1.3.2 yêu cầu đề tài, trang 38 | “giá bìa ước tính để làm căn cứ tính cọc sau này” | Không nhất quán với cơ sở cọc là giá bán thực tế. |
| Phạm vi MVP so với bảng vai trò/đối tượng, trang 12 và 20–23 | MVP loại F&B, văn phòng phẩm, nhiều chi nhánh; một số bảng lại mô tả F&B, thẻ trả trước, kê khai thuế tự động như nghiệp vụ đang có | Cần phân định yêu cầu hiện tại với các hướng mở rộng đã nêu. |
| Vai trò | “Quản lý” xuất hiện như vai trò riêng trong một số bảng/luồng | Cần xác nhận cách dùng từ này có chỉ Admin hay là vai trò bổ sung; dự án hiện quy định đúng 3 vai trò Admin/Employee/Warehouse. |
| 1.3.4, trang 44 | “Google Books - sử dụng Google Docs như một công cụ tìm kiếm” | Có vẻ nhầm tên dịch vụ; cần xác nhận đang dùng Google Books/API nào. |
| Mục lục và chân trang | Mục lục kết thúc ở trang 127, chân trang ghi mẫu số 133, trong khi PDF xuất có 132 trang vật lý | Chưa tự cập nhật các trường này; cần chốt bằng bản Word/PDF cuối cùng. |

## Phạm vi chưa xác minh

- Chưa OCR đầy đủ chữ nhỏ nằm trong tất cả ảnh/sơ đồ; một số tên mẫu trong ảnh giao diện có thể không xuất hiện trong lớp chữ được quét.
- Chưa mở các URL/bảng phân công hoặc kiểm chứng số liệu khảo sát, phần trăm, tuyên bố hiệu năng và tính chính xác của tài liệu tham khảo.
- Chưa soát chính tả theo từ điển đầy đủ hoặc xác nhận mọi cách diễn đạt đều phù hợp; danh sách trên tập trung vào lỗi gõ, tên sót, mẫu chưa hoàn thiện và nội dung lệch đề tài rõ ràng.

Người dùng cần duyệt riêng: bỏ 4 chỗ “(Phong)”; sửa các lỗi gõ; bổ sung số liệu/ghi chú nháp; soạn lại các đoạn lệch đề tài và xác nhận công nghệ/quy tắc nghiệp vụ. Không có sự chấp thuận nào được suy ra từ việc chuyển đổi định dạng.
