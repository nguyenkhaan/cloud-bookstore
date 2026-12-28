# PAYROLL-001 — Lương cơ bản và tiền tăng ca

## Trạng thái

Accepted

## Mục tiêu và tham chiếu

Admin tổng hợp lương từ từng ca chấm công. Nhân viên xem giờ chuẩn và tiền tăng ca trên phiếu lương. Áp dụng `BR-PAYROLL-005` trong [quy tắc nghiệp vụ](../requirements/BUSINESS_RULES.md) và [PDR-009](../decisions/PDR-009-periodic-hrm-requests-payroll-and-direct-onboarding.md).

## Luồng và trạng thái

Khi ra ca hoặc duyệt giải trình, hệ thống ghi tổng phút làm việc và số phút vượt 300. Khi Admin khởi tạo hoặc đồng bộ lại kỳ nháp, hệ thống lấy tối đa 300 phút làm việc cho mỗi ca để tính lương cơ bản, lấy phần vượt để tính tăng ca, rồi cộng theo nhân viên. Tiền tăng ca bằng số phút tăng ca chia 60, nhân đơn giá giờ và hệ số 1,5. Hai khoản tiền được làm tròn đến đồng trước khi tổng hợp với các khoản điều chỉnh.

Tổng tiền trên phiếu lương lấy từ bảng lương đã lưu. Chi tiết ca lấy từ bản ghi chấm công. Đồng bộ chỉ chấp nhận kỳ nháp và giữ cơ chế phê duyệt, chi trả hiện hành.

## Tiêu chí chấp nhận

- Ca 330 phút với đơn giá 55.000đ/giờ có 5 giờ chuẩn, 0,5 giờ tăng ca và tổng 316.250đ trước các khoản điều chỉnh, kể cả khi bản ghi cũ lưu 0 phút tăng ca.
- Ca ngắn hơn 300 phút đóng góp số phút thực tế vào lương cơ bản. Ca ngắn trong cùng kỳ không làm giảm số phút tăng ca của ca khác.
- Số giờ hiển thị làm tròn đến hai chữ số thập phân. Tiền lương lấy từ số phút gốc.
