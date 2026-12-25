# PR #59 — INV-004, INV-005, BOOK-006, RBAC-002

Theo yêu cầu review và merge phần cần thiết của PR #59. Spec: `INV-005-inventory-adjustment-requests.md`, `RBAC-002-screen-route-api-enforcement.md`; plan `phase-10-kiem-ke-va-dieu-chinh-kho.md` và `WF-06`. Không có P0 liên quan trong `OPEN_QUESTIONS.md`.

1. Ghép dev mới nhất; giữ guard terminal và các sửa PR #61/#60. Giữ mở khóa khi đóng không tạo đề nghị hoặc đề nghị bị hủy/từ chối, quét trùng/ObservedStatus guard và UI dùng API phiên kiểm kê.
2. PostgreSQL tái hiện race giữa count và manual adjustment / stock-out / manual status: thay blind status write bằng row lock trong transaction từ trước validation đến audit/commit. Tái dùng helper khóa bản sách theo thứ tự Id; khóa request trước quyết định, không mở nested transaction. Kiểm tra từ chối/hủy/áp dụng thật và xung đột mã phiên.
3. Kiểm tra UI pagination cho phiên cũ còn khóa, quyền đọc chi tiết riêng, loading/error/scan/close/cancel và layout 390/768/1440px. Giữ logic phía server xử lý chênh lệch chỉ sau Admin duyệt.
4. Sinh lại contract từ OpenAPI backend; chạy backend/frontend đầy đủ, lint/build, PostgreSQL và browser regression; cập nhật `todo.md`, PR rồi merge.

Phạm vi mở rộng chỉ các caller đang cạnh tranh cùng bản sách (điều chỉnh, xuất kho, đổi metadata/trạng thái/kệ). Không thêm dependency hoặc migration, không sửa workspace gốc. Không tự xóa các dữ liệu thật; các PostgreSQL tests tạo/xóa database riêng trong container tạm.

Kết quả: backend 748 pass, 16 integration test ngoài inventory skip do không bật môi trường tương ứng; 9/9 PostgreSQL inventory pass (3 race trước sửa fail, xung đột mã phiên trước sửa trả lỗi database thay vì 409). Frontend 446/446; lint sạch; backend build 0 warning/error, frontend build đạt với cảnh báo chunk >500 kB có sẵn. Contract sinh lại từ backend tại cổng 4000, chỉ thêm `CopyBarcodes`; types mới tham chiếu schema sinh tự động.

Chromium chạy component thật với HTTP adapter mô phỏng: mở trang 2 để hủy phiên cũ còn khóa, tạo bằng CopyBarcode, quét thành công/quét trùng giữ input, đóng phiên còn thiếu sách tạo đề nghị, quyền list/detail tách biệt (kể cả nút làm mới), không có quyền thì không gọi API. Không có lỗi JavaScript hoặc tràn ngang tại 390/768/1440px; kiểm tra Tab/focus. Lệnh: `PLAYWRIGHT_MODULE=<playwright-core đã cài> CHROMIUM_PATH=<chromium> bun run test:inventory-browser`; PostgreSQL bật bằng `CLOUDBOOK_INVENTORY_TEST_POSTGRES` trên database/container thử nghiệm riêng.

Chưa UAT trên dữ liệu cửa hàng thật; browser sử dụng API mô phỏng, PostgreSQL test gọi service thật. Không chạy lại 16 integration test của các module khác. Không sửa cảnh báo kích thước bundle trong phạm vi PR này.
