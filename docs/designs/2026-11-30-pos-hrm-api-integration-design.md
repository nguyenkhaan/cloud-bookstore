# Thiết kế tích hợp API — Quầy giao dịch, ca két, lịch làm và chấm công

**Ngày khảo sát:** 30/11/2026.

**Trạng thái:** Draft / In Review — đề xuất để review; chưa phải spec Accepted hoặc kế hoạch triển khai đã duyệt.

**Baseline mã nguồn:** `6793dc1` (`fix: error 409 when initialize salary table`).

**Task:** `POS-HRM-API-DESIGN-001` tại [tracker](../plans/todo.md).

**Phạm vi:** 10 màn hình người dùng yêu cầu; mã `SRC-*` được chuẩn hóa thành `SCR-*` theo Figma.

## 1. Kết luận và phạm vi

Cần triển khai **8 nhóm module/lát cắt**, mở rộng ứng dụng ASP.NET Core + EF Core + PostgreSQL hiện có; giữ frontend React, bố cục và route hiện tại:

| #  | Module                                                         | Quyết định đề xuất                                                                                                | Feature IDs                                                                                               | Màn hình sử dụng                         |
| -- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| M1 | Tra cứu sách, khách hàng, chính sách và bộ chọn nhanh | Tái sử dụng API hiện có; bổ sung đánh giá điều kiện giao dịch và dữ liệu tập/ấn bản còn thiếu      | `BOOK-004/006/007`, `CAT-001`, `EDITION-001`, `CUS-001/003`, `MEMBER-001`–`005`, `BUY-002` | POS-02/03/04/05, MOD-POS-01                  |
| M2 | Ca két và sổ quỹ                                           | Tạo controller/service mới trên `CashSessionModel` và `PaymentModel`                                            | `CASH-001`–`005`, `AUD-001`                                                                        | POS-01; điều kiện cho bán, thuê, trả   |
| M3 | Thanh toán và màn hình khách hàng                        | Tạo payment orchestration, VietQR qua **PayOS**, webhook và projection hiển thị; dùng chung ledger hiện có | `PAY-001`–`007`, `INTEGRATION-001`                                                                 | POS-02/03/05/07, POS-01                      |
| M4 | Bán sách                                                     | Tạo API hóa đơn nháp, dòng sách, thanh toán và biên nhận; mở rộng luồng đảo hiện có                   | `SALE-001`–`008`, `MEMBER-001/005`                                                                 | POS-02, POS-07                               |
| M5 | Cho thuê và gia hạn                                         | Tạo API trên bảng phiếu thuê/dòng thuê/gia hạn đã có                                                         | `RENT-001`–`005`, `EXT-001/002`                                                                    | POS-03/04                                    |
| M6 | Nhận trả, quyết toán và duyệt hư hỏng                  | Tạo return service; mở rộng API duyệt hư hỏng và upload đã có                                                 | `RETURN-001`–`006`, `RBAC-003`, `AUD-001`                                                        | POS-05, MOD-POS-02                           |
| M7 | Lịch tuần                                                  | Giữ UI/fixture hiện có; không thêm API, mutation hoặc consumer roster trong scope này theo người dùng và PDR-006 | —                                                                                                    | HRM-02                                       |
| M8 | Chấm công theo ca và liên kết lương                    | Nối API đọc/ghi `EmployeeWorkRecordModel`; dùng lại kỳ lương và phê duyệt hiện có, không tạo kỳ khóa công riêng | `ATT-001/002`, `SHIFT-001`, `PAYROLL-001`–`003`                                                  | HRM-03; liên kết payroll/payslip hiện có |

Đây là ranh giới trách nhiệm trong cùng backend, không phải đề xuất tách thành 8 dịch vụ triển khai độc lập. Chỉ thêm helper/service dùng chung khi thực sự có nhiều luồng sử dụng.

### Mục tiêu

- Một thao tác tại UI có kết quả được lưu, tải lại được và kiểm chứng được từ backend; loại bỏ thành công giả từ state local.
- Tiền, tồn kho, công và phê duyệt nhất quán khi nhiều nhân viên thao tác hoặc request được gửi lại.
- Tận dụng danh mục, khách hàng, quyền động, upload, approvals, payroll và payslip đang chạy.
- Giữ tab, bảng, card, modal và route; chỉnh vừa đủ các input, trạng thái và thông tin nghiệp vụ đang sai.

### Không mở rộng trong đợt này

- Không dựng lại auth, CRUD danh mục/khách hàng, payroll/payslip hoặc trang phê duyệt từ đầu.
- Không đưa toàn bộ POS-06, HRM-01/04/05/06 vào phạm vi xây lại; chỉ sửa điểm tích hợp bắt buộc có kiểm thử hồi quy.
- Không tạo portal khách hàng. POS-07 vẫn là màn hình phụ tại cửa hàng trong phiên nội bộ.
- Không thêm voucher, hàng bán lẻ ngoài sách, tự động phân ca, mẫu ca hay chuyển tiền ra tự động chỉ vì Figma có affordance tương ứng.
- Không tự quyết định các công thức tài chính đang bị P0 chặn; không đánh dấu tài liệu này là Accepted.

## 2. Nguồn và độ tin cậy

### Nguồn nghiệp vụ

- [SDD workflow](../guides/SDD_WORKFLOW.md), [Feature catalog](../FEATURE.md), [business rules](../requirements/BUSINESS_RULES.md), [workflows](../requirements/WORKFLOWS.md), [open questions](../OPEN_QUESTIONS.md).
- [PDR-003](../decisions/PDR-003-rental-and-membership-policy.md), [PDR-005](../decisions/PDR-005-title-edition-copy-identification.md), [PDR-006](../decisions/PDR-006-simple-staff-payroll-and-cash.md), [PDR-007](../decisions/PDR-007-dual-channel-book-copy-availability.md), [PDR-008](../decisions/PDR-008-canonical-role-identifiers.md), [PDR-009](../decisions/PDR-009-periodic-hrm-requests-payroll-and-direct-onboarding.md).
- [ADR-007 — quyền động](../decisions/ADR-007-dynamic-role-permissions-and-immediate-config.md), [roles](../product/ROLES.md), [spec HRM-02/03](../specs/SHIFT-001-ATT-001-figma-hrm-redesign.md), [spec lịch sử khách hàng](../specs/CUS-003-customer-history-obligations.md).

Các spec UI chỉ cho phép UI/fixture; không phải phê duyệt API và policy backend. Người dùng xác nhận giữ lịch tuần ngoài scope theo PDR-006; HRM-02 tiếp tục fixture-only, không tạo API/consumer roster. PDR-009 cho phép payroll theo kỳ nhưng không tạo lifecycle khóa bảng công riêng; M8 chỉ nối công theo ca với payroll đã có. Không dùng `docs/legacy/` làm yêu cầu.

### Đối chiếu Figma trực tiếp

Đã đọc metadata và screenshot của đủ 10 frame dưới đây qua MCP. Link người dùng cung cấp có node `32:6228`, thực tế là **Quên / Đặt lại mật khẩu** trong trang backup; đã tìm frame nghiệp vụ trên hai trang hiện hành POS và HRM.

| Màn hình     | Figma node                                                                                      | Route frontend hiện có                            | Page/component thực tế                                |
| -------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------- |
| `SCR-POS-01` | [326:3050](https://www.figma.com/design/ylSYDMUTYepn3GJ8eyeImv/Cloud-Bookstore?node-id=326-3050) | `/pos/shift`                                      | `PosShiftPage`                                        |
| `SCR-POS-02` | [326:1532](https://www.figma.com/design/ylSYDMUTYepn3GJ8eyeImv/Cloud-Bookstore?node-id=326-1532) | `/pos`, tab `sale`                              | `PosWorkspacePage` → `PosSalePanel`                |
| `SCR-POS-03` | [326:2774](https://www.figma.com/design/ylSYDMUTYepn3GJ8eyeImv/Cloud-Bookstore?node-id=326-2774) | `/pos`, tab `rental`                            | `PosRentalPanel`                                      |
| `SCR-POS-04` | [326:2530](https://www.figma.com/design/ylSYDMUTYepn3GJ8eyeImv/Cloud-Bookstore?node-id=326-2530) | `/pos`, tab `renewal`                           | `PosRenewalPanel`                                     |
| `SCR-POS-05` | [326:2257](https://www.figma.com/design/ylSYDMUTYepn3GJ8eyeImv/Cloud-Bookstore?node-id=326-2257) | `/pos`, tab `return`                            | `PosReturnPanel`                                      |
| `SCR-POS-07` | [326:1684](https://www.figma.com/design/ylSYDMUTYepn3GJ8eyeImv/Cloud-Bookstore?node-id=326-1684) | `/pos/customer-display`                           | `PosCustomerDisplayPage` → `PosCustomerDisplay`    |
| `MOD-POS-01` | [326:1433](https://www.figma.com/design/ylSYDMUTYepn3GJ8eyeImv/Cloud-Bookstore?node-id=326-1433) | Modal trong `/pos`; không có route riêng       | `QuickSeriesPickerModal`                              |
| `MOD-POS-02` | [326:1384](https://www.figma.com/design/ylSYDMUTYepn3GJ8eyeImv/Cloud-Bookstore?node-id=326-1384) | Modal trong tab `return`; không có route riêng | `DamageReviewModal`                                   |
| `SCR-HRM-02` | [326:6498](https://www.figma.com/design/ylSYDMUTYepn3GJ8eyeImv/Cloud-Bookstore?node-id=326-6498) | `/hr/shifts`                                      | `ShiftRecordsPage` → `WeeklyRoster`                |
| `SCR-HRM-03` | [326:6726](https://www.figma.com/design/ylSYDMUTYepn3GJ8eyeImv/Cloud-Bookstore?node-id=326-6726) | `/hr/attendance`                                  | `AttendancePage` → `IntegratedAttendanceWorkspace` |

Các tab POS đang dùng React state, chưa phải `/pos/sale`, `/pos/rental`… Không tạo các route giả trong kế hoạch nối API. Có thể bổ sung query string `?tab=return&rentalId=...` nếu cần mở phiếu từ trang khác, vẫn giữ `/pos`. `/hr/attendance/personal` đang bị deny cho cả ba role; giữ nguyên ranh giới này.

### Bằng chứng mã nguồn

Đường dẫn sau tính từ repository root:

| Nguồn                                                                                                                                                                        | Kết quả khảo sát                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/frontend/src/features/pos/pages/PosWorkspacePage.tsx` và `components/Pos{Sale,Rental,Renewal,Return}Panel.tsx`                                                      | Header ca, sách, khách, phí và kết quả giao dịch còn lấy fixture/local state; không có service/hook nghiệp vụ tương ứng. Đổi tab có thể unmount panel và mất draft local.                                                                                 |
| `app/frontend/src/features/pos/pages/PosShiftPage.tsx`                                                                                                                      | Tiền đầu ca, số dư, sổ quỹ là mẫu; mở/đóng ca đổi state; rút tiền két chưa thực hiện.                                                                                                                                                                       |
| `app/frontend/src/features/pos/components/PosCustomerDisplay.tsx`                                                                                                           | QR là icon; `BroadcastChannel` nhận `POS_DISPLAY_SUCCESS` rồi hiển thị thành công mà chưa xác nhận backend.                                                                                                                                                      |
| `app/frontend/src/features/pos/components/buyback/pos-buyback.api.ts` và `app/backend/src/Services/CustomerBuybackService.cs`                                            | POS-06 đã có API tạo/hoàn tất thu mua và payment; cần giữ luồng này khi sửa picker/payment/két.                                                                                                                                                                    |
| `app/backend/src/Controllers/BookCopiesController.cs`, `BookSeriesController.cs`, `CustomersController.cs`, `CustomerHistoryController.cs`, `SettingsController.cs` | Có sẵn lookup CopyBarcode, tìm sách/bộ, khách, lịch sử/nghĩa vụ và chính sách.                                                                                                                                                                                     |
| `app/backend/src/Models/` và `Data/AppDbContext.cs`                                                                                                                      | Có bảng sale/rental/extension/return/payment/cash/work record và index; chưa thấy controller/service thực hiện bán, thuê, trả, ca két, điểm danh hoặc lịch tuần trong tập Controllers/Services đã khảo sát. Có model không đồng nghĩa có luồng API. |
| `app/backend/src/Services/ApprovalServices/DamagePenaltyApprovalService.cs`                                                                                                 | Có tạo/đọc/duyệt hư hỏng trên `RentalLine`; chưa gắn với return settlement. Tạo lại đang reset duyệt; amount nhận từ client; timestamp/requester trả về chưa phản ánh một yêu cầu độc lập.                                                        |
| `app/backend/src/Services/ApprovalServices/DisposalReversalApprovalService.cs`                                                                                              | Luồng đảo hiện ghi nhận yêu cầu/quyết định bằng audit; chưa thực hiện đảo tiền, trạng thái sách và chi tiêu của hóa đơn.                                                                                                                              |
| `app/frontend/src/features/hr/components/WeeklyRoster.tsx`, `IntegratedAttendanceWorkspace.tsx`                                                                           | Lịch tuần, giờ máy chủ, chỉ số công và check-in/out là mẫu. Phạm vi cá nhân hiện lọc theo tên và có fallback nhân viên; không dùng cách này cho dữ liệu thật.                                                                                       |
| `app/backend/src/Controllers/{Employees,HrRequests,HrPayroll,HrPayslips}Controller.cs`                                                                                      | Đã có hồ sơ/ca gần đây của nhân viên, đơn giải trình, payroll và payslip. Không cần viết lại các module này.                                                                                                                                              |
| `app/backend/src/Services/HrRequestService.cs`, `HrPayrollService.cs`                                                                                                     | Duyệt giải trình đã sửa work record; có nhánh tính OT vượt 300 phút cố định. Khởi tạo payroll tổng hợp work records, chưa yêu cầu một bảng công đã khóa độc lập.                                                                                 |
| `app/backend/src/Services/RolePermissionService.cs` và `app/frontend/src/routes/screen-access.policy.ts`                                                                 | Danh mục quyền backend có allowlist tên controller. Controller mới cần đăng ký; UI policy hiện chưa biết các operation mới.                                                                                                                                       |
| `docs/plans/todo.md`                                                                                                                                                        | Một số task công/lương ghi DONE theo evidence payroll; không dùng trạng thái này thay cho kiểm chứng API check-in/out/lịch thực sự tồn tại. Không sửa trạng thái cũ chỉ từ khảo sát này.                                                             |

Đây là khảo sát tĩnh và đối chiếu thiết kế, chưa phải kết quả chạy endpoint, migration hoặc E2E với PostgreSQL/ngân hàng thật.

## 3. Các cách tiếp cận

| Phương án                                        | Ưu điểm                                                      | Đánh đổi                                                                                                  | Đánh giá                                                                   |
| --------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| A. Chỉ thay fixture bằng các API đọc đang có | Nhanh để hiển thị dữ liệu thật                           | Không hoàn tất được giao dịch, thanh toán hoặc check-in; frontend vẫn tự quyết định nghiệp vụ | Chỉ dùng trong slice đọc ban đầu, không đáp ứng toàn bộ yêu cầu |
| B. Mở rộng backend hiện có theo luồng dọc     | Tái sử dụng model/service, giao dịch DB chung, ít đổi UI | Cần bổ sung ràng buộc đồng thời, snapshot và trạng thái còn thiếu                                 | **Khuyến nghị**                                                       |
| C. Viết subsystem POS/HR riêng rồi đồng bộ    | Có thể tách đội triển khai                                | Nhân đôi payment, khách, công và quyền; tăng rủi ro lệch số liệu                                  | Không phù hợp quy mô một cửa hàng                                      |

**Lựa chọn của người viết:** B, theo quyền tự sắp xếp module người dùng đã giao. Chưa coi đây là sự phê duyệt của người dùng đối với các policy còn mở.

## 4. Ràng buộc và quyết định phải chốt

| Vấn đề                                                  | Căn cứ                                                                                           | Đề xuất trong design                                                                                                                                                                                                                        | Gate trước thực thi                                                                                               |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Đơn giá/chu kỳ thuê và làm tròn tiền              | `OQ-003` Resolved; `BR-RENT-009`, `BR-GEN-010`                            | Đọc `RentalRate` trên từng `BookCopy`; tính theo mỗi 24 giờ thực tế, phần lẻ làm tròn lên; tiền lẻ VNĐ làm tròn lên thành VNĐ nguyên                                      | Backend snapshot policy/rate trên quote; không hardcode từ fixture                                           |
| Mức hư hỏng, tỷ lệ bồi thường và trạng thái sách | `OQ-004` Resolved; `BR-DAMAGE-001`                                       | Query `PenaltyPct`/`CopyStatusAfter` từ `damage_levels` lúc tạo quote; bồi thường dựa giá bán thực tế theo tình trạng; thiếu config thì chặn, không dùng seed fallback | Snapshot cấu hình và assessment theo revision                                                               |
| PayOS, xác thực/retry/đối soát                     | `OQ-006` Resolved; `ADR-008`                                              | PayOS tiền vào; chữ ký HMAC-SHA256; inbox bền vững trước ACK; retry lỗi tạm thời; mismatch/late event Admin reconciliation; payout ngoài scope                         | Đối chiếu hợp đồng PayOS chính thức trước khi release                                                       |
| Hạn thuê                                                 | `BR-MEMBER-004/005/006` Accepted                                                                 | Thường 3 bản/14 ngày, Bạc 5/21, Vàng 8/30; từ policy được backend đọc. Sửa text 16/24/36 ngày trong Figma                                                                                                                        | Không lấy số trên Figma thay rule Accepted                                                                       |
| Gia hạn phiếu đã quá hạn                             | `BR-RENT-007` Accepted                                                                           | Chặn dù Figma minh họa cho gia hạn kèm phạt. Tối đa 2 lần × 7 ngày; không thu phí ngay                                                                                                                                            | Spec phải bám rule Accepted                                                                                        |
| Hết cọc và mất sách                                   | `RETURN-004`, `BR-RETURN-003`, `BR-LOST-001`; Figma khác tài liệu                         | Không mặc định “hết cọc thì miễn thu thêm”. Thiết kế hỗ trợ thu bổ sung. Mất sách không bị thu giá trị cuốn lần hai; các nghĩa vụ áp dụng theo rule/spec              | Chốt rule lost-book và OQ-005/008 trước khi hoàn tất nhánh refund/chi tiền                                   |
| Cọc trên 1 triệu                                        | `BR-RENT-002` Proposed                                                                           | Đề xuất yêu cầu CCCD + địa chỉ, không tự thêm Admin approval. UI hiện đang chặn bằng thông báo cần Admin                                                                                                                     | Duyệt rule trong spec; bỏ kiểm tra tự đặt trong fixture                                                        |
| PIN Admin tại quầy                                       | Figma MOD-POS-02; backend chưa có cơ chế xác thực PIN Admin đủ tin cậy                    | Mặc định dùng Admin session thật ở trang phê duyệt; Cashier gửi yêu cầu và chờ. Không cho nhập bốn ký tự là duyệt                                                                                                          | Giữ nhánh duyệt tại chỗ disabled nếu chưa có ADR re-auth riêng; có thể dùng một phiên Admin độc lập |
| Lịch tuần                                                | PDR-006 loại trừ; người dùng xác nhận không mở rộng scope                                | Giữ UI/fixture; không tạo API, mutation hoặc consumer roster. Schema đã được áp dụng từ Task 0 và sẽ giữ nguyên/dormant                                                                                                         | Đã chốt; muốn mở rộng sau này cần PDR/spec mới                                                                |
| Ca qua ngày, giờ cho phép điểm danh, cách tính OT   | `OQ-010` P1                                                                                      | Tách lịch dự kiến khỏi công thực tế; server timestamp; không tự chuẩn hóa mọi ca thành 300 phút                                                                                                                                 | Có thể làm đọc; cần policy trước mutation/hoàn tất M8                                                      |
| Khóa/mở bảng công, thay công sau trả lương         | PDR-009 + UI HRM-03; không có decision cho kỳ công riêng                                      | Dùng lifecycle payroll hiện có; không thêm attendance-period lock; không sửa kỳ đã duyệt/đã trả, draft bị stale khi source đổi                                             | Giữ trong contract payroll đã có; không tạo schema/guard kỳ công mới                                         |
| Chi tiền mặt vượt két                                 | `OQ-008` P1                                                                                      | Đề xuất chặn và yêu cầu xử lý nạp quỹ/ngoại lệ Admin có audit                                                                                                                                                                    | Chốt trước hoàn tất refund, thu mua, payout/rút két                                                           |
| Phương thức hoàn cọc                                  | `OQ-005` P1                                                                                      | Transfer OUT ghi nhận giao dịch đã thực hiện ngoài hệ thống và reference; không dùng webhook IN để xác nhận OUT                                                                                                                | Chốt quyền/phương thức trước hoàn tất M6                                                                    |
| Mốc nhận trả và phí lúc chờ duyệt                  | Chưa có rule đủ rõ cho return draft so với nhận sách thực tế                             | Command nhận trả khóa mốc server khi đủ disposition; không cộng thời gian chờ xử lý nội bộ vào thời gian khách thuê                                                                                                      | Được ghi nhận trong spec RETURN; OQ-003 đã chốt chu kỳ tính phí                                               |
| Nhiều thu ngân dùng một két                           | Một cash session đang mở; UI có scope cá nhân nhưng chưa có quyền tham gia két cụ thể | Đề xuất mọi A/C có quyền cash được ghi giao dịch của mình vào két chung; người mở/Admin xem sổ chi tiết và đóng ca                                                                                                       | Duyệt scope trong spec CASH/RBAC trước M2                                                                         |
| Xuất bảng công                                          | `OQ-012` P2                                                                                      | Bắt đầu bằng CSV theo cột đang hiển thị, cùng data scope                                                                                                                                                                              | Chốt mẫu trước UAT; không dựng Excel/PDF phức tạp trước                                                    |

Không thay đổi ADR/PDR cũ hoặc tự đánh dấu OQ resolved trong đợt phân tích. Các hàng “đề xuất” dưới đây là thiết kế điều kiện; vùng có P0 chưa đủ điều kiện để viết spec Accepted hay code.

## 5. Hợp đồng dùng chung

### Quyền và dữ liệu

- Chỉ ba mã role `ADMIN`, `CASHIER`, `INVENTORY_MANAGER` theo PDR-008. Các bảng API dùng ký hiệu **A** = Admin, **C** = Cashier, **I** = Inventory; đây là quyền mặc định, backend còn kiểm tra operation permission theo ADR-007.
- Mọi actor/employee khi thao tác bản thân lấy từ JWT subject. Không tin `employeeId`, `approvedBy`, `createdBy`, `isAdmin` do frontend gửi.
- Các API lịch/công `scope=mine` lọc tại DB; `scope=store` Admin-only. Không tải dữ liệu toàn cửa hàng rồi lọc tên trên frontend. Summary, export và options cũng phải cùng phạm vi.
- POS đọc/ghi trong transaction context và người được phân công. Chi tiết chứng từ, payment, display không được truy cập chỉ bằng cách đoán UUID. Cash session chung của cửa hàng khác với công cá nhân.
- Đăng ký controller/action mới vào catalog `RolePermissionService`, metadata `[Permission]`, UI `screen-access.policy.ts` và mapping quyền thao tác. Quyền mới sau khi đã lưu RBAC matrix mặc định bị từ chối đến khi Admin cấp; không tự cấp trong migration. Giữ tên operation ổn định.
- Quyền đọc màn HRM không đồng nghĩa cấm self check-in: bổ sung operation riêng và mapping self mutation. Duyệt ngoại lệ, sửa công nhạy cảm, công bố lịch, khóa/mở công chỉ Admin theo phạm vi đề xuất; không tạo role “Quản lý”.

### Tiền, thời gian, retry và lỗi

- Số tiền VNĐ nguyên dùng `long` backend; DTO dùng số nguyên trong giới hạn an toàn JavaScript. Backend tính giá/giảm/cọc/tổng, frontend chỉ định dạng và preview. Không nhận total/discount/penalty client như số tiền đã xác nhận.
- CopyBarcode định danh bản vật lý. ISBN chỉ chọn ấn bản; ID tập hoặc số lượng không thay CopyBarcode trong giỏ bán/thuê/trả.
- Timestamp sự kiện lưu UTC, trả ISO 8601 có offset; ngày làm/tuần hiển thị theo `Asia/Ho_Chi_Minh`. Không gửi đồng hồ client làm thời điểm check-in, payment success hay ngày trả thực tế.
- Command tạo chứng từ, thu/chi, gia hạn, settlement, check-in/out nhận `Idempotency-Key`. Cùng actor/operation/key và cùng payload trả lại kết quả cũ; cùng key khác payload trả `409`. Phải lưu hash và kết quả bền vững trong DB, kể cả case timeout sau commit. `PaymentModel.IdempotencyKey` hiện có chỉ giải quyết một phần, chưa đủ cho tất cả command.
- Dùng version tăng đơn điệu trên aggregate; command sửa draft/đóng ca/gia hạn/settle gửi `expectedVersion`. Backend trả `409` khi stale; UI tải lại và yêu cầu người vận hành xem thay đổi. Tắt nút khi pending chỉ là UX, không thay DB lock.
- `400` cho input không hợp lệ; `401/403` cho session/quyền; `404` cho tài nguyên không có trong phạm vi được đọc; `409` cho trạng thái/khóa/version/idempotency xung đột. Giữ status và message qua service; bổ sung `code`, lỗi theo dòng/field khi cần. Không retry mutation thiếu key; refresh CSRF/session phải phát lại đúng key.
- API đọc danh sách có pagination/filter giới hạn; API chi tiết trả `allowedActions`, `blockedReasons` để UI giải thích. Không fallback sang fixture khi request thật lỗi.

Ví dụ kiểm tra luồng tiền, giả sử quote backend đã được duyệt: bán giá 80.000đ cho hạng Bạc giảm 5% thì phải thu 76.000đ; khách đưa 100.000đ, thối 24.000đ, ledger cash IN chỉ 76.000đ. Hai bản thuê giá 80.000đ và 100.000đ có tổng cọc 180.000đ ở mọi hạng. Khi trả, nếu nghĩa vụ đã chốt là 50.000đ thì cash OUT hoàn 130.000đ; không tạo thêm cash IN 50.000đ vì khoản đó đã giữ từ cọc. Nếu nghĩa vụ hợp lệ là 200.000đ thì thu bổ sung 20.000đ và không hoàn cọc. Đây là ví dụ phân bổ tiền, không chốt công thức tính phí đang chờ OQ.

### Nhất quán và khóa bản sách

1. Dùng transaction PostgreSQL và khóa hàng bản sách theo thứ tự ID cố định. Cả bán, thuê, kiểm kê và xuất kho phải kiểm tra cùng trạng thái/claim trước ghi.
2. Index unique sale line và rental line hiện là hai index riêng: không ngăn cùng một copy xuất hiện đồng thời ở một sale draft và một rental draft. Cần một nguồn giữ bản chung cho cả hai kênh.
3. Đề xuất bảng `BookCopyReservation` khóa duy nhất theo `CopyId`, có owner document/type, holder, expiry và version. Scan/add-line claim nguyên tử; bỏ dòng/hủy/hết hạn release; finalize phải recheck claim còn hiệu lực. Lookup đọc không tạo reservation.
4. TTL là policy kỹ thuật phải được đặc tả; không lấy mặc định “5 phút” trên Figma thành quyết định đã duyệt. Giữ claim trong thời gian payment request còn hợp lệ, không release sớm khi ngân hàng còn có thể xác nhận hợp lệ. Thanh toán trễ sau release luôn vào đối soát, không chiếm lại sách đã bán cho đơn khác.
5. Unique/check constraints và DB transaction là lớp bảo vệ cuối; Redis chỉ hỗ trợ nếu cần, không là nguồn sở hữu duy nhất. Không tự thêm trạng thái kho “đang ở giỏ” vào enum nếu reservation đã đủ.
6. Thành công sale/deposit/return phải cập nhật ledger, chứng từ, bản sách, chi tiêu thành viên và audit trong cùng transaction. Tạo outbox cùng transaction; in hóa đơn/gửi tin lỗi không đảo giao dịch thành công.

Khi hủy/hết hạn draft, phải xử lý cả active line index: dòng sale nháp có thể xóa trong transaction kèm audit hủy; dòng rental chuyển CANCELLED. Chỉ xóa reservation mà để sale line ACTIVE hoặc rental line PENDING_DEPOSIT sẽ vẫn chặn giao dịch tiếp theo. Không dùng REVERSED để mô tả dòng nháp chưa từng bán; enum này dành cho đảo dòng đã thanh toán.

## 6. Module và danh sách API

**Quy ước:** tất cả path bên dưới có prefix `/api`; **Có** = đã tìm thấy controller, **Mới** = đề xuất xây mới, **Mở rộng** = giữ endpoint hiện có và bổ sung hành vi/contract có kiểm soát. Endpoint đề xuất chưa tồn tại không được quảng bá là đã chạy.

### M1 — Tra cứu và bộ chọn nhanh

| API                                                                                                  | Hiện trạng      | Input → output/chức năng                                                                                                                             | Nối UI / quyền mặc định                                                        |
| ---------------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `GET /book-copies/by-barcode/{copyBarcode}`                                                        | Có               | Barcode → copy, edition/title/series, Grade, giá bán/thuê, kênh, trạng thái; giữ ẩn giá vốn theo quyền                                      | POS-02/03, A/C; I dùng tra cứu kho hiện có                                      |
| `GET /book-copies`                                                                                 | Có               | `SeriesId/TitleId/EditionId/Status/Availability`, phân trang → danh sách bản                                                                      | Picker bán, A/C; không dùng filter equality `SALE_ONLY` để bỏ sót `BOTH` |
| `GET /book-series`, `GET /book-series/{id}`                                                      | Có               | Tìm tên bộ → bộ và danh sách đầu sách/tập                                                                                                    | MOD-POS-01, A/C/I                                                                   |
| `GET /book-titles`, `GET /editions`                                                              | Có               | Tập và các ấn bản ứng viên; tham số chính xác theo OpenAPI hiện hành                                                                        | Chọn đúng edition trong MOD-POS-01, A/C/I                                        |
| `GET /customers`, `GET /customers/{id}`, `POST /customers`, `GET /customers/check-duplicate` | Có               | Tìm theo query hiện hữu; chọn/tạo nhanh hồ sơ, phát hiện trùng; không yêu cầu khách vãng lai tạo hồ sơ                                | POS-02/03, A/C; giữ quyền scope hiện có của module khách                      |
| `GET /customers/{id}/history/summary`                                                              | Có               | Nghĩa vụ/lịch sử dùng để hỗ trợ nhân viên; không dùng cache này thay kiểm tra điều kiện thuê trong command                           | POS-03/04/05, A/C                                                                   |
| `GET /settings/membership-policy`, `GET /settings/rental-policy`                                 | Có               | Chính sách và version; không dùng DTO tích hợp Admin chứa secret để hiển thị QR                                                             | POS-02/03/04/05, A/C                                                                |
| `GET /pos/series/{seriesId}/picker`                                                                | Mới              | `mode` là `sale` hoặc `buyback`, trang/khoảng tập → title/edition options, tồn khả dụng, missing volumes, gợi ý giá đã được phép | MOD-POS-01, A/C; I chỉ mode thu mua theo quyền                                    |
| `POST /rentals/eligibility`                                                                        | Mới, M5 sở hữu | `customerId`, CopyBarcode[], số ngày → hạn mức đang dùng/còn lại, nợ/quá hạn, yêu cầu hồ sơ, blocking reasons                         | POS-03, A/C                                                                         |

**MOD-POS-01 có hai ngữ cảnh phải tách rõ:** Figma là picker **thu mua**, nhưng source còn mở nó từ giỏ **bán**. Một callback chung đang truyền giá mua dự kiến vào màn bán dưới dạng preview; không được biến dữ liệu đó thành sale line thật.

- `buyback`: chọn tập → bắt buộc chọn đúng `EditionId` khi có nhiều ứng viên; bung draft từng dòng, giữ Grade/giá mua/giá bán dự kiến. Chưa tạo copy/barcode/payment; hoàn tất thu mua tiếp tục dùng API POS-06 hiện có.
- `sale`: chọn tập → chọn **CopyBarcode cụ thể** còn bán được; hiển thị giá bán backend, không dùng agreed buy price. Apply gọi add-lines của M4 và giữ bản nguyên tử; thiếu tập báo rõ, không tự thay ấn bản/bản khác.
- Giữ khung modal; thay title/field theo context. Tồn chỉ là preview; add-lines revalidate. Không cần module combo bán nguyên bộ trong đợt này.

### M2 — Ca két và sổ quỹ

`CashSessionModel` đã có `OPEN`, `PENDING_VARIANCE_APPROVAL`, `CLOSED`; chưa có API vận hành. Một cửa hàng có một két đang hoạt động, không phải mỗi nhân viên một két. Bản ghi công cá nhân và cash session không tự tạo/đóng lẫn nhau.

**Phạm vi đề xuất cho két chung:** `OpenedBy` là người chịu trách nhiệm ca. Mọi A/C có operation cash tương ứng được thu/chi cho chứng từ mình được phép vận hành vào session OPEN hiện tại; mỗi payment vẫn lưu actor riêng. Chỉ người mở ca hoặc Admin được xem ledger/biên bản chi tiết và yêu cầu đóng ca; Admin khác người gửi mới duyệt chênh lệch. Thu ngân khác chỉ đọc ID/trạng thái ca và blocked reason cần cho POS header, không nhận số liệu quỹ/lương của người khác. Rút/nộp két có quyền riêng, theo quy trình ngoại lệ đã duyệt; quyền được ghi payment không tự cấp quyền rút/đóng két. Không cần bảng phân công két mới trong proposal này. Đây là lựa chọn thiết kế cần duyệt ở gate CASH/RBAC, không phải quyền đã tồn tại.

| API                                          | Hiện trạng          | Input → output/chức năng                                                                                                                              | Nối UI / quyền                                                    |
| -------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `GET /cash-sessions/current`               | Mới                  | Két hiện hành hoặc `null`; actor/giờ mở, quyền thao tác, version; số dư chỉ trả cho người mở/Admin. POS header lấy summary tối thiểu | POS-01 và header `/pos`, A/C theo phạm vi                       |
| `POST /cash-sessions`                      | Mới                  | Tiền đầu ca, kiểm đếm tùy chọn + key → session OPEN; chống hai lần mở đồng thời                                                           | Nút Mở ca, A/C được phân công                                |
| `GET /cash-sessions/{id}`                  | Mới                  | Chi tiết và số dư backend                                                                                                                            | POS-01, người vận hành session/Admin                            |
| `GET /cash-sessions/{id}/ledger`           | Mới                  | Trang, loại thu/chi, thời gian → dòng payment thành công + chứng từ nguồn                                                                       | Sổ quỹ POS-01, scope session; ẩn chi tiết lương người khác |
| `POST /cash-sessions/{id}/close`           | Mới                  | Kiểm đếm theo mệnh giá, giải trình, expectedVersion + key → số dư đóng, chênh lệch, trạng thái                                           | Dialog đóng ca POS-01, người vận hành/Admin                   |
| `POST /cash-sessions/{id}/variance-review` | Mới                  | Duyệt/từ chối, lý do + version → quyết định/audit                                                                                                | POS-01 Admin; có thể liên kết trang approvals sau               |
| `POST /cash-sessions/{id}/cash-movements`  | Mới, có gate OQ-008 | Nạp/rút/nộp quản lý, số tiền, lý do, tham chiếu; ngoại lệ cần approval → chứng từ quỹ và ledger entry                                   | Nút Rút tiền két, A/C tạo; A duyệt ngoại lệ                 |
| `GET /cash-sessions/{id}/handover`         | Mới                  | Dữ liệu biên bản immutable để frontend in                                                                                                          | POS-01, scope session                                               |

**Luồng:** `chưa mở → OPEN → CLOSED` khi cân bằng; nếu lệch: `OPEN → PENDING_VARIANCE_APPROVAL → CLOSED` sau Admin duyệt. Khi từ chối, giữ pending và cho gửi lại giải trình/biên bản bằng command có version; không cho nhận thu/chi mới. Sửa tiền sau đóng dùng chứng từ điều chỉnh, không mở lại hàng payment cũ.

Đóng ca khóa cash session trước khi tính số dư và commit. Mọi nguồn chi/thu tiền mặt phải khóa cùng session và yêu cầu `OPEN`, bao gồm thu mua, payroll, refund và rút tiền; tránh giao dịch chen vào sau snapshot. Số dư = đầu ca + payment cash IN thành công − cash OUT thành công ± điều chỉnh được duyệt; không cộng tiền khách đưa mà bỏ tiền thối. Kiểm đếm lưu chi tiết, server tự tính tổng.

**Lưu ý schema:** `uq_cash_single_open` hiện unique theo `Status` với filter khác CLOSED, vẫn cho phép một OPEN và một PENDING cùng tồn tại. Cần migration ràng buộc duy nhất trên toàn tập session chưa kết thúc, kiểm tra dữ liệu sẵn có trước tạo constraint; pending không được lách bằng mở ca mới.

### M3 — Thanh toán và màn hình phụ

| API                                         | Hiện trạng | Input → output/chức năng                                                                                                                                                                              | Nối UI / quyền                                                        |
| ------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `POST /payments`                          | Mới         | Loại chứng từ + ID, method, cashReceived khi cash, version + key; amount lấy từ chứng từ → payment/request                                                                                       | POS-02/03/05, A/C theo source                                           |
| `GET /payments/{id}`                      | Mới         | Trạng thái, amount, reference, hết hạn, QR public data, source/version; scope theo chứng từ                                                                                                        | `PosPaymentPanel`, POS-07                                             |
| `POST /payments/{id}/cancel`              | Mới         | Hủy request chưa thành công + key/version; không sửa payment thành công                                                                                                                          | POS-02/03, người tạo/A                                               |
| `POST /payments/{id}/sync`                | Mới         | Yêu cầu backend đọc trạng thái payment link PayOS theo `orderCode`/`paymentLinkId`, không tin trạng thái từ trình duyệt; chỉ xử lý như webhook hợp lệ hoặc đưa vào đối soát | POS-02/03/05, A/C có quyền chứng từ; fallback khi webhook bị trễ  |
| `POST /payments/{id}/confirm-outgoing`    | Mới         | Reference, bằng chứng được kiểm chứng và xác nhận chi ngoài hệ thống; source/amount lấy server                                                                                             | Refund transfer POS-05; A/C theo quyền chi                             |
| `GET /payments/reconciliation`            | Mới         | Danh sách sai số tiền, sai reference, trễ/trùng cần xử lý                                                                                                                                        | Admin; hỗ trợ thanh toán, không thêm màn lớn vào scope          |
| `POST /payments/{id}/reconcile`           | Mới         | Quyết định Admin, lý do, provider event và version                                                                                                                                                  | Admin-only, `ADR-008`                                                    |
| `POST /webhooks/payos`                    | Mới         | PayOS callback → kiểm chữ ký `ChecksumKey`, lưu inbox/match/reconcile idempotent; endpoint anonymous, không CSRF                                                                                 | Server-to-server; URL HTTPS công khai, không dùng cookie nhân viên |
| `GET /pos/customer-display?paymentId=...` | Mới         | Projection của request bán cụ thể: dòng sách, tổng, giảm, QR, expiry, status; không có CCCD/địa chỉ/secret                                                                                  | POS-07 trong phiên nội bộ A/C được phép đọc source             |

Cash `POST /payments` xác nhận nhận tiền và finalize nghiệp vụ trong một transaction; không có bước frontend tự đặt `SUCCEEDED`. Với VietQR qua **PayOS**, tạo `PENDING`, webhook PayOS hợp lệ mới `SUCCEEDED` và finalize sale/activate rental/settle charge. Request hết hạn/hủy không được hoàn tất từ tín hiệu client. Cấu hình demo trong Settings không chứng minh tích hợp ngân hàng đã có và không được là nơi lưu khóa PayOS.

#### M3.1 — Quyết định tích hợp PayOS thật

Phạm vi PayOS trong đợt này là **nhận tiền vào** cho bán tại quầy, tiền cọc thuê và khoản thu bổ sung khi trả sách. `PAY-006`/`BR-PAY-005` vẫn áp dụng: hoàn cọc, hoàn tiền đảo giao dịch và chi lương qua chuyển khoản được nhân viên thực hiện bên ngoài hệ thống, sau đó ghi nhận reference/bằng chứng bằng luồng `confirm-outgoing`; không gọi payout PayOS và không phát sinh webhook OUT trong scope này.

Backend sở hữu toàn bộ cuộc gọi PayOS. Adapter `PayOsPaymentGateway` dùng typed `HttpClient` tới `https://api-merchant.payos.vn`, ký request tạo link bằng HMAC-SHA256 theo quy tắc PayOS và xác thực mọi callback bằng `ChecksumKey`. Không gửi `ClientId`, `ApiKey`, `ChecksumKey`, payload ký, hoặc endpoint merchant API vào Vite, browser storage, contract public hay Git. Không tin `amount`, `orderCode`, `status`, query string hay chữ ký do frontend gửi.

| Cấu hình backend/secret manager | Ý nghĩa và quy tắc                                                                                                                                   |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PayOS__ClientId`               | Client ID của payment channel; secret backend-only.                                                                                                     |
| `PayOS__ApiKey`                 | API key gọi API PayOS; secret backend-only.                                                                                                             |
| `PayOS__ChecksumKey`            | Khóa ký/kiểm chữ ký; secret backend-only, không log.                                                                                               |
| `PayOS__WebhookUrl`             | URL HTTPS công khai, ví dụ `https://api.ten-mien-cua-ban.vn/api/webhooks/payos`; được đăng ký/xác nhận với PayOS qua `/confirm-webhook`. |
| `PayOS__ReturnUrl`              | URL frontend công khai, ví dụ `https://app.ten-mien-cua-ban.vn/pos/payment-return`; chỉ thông báo cho trình duyệt khách.                      |
| `PayOS__CancelUrl`              | URL frontend công khai, ví dụ `https://app.ten-mien-cua-ban.vn/pos/payment-cancel`; chỉ thông báo hành động hủy ở trình duyệt.            |
| `PayOS__PaymentExpiryMinutes`   | Thời hạn payment link, đặt `15`; backend tính `expiredAt` bằng thời gian server UTC.                                                          |

Ở local, `localhost` dùng được cho API/UI của máy phát triển nhưng PayOS không gọi được vào webhook đó. Dùng một domain HTTPS ngrok cố định cho backend, chẳng hạn `https://<static-domain>.ngrok-free.dev/api/webhooks/payos`. Nếu muốn điện thoại khách mở được Return/Cancel trong local, public domain đó phải đi qua reverse proxy tới cả Vite route và `/api`; không dùng `localhost` của máy developer làm ReturnUrl cho điện thoại khách. Tên domain có thể cố định, nhưng tunnel vẫn phải đang chạy. Không commit URL tunnel hoặc bất kỳ secret nào vào `appsettings*.json`; local đặt bằng user-secrets/secret manager hoặc environment của tiến trình.

`/pos/payment-return` và `/pos/payment-cancel` là public frontend routes mới, không đòi cookie phiên POS và chỉ hiển thị thông báo trung tính: “Đã tiếp nhận kết quả, quầy đang xác nhận” hoặc “Yêu cầu đã hủy”. PayOS có thể redirect trình duyệt/điện thoại qua `returnUrl`/`cancelUrl` cùng query parameters, nhưng route này không được gọi API để finalise, không được đưa dữ liệu cá nhân/chứng từ chi tiết ra màn hình, và không được coi query `status=PAID` là bằng chứng thanh toán. POS của nhân viên và POS-07 vẫn poll backend bằng phiên nội bộ của họ.

#### M3.2 — Luồng PayOS từ tạo QR đến hoàn tất chứng từ

1. Cashier tạo/chọn chứng từ và gọi `POST /payments` với method `PAYOS_QR`; backend khóa source/quote/reservation, tự lấy amount VND nguyên và tạo `Payment=PENDING` cùng `ProviderOrderCode` duy nhất trước khi gọi ra ngoài.
2. `PayOsPaymentGateway` tạo payment link server-to-server với `amount`, `orderCode`, description không chứa dữ liệu khách nhạy cảm, `returnUrl`, `cancelUrl`, `expiredAt` và signature. Backend lưu `paymentLinkId`, `checkoutUrl`, QR payload, expiry và snapshot request. Nếu timeout sau khi gửi, retry phải tra link bằng `orderCode` trước khi tạo lại; không sinh QR/orderCode thứ hai cho cùng Payment.
3. `GET /payments/{id}`/customer display trả về QR payload, amount, reference hiển thị, expiry và status. Frontend render QR từ payload bằng thư viện QR thuần; không tự ghép VietQR, không tự định giá và không coi scan QR là đã trả tiền. POS-07 chỉ đổi UI khi API status đổi.
4. PayOS gửi `POST /api/webhooks/payos`. Endpoint kiểm chữ ký trước; sau đó kiểm `success/code`, `orderCode`, `paymentLinkId`, amount, `currency=VND`, tài khoản nhận/kênh đã cấu hình và reference. Callback test khi đăng ký webhook phải được kiểm chữ ký, lưu audit loại `PROBE` và trả 2xx, không tạo Payment hay mục đối soát giả.
5. Với callback giao dịch hợp lệ, ghi `PayOsWebhookInbox` trước khi trả 2xx: payload đã redaction/hash, `reference`, `paymentLinkId`, `orderCode`, thời điểm nhận, kết quả kiểm chữ ký và trạng thái xử lý. Unique theo provider reference; thêm unique/match guard cho `paymentLinkId`/`orderCode` để webhook retry không thể tạo thu tiền hoặc finalize lần hai.
6. Processor transactionally khóa inbox + Payment + source + reservation. Chỉ khi trạng thái/amount/source/version còn hợp lệ mới ghi payment `SUCCEEDED` và finalise chứng từ. Nếu tiền thật đã vào nhưng source đã hết hạn/hủy, amount sai, link không khớp hay claim đã bị giải phóng, giữ inbox/payment ở `RECONCILIATION_REQUIRED`; không xóa event, không chiếm lại copy và không báo khách là thất bại.
7. POS polling nhận trạng thái terminal rồi invalidate document, inventory, customer và cash projection phù hợp. `ReturnUrl`, `CancelUrl`, `BroadcastChannel`, hoặc thao tác refresh chỉ nhắc refetch; không có bất kỳ đường client nào chuyển Payment sang `SUCCEEDED`.

Hủy/hết hạn là server-side: `POST /payments/{id}/cancel` chỉ được hủy source pending, gọi PayOS cancel và chỉ release reservation sau khi trạng thái cancel/expiry được backend xác nhận. `POST /payments/{id}/sync` truy vấn PayOS với credential backend khi webhook chậm/mất; dữ liệu trả về vẫn phải qua cùng validation và inbox/finalizer, không có shortcut "mark paid". Khi PayOS/API tạm lỗi hoặc 429, giữ pending có retry/backoff và thông báo cho quầy chọn tiền mặt hoặc chờ; không tự chuyển method và không lặp tạo link vô hạn.

Các hợp đồng này bám [API PayOS](https://payos.vn/docs/api/), [webhook PayOS](https://payos.vn/docs/du-lieu-tra-ve/webhook/) và [ý nghĩa Return/Cancel URL](https://payos.vn/docs/du-lieu-tra-ve/return-url/) tại ngày khảo sát; các ràng buộc hiện là SSOT tại `ADR-008` và spec PAY. Đối chiếu lại tài liệu chính thức trước phát hành.

**Tiền đã vào nhưng chưa finalize được:** sau kiểm tra chữ ký, lưu raw event cùng định danh provider/event và kết quả xác thực vào inbox bằng một transaction độc lập, commit trước khi ACK webhook. Chỉ ACK thành công khi đã lưu bền vững; provider retry dùng unique key để không mất/trùng sự kiện. Worker hoặc bước xử lý kế tiếp mới khóa source/payment/copy/customer và thử finalize trong transaction nghiệp vụ. Nếu hết claim, source bị hủy, version/amount không khớp hoặc gặp lỗi nghiệp vụ, rollback phần finalize nhưng **không xóa/rollback bank event đã nhận**; ghi trạng thái cần đối soát và lý do trong lần lưu độc lập. Lỗi tạm thời có retry; lỗi nghiệp vụ chờ Admin, không tự nhận lại sách của đơn khác. Chỉ chuyển Payment sang SUCCEEDED cùng source finalized khi đủ điều kiện; trước đó UI thể hiện “Đã nhận tín hiệu tiền vào, cần đối soát”, không báo “ngân hàng chưa nhận tiền” hoặc “thanh toán thất bại” sai thực tế. Bank event có trạng thái xử lý riêng, không ép mọi thông tin vào enum PaymentStatus hiện có.

Payment service xác thực chính xác một nguồn phù hợp với `PaymentType` và Direction; không nhận nhiều FK tùy ý. Refund chỉ OUT, additional charge chỉ IN. Không cung cấp endpoint công khai “đánh dấu thu chuyển khoản thành công” cho Cashier.

**POS-07:** giữ `/pos/customer-display`, bổ sung `paymentId` query. Poll trạng thái khi pending (đề xuất 2–3 giây, dừng khi terminal/unmount; interval cuối cùng do builder đo tải). `BroadcastChannel` chỉ chuyển ID/nhắc refetch; không truyền quyền xác nhận thanh toán. Mở trực tiếp khi không có request hiển thị “Chưa có giao dịch”, không hiển thị giỏ mẫu. Chuyển đơn/QR mới phải đổi đúng ID và không nhận kết quả của QR cũ. Hai tab có thể cần lấy session/CSRF qua API session hiện có do `sessionStorage` riêng tab; không đưa token vào URL.

Chỉ hiển thị giao dịch bán trên POS-07 trong scope hiện tại. Payment của thu mua/payroll tiếp tục tạo từ service của chúng; không cho gọi payment generic để bỏ qua điều kiện phê duyệt nguồn.

### M4 — Bán sách tại quầy

| API                                    | Hiện trạng               | Input → output/chức năng                                                         | UI / quyền                                              |
| -------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `POST /sales`                        | Mới                       | customerId tùy chọn + key → draft, version                                       | POS-02 `/pos` tab sale, A/C                            |
| `GET /sales?status=DRAFT`            | Mới                       | Draft theo actor/scope, pagination → tiếp tục đơn                              | POS-02, A/C                                              |
| `GET /sales/{id}`                    | Mới                       | Lines, snapshot giá/hạng, tổng, payment, allowedActions                          | POS-02, scope chứng từ                                 |
| `PATCH /sales/{id}`                  | Mới                       | Đổi customerId + expectedVersion → server tính lại quote                       | Chọn khách/vãng lai POS-02                            |
| `POST /sales/{id}/lines`             | Mới                       | CopyBarcode[] + expectedVersion + key → add/claim và quote; batch atomic          | Scan và picker bán MOD-POS-01                          |
| `DELETE /sales/{id}/lines/{lineId}`  | Mới                       | Version → xóa dòng draft và release claim                                       | Nút xóa POS-02                                         |
| `POST /sales/{id}/cancel`            | Mới                       | Lý do + version/key → cancel draft, release cả payment pending/claim theo policy | POS-02                                                   |
| `GET /sales/{id}/receipt`            | Mới                       | Snapshot hóa đơn đã trả tiền; draft phải ghi rõ tạm tính                 | Preview/in POS-02                                        |
| `POST /sales/{id}/reversal-requests` | Mới + mở rộng approvals | Copy IDs cần đảo, lý do + key → yêu cầu liên kết hóa đơn gốc           | Nhánh quét nhầm trong 24h; Cashier tạo, Admin duyệt |

Thanh toán dùng M3; không tạo thêm endpoint `/sales/{id}/mark-paid`. Flow `DRAFT → PAID` chỉ sau nhận đủ tiền; `DRAFT → CANCELLED` release. Mỗi copy chỉ xuất một lần; snapshot actual selling price và giảm hạng. Cập nhật `EligibleSpend` rồi gọi logic `MembershipService` trong transaction; không biến `CustomerHistoryService` vốn chỉ đọc thành writer. In lại không tăng doanh thu/chi tiêu.

Đảo giao dịch cần bổ sung workflow thực thi sau khi Admin duyệt ở endpoint approval hiện có: kiểm tra hạn 24h, tính tiền hoàn đúng snapshot, đảo ledger, trạng thái dòng, copy và chi tiêu; không sửa/xóa hóa đơn PAID. Lưu liên kết nguồn/reversal và key chống xử lý lặp. Chỉ ghi audit “APPROVED” như service hiện tại chưa đủ. State/schema đảo cụ thể được đặc tả trước migration, không ép vào enum sale hiện chỉ có DRAFT/PAID/CANCELLED. Nếu hoãn slice đảo, không tuyên bố SALE-008 đã hoàn tất.

Frontend giữ cart và panel thanh toán, thêm nhập tiền khách đưa, tìm/chọn/tạo khách thật; đổi khách hoặc dòng phải hủy/vô hiệu quote/payment cũ theo server. Draft ở server và workspace giữ active document ID để đổi tab không mất giao dịch. Không cần triển khai ba giỏ F1/F2/F3 chỉ vì Figma có minh họa.

### M5 — Cho thuê và gia hạn

| API                                     | Hiện trạng           | Input → output/chức năng                                                               | UI / quyền                                 |
| --------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------- |
| `POST /rentals/eligibility`           | Mới                   | Như M1; read-only preview, không giữ sách                                             | POS-03, A/C                                 |
| `POST /rentals`                       | Mới                   | customerId, số ngày + key → draft                                                      | POS-03, A/C                                 |
| `GET /rentals`                        | Mới                   | `query` theo số phiếu/SĐT/CopyBarcode, status, pagination → danh sách chọn phiếu | POS-04/05; một SĐT có thể nhiều phiếu |
| `GET /rentals/{id}`                   | Mới                   | Khách, dòng, cọc đã thu, snapshot, hạn trả, nghĩa vụ/history, allowedActions     | POS-03/04/05                                |
| `PATCH /rentals/{id}`                 | Mới                   | Khách/số ngày + version → validate lại và tính quote                               | POS-03                                      |
| `POST /rentals/{id}/lines`            | Mới                   | CopyBarcode[] + version/key → claim và giá/cọc backend                                | Scan POS-03                                 |
| `DELETE /rentals/{id}/lines/{lineId}` | Mới                   | Chỉ draft, release claim, quote lại                                                     | POS-03, bổ sung nút nhỏ nếu cần        |
| `POST /rentals/{id}/cancel`           | Mới                   | Chỉ trước active, version/key → release                                               | POS-03                                      |
| `GET /rentals/{id}/receipt`           | Mới                   | Phiếu cọc/thuê và due date đã snapshot                                              | In POS-03                                   |
| `POST /rentals/{id}/extensions/quote` | Mới | Số ngày + version → hạn mới/phí dự kiến và lý do chặn                          | POS-04                                      |
| `POST /rentals/{id}/extensions`       | Mới                   | Số ngày + quote/version/key → history immutable, due date, extension count mới        | Xác nhận gia hạn POS-04                  |
| `GET /rentals/{id}/extensions`        | Mới                   | Lịch sử lần, người, hạn cũ/mới, snapshot phí                                     | POS-04                                      |

`DRAFT → AWAITING_DEPOSIT → ACTIVE` chỉ sau payment cọc M3 thành công. Cọc từng copy = giá bán thực tế tại thời điểm chốt, không giảm theo hạng; phí thuê chưa thu. Khóa customer khi kiểm tra hạn mức và activate để hai phiếu song song không vượt số sách tối đa; tính cả sách đang thuê và cam kết còn hiệu lực theo spec, không chỉ đếm giỏ hiện tại.

Eligibility phải chạy lại trên command, không tin lần GET trước. Kiểm tra nợ/quá hạn, profile, kênh RENTAL_ONLY/BOTH, giá, reservation và kho bị khóa. Snapshot tier/rate/price/discount/policy tại lúc chốt; cập nhật cấu hình sau đó không viết lại giao dịch cũ. Gia hạn thao tác toàn phiếu trong scope này, cập nhật tất cả dòng còn thuê nguyên tử; dùng timestamp server để kiểm tra “còn hạn” và chống hai request cùng tăng số lần. Không phát sinh cash/payment tại thời điểm gia hạn.

### M6 — Nhận trả, quyết toán và hư hỏng

| API                                               | Hiện trạng                      | Input → output/chức năng                                                                                                      | UI / quyền                                                   |
| ------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `POST /rentals/{rentalId}/returns`              | Mới                              | version/key → tạo hoặc trả lại return draft của phiếu                                                                     | POS-05, A/C                                                   |
| `GET /returns/{id}`                             | Mới                              | Mỗi line, đã scan/mất, assessment, approval, breakdown và settlement state                                                  | POS-05                                                        |
| `POST /returns/{id}/scans`                      | Mới                              | CopyBarcode + version/key → đánh dấu bản thuộc phiếu; scan trùng không tăng tiến độ                                 | Scan POS-05                                                   |
| `PATCH /returns/{id}/lines/{lineId}/assessment` | Mới                              | Nguyên vẹn/hư/mất, damageLevelId/note, bằng chứng, version → assessment và yêu cầu duyệt                              | POS-05, A/C; chuyển trạng thái theo gate policy            |
| `POST /returns/{id}/receive`                    | Mới | Đủ disposition + version/key → xác nhận đã nhận toàn phiếu, lưu `ReceivedAt` bằng giờ server, giữ nguyên legacy `ReturnedAt` | POS-05, thêm action nhỏ “Xác nhận đã nhận đủ”, A/C |
| `POST /returns/{id}/quote`                      | Mới             | Version → breakdown server, refund/additional, approvals chưa xong, quote expiry                                               | Khung quyết toán POS-05; `BR-DAMAGE-001` đọc config database |
| `POST /returns/{id}/settle`                     | Mới                              | Quote/version, phương thức hoàn, thông tin chi ngoài nếu cần + key → SETTLED hoặc chỉ dẫn bước payment còn thiếu | Nút xác nhận POS-05                                        |
| `GET /returns/{id}/receipt`                     | Mới                              | Snapshot quyết toán và payment/refund references                                                                              | In POS-05                                                     |
| `POST /approvals/damage-penalty`                | Mở rộng                         | RentalLineId gắn đúng return đang mở, mức đề xuất, lý do, upload đã xác minh → pending request có version         | MOD-POS-02, người có quyền gửi                           |
| `GET /approvals/damage-penalty/{id}`            | Có, mở rộng metadata           | Trạng thái thực, amount đã duyệt, requester/approver/timestamps thực                                                      | MOD-POS-02, POS-05, approvals                                 |
| `PATCH /approvals/damage-penalty/{id}/status`   | Mở rộng                         | Admin decision + lý do/version → quyết định, audit, invalidate quote                                                        | Trang approvals/Admin session                                 |
| `POST /uploads/signature`                       | Có                               | `RENTAL_LINE_IMAGE` intent → upload Cloudinary; finalize kiểm tra ownership, intent/result                                   | Ảnh minh chứng MOD-POS-02                                   |

Lookup phiếu dùng M5, bổ sung ô tìm phiếu ở POS-05 vì source hiện chỉ cố định `returnFixture`. Tất cả dòng phải có disposition: đã scan để kiểm định hoặc khai báo mất hợp lệ; **mất sách không cần quét mã vật lý**. Không dùng điều kiện `scannedCount === lines.length` của UI mẫu để khóa vĩnh viễn trường hợp mất.

**Mốc nhận:** tạo draft không chốt thời điểm nhận thực tế. Sau khi đủ disposition và nhân viên xác nhận nhận đủ, `receive` ghi `ReceivedAt` từ server, bất biến cho lần nhận này; không ghi đè `ReturnedAt` legacy đang được gán lúc tạo draft. Phí theo thời gian tính tới `ReceivedAt`, không tới lúc Admin duyệt hoặc khách nhận hoàn cọc. Lịch sử scan/assessment vẫn lưu riêng; đổi hư hỏng/mức phạt sau nhận có thể làm quote thay đổi nhưng không đổi mốc thuê. Consumer tính phí mới phải dùng `ReceivedAt`; dữ liệu cũ giữ nguyên. Không tự cho sửa thời điểm nhận quá khứ; sai sót cần Admin và audit theo spec RETURN đã Accepted.

Khi tạo payment pending cho additional charge, khóa revision quote/assessment mà payment tham chiếu. Muốn sửa assessment phải hủy payment pending và vô hiệu quote đó trước khi phát hành yêu cầu mới; tiền đến từ request cũ đi đối soát. Settlement kiểm tra đúng revision/amount, không thu tiền theo quote cũ rồi settle theo quote mới. Đối với refund transfer, lưu lệnh xác nhận chi và reference idempotent trước finalize; timeout không được yêu cầu nhân viên chuyển tiền lần nữa.

Quote tách rõ cọc đang giữ, phí thuê, gia hạn, phạt trễ, hư hỏng, mất, khoản đã thu/hoàn và số còn phải thu/hoàn. Công thức chính thức chỉ chốt sau gate ở mục 4; không đếm kép ngày gia hạn và ngày thuê thực tế. Chỉ phí thuê/gia hạn đã thanh toán thuộc chi tiêu hợp lệ; cọc, phạt và bồi thường không thuộc chi tiêu.

`settle` khóa return/rental/line/payment/session, kiểm tra đủ disposition, approval và quote còn hiệu lực. Nếu phải thu thêm, giữ trạng thái chờ; M3 xác nhận tiền rồi mới finalize. Nếu hoàn cash: ghi payment OUT và finalize cùng transaction sau khi đủ điều kiện két. Nếu hoàn transfer: ghi nhận chi ngoài bằng reference/bằng chứng và quyền phù hợp; không tự gọi ngân hàng chuyển tiền. Nếu net = 0: finalize idempotent, không tạo payment giá trị 0. Không cho một phiếu vừa refund vừa thu bổ sung do hai quote khác nhau.

Khi settled: return SETTLED, rental RETURNED, các dòng RETURNED/LOST, copy AVAILABLE/DAMAGED/LOST hoặc trạng thái đã duyệt; giải phóng claim và cập nhật lịch sử/audit/outbox. Tài chính/bản sách không cập nhật chỉ vì Cashier bấm “đã duyệt”.

**Bổ sung approvals bắt buộc:** maker-checker, pending-only transitions, ownership/scope, request version và thời điểm thực; không reset duyệt chỉ bằng POST lại cùng dòng. Thay assessment/amount sau duyệt phải tạo revision và mất hiệu lực approval cũ. Bind quyết định vào return/line/assessment version; approval cũ không dùng cho phiếu khác. Audit và mutation cùng transaction. Contract ảnh thêm trường upload result/intent có kiểm chứng, cập nhật cả caller ở trang approvals; không tin URL tùy ý. Giữ endpoint/action hiện có để tránh mất mã quyền.

### M7 — Lịch tuần giữ UI-only

Theo quyết định người dùng và PDR-006, không triển khai roster API, publish, assignment hay consumer của HRM-02 trong plan này. UI tuần hiện tại tiếp tục dùng fixture/local state theo spec frontend đã Accepted. Các bảng `hr_rosters`, `hr_shift_slots`, `hr_shift_assignments` đã được tạo bởi SQL Task 0 mà người dùng xác nhận đã chạy production; giữ nguyên schema, không drop hoặc thêm logic ứng dụng cho chúng. Muốn dùng roster sau này cần PDR/spec riêng trước khi triển khai.

### M8 — Điểm danh, bảng công và cầu nối payroll

| API                                                 | Hiện trạng                                  | Input → output/chức năng                                                              | UI / quyền                                                                |
| --------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `GET /hr/attendance/current`                      | Mới                                          | Actor từ JWT → ca hiện tại/các ca hôm nay, serverNow, work record, allowedActions  | Card điểm danh HRM-03, A/C/I bản thân                                  |
| `POST /hr/attendance/check-in`                    | Mới                                          | assignmentId hoặc định danh ca hợp lệ + key → work record, timestamp server        | Nút Check-in, A/C/I bản thân                                            |
| `POST /hr/attendance/{workRecordId}/check-out`    | Mới                                          | key/version → checkOut, worked/OT status theo policy                                    | Nút Check-out, chỉ chủ record                                           |
| `GET /hr/attendance/records`                      | Mới                                          | Khoảng ngày, employee/status, scope, page → rows công từng ca                       | Bảng HRM-03; A toàn bộ, C/I bản thân                                  |
| `GET /hr/attendance/summary`                      | Mới                                          | Cùng bộ lọc/scope → tổng giờ, OT được duyệt, trễ/vắng/thiếu                 | Cards HRM-03                                                               |
| `GET /hr/attendance/export`                       | Mới                                          | Cùng filter/scope → CSV, không chỉ trang đang xem                                   | HRM-03, quyền export riêng                                               |
| `GET /employees/{employeeId}/shifts`              | Có                                           | Lịch sử công nhân viên, Admin                                                       | Giữ trang nhân viên; không dùng endpoint Admin này cho self check-in |
| `POST /hr/requests`                               | Có                                           | `ATTENDANCE_EXPLANATION`, ngày/ca, giờ đề nghị, lý do và proof → đơn pending | Giải trình HRM-03, tái sử dụng form/hook HRM-04                       |
| `POST /hr/requests/{requestId}/review`            | Mở rộng                                     | Admin review → cập nhật canonical work record qua cùng bộ tính công/guard kỳ     | HRM-04 hiện có; HRM-03 refetch kết quả                                 |
| `POST /hr/payroll/periods/{periodKey}/initialize` | Có, chỉ mở rộng nếu attendance source cần thiết | Dùng kỳ/công theo contract payroll hiện có → khởi tạo draft hiện có | `/hr/payroll`; HRM-03 chỉ điều hướng/link |

Không tạo endpoint lock/unlock cho một kỳ attendance riêng. Giữ nguyên lifecycle/route payroll hiện có và canonical `periodKey=MM/YYYY`; không đổi contract payroll trong slice này.

`EmployeeWorkRecordModel` tiếp tục là nguồn công theo ca. Unique `(EmployeeId, WorkDate, ShiftNo)` bảo vệ tạo trùng nhưng cần khóa/check version cho hai check-in/out đồng thời. Không cho check-out trước check-in hoặc sửa record người khác. Check-in không mở két; đóng két không tự check-out. WorkDate gắn với ca đã xác nhận theo policy OQ-010, không lấy tùy tiện ngày UTC hiện tại.

Thiếu check-out là `INCOMPLETE`, số giờ chưa xác nhận không được biến thành công đủ. Không giả định mọi ca chuẩn 300 phút hoặc tự tính OT khi `OQ-010` chưa chốt; không lấy số trên card mẫu làm dữ liệu thật. Reuse lifecycle payroll hiện có; nếu source công đổi sau khi tạo payroll draft, đánh dấu stale/bắt buộc kiểm tra theo contract payroll hiện có, không tạo attendance-period lock mới. Không sửa lại kỳ lương đã duyệt/đã trả.

## 7. Phần dữ liệu cần bổ sung

| Nhóm         | Giữ lại                                                                  | Bổ sung có chủ đích                                                                                                                                                                 |
| ------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Books         | BookSeries/Title/Edition/BookCopy và CopyBarcode                          | Reservation dùng chung; version/guard cập nhật cho đường kho có thể xung đột                                                                                                   |
| Sale/rental   | SaleInvoice/Line, RentalSlip/Line, RentalExtension                         | Version; snapshot policy/hạng/giá; document command idempotency; lifecycle reversal có liên kết nguồn                                                                              |
| Return/damage | Return, RentalLine, RentalLineImage, DamageLevel                           | Trạng thái scan/assessment revision; snapshot quote/settlement; metadata yêu cầu/quyết định duyệt thực; quyền/intent ảnh                                                      |
| Payments      | PaymentModel và các payment của buyback/payroll                         | `PayOsWebhookInbox` (unique provider reference), PayOS orderCode/paymentLinkId, payment source validation, reconciliation record, reversal link, hash/redacted payload/result của key |
| Cash          | CashSession                                                                | Chi tiết kiểm đếm/biên bản, version, cash movement source; constraint session chưa kết thúc                                                                                     |
| HR            | EmployeeWorkRecord, HrRequest/History, PayrollPeriod/Entry/Item/Adjustment | Per-shift attendance query/commands, self/store scope, audit; roster tables from Task 0 remain unused after scope decision |

Không cần migration chỉ để nối các API đọc đã có. Migration mới phải additive, backfill có kiểm chứng, không xóa lịch sử. Kiểm tra dữ liệu đang có nhiều session chưa kết thúc, copy bị tham chiếu chéo, key trùng hoặc công thiếu trước thêm constraint; báo cáo để sửa có audit, không tự xóa.

Không tạo bảng/kỳ khóa attendance riêng. Khi nối work records vào payroll, kiểm tra nguồn kỳ payroll hiện có, giữ nguyên khoản đã duyệt/đã trả và chỉ làm stale/review draft khi nguồn thay đổi theo contract hiện tại. Giữ contract `/hr/payroll`, `/hr/payslip` và `MM/YYYY` đang được dùng.

**Hai điểm cần xử lý trong slice tích hợp, không mở refactor lan rộng:**

- `CustomerBuybackService` hiện có nhánh chấp thuận bằng `ManagerPin` dài ít nhất bốn ký tự và có thể tạo cash payment với `CashSessionId=null` khi không có két mở. Không tái sử dụng cơ chế này cho M6; trước khi bật invariant ledger chung, sửa đúng hai nhánh này bằng Admin approval thật + session OPEN và hồi quy POS-06. Luồng hợp lệ sau sửa vẫn giữ nguyên UI/contract tương thích; không bảo toàn hành vi vượt quyền.
- Payroll payout đã tạo payment OUT. Khi bổ sung guard két/period phải cập nhật call site hiện có và bảo đảm không tạo payment thứ hai qua M3. Số dư két đọc tất cả nguồn cash thành công; không chỉ payment tạo từ POS mới.

## 8. Kế hoạch nối frontend với thay đổi UI vừa phải

### Vị trí code

- Giữ `src/features/pos` và `src/features/hr`; API call trong `*.service.ts`, query/mutation keys trong `*.hook.ts`, presentation mapping thuần khi cần. Dùng generated DTO từ `src/contract/api-contract.ts`; không sửa file đó bằng tay.
- Dùng `privateClient` từ `src/api/client.ts`, `VITE_BASE_URL`, cookie và CSRF hiện có. Không tạo axios client/token store mới.
- Backend thêm controller/service/DTO trong cấu trúc hiện hành; không đổi tên controller cũ để tránh làm mất grant động. Đăng ký DI/TimeProvider theo convention repo.
- Từng slice backend ổn định OpenAPI mới chạy `bun run generate:api` với backend cổng 4000, review diff và cập nhật consumer liên quan.

### Thay đổi theo màn hình

| Màn hình | Thay đổi cần thiết                                                                                                                                     | Giữ lại                                                          |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| POS-01     | Dữ liệu session/ledger thật; nhập tiền đầu ca; submit kiểm đếm/giải trình; pending approval/read-only theo server; bỏ nút chuyển state demo | Bố cục cards, mệnh giá, sổ quỹ, dialog đóng/in             |
| POS-02     | Scan async; khách thật; cash input; draft ID/version; quote/payment backend; receipt thật; lỗi theo copy                                               | Cart, bảng dòng, panel phải, các vị trí action               |
| POS-03     | Chọn khách/số ngày thật; sửa hạn thuê; hiển thị hồ sơ thiếu và hạn mức; cọc/eligibility/backend                                           | Bảng sách và panel cọc; không thêm bước wizard lớn        |
| POS-04     | Tìm nhiều kết quả, chọn phiếu; preview và xác nhận gia hạn thực; history thật; overdue blocked                                                 | Form gia hạn, bảng lịch sử                                     |
| POS-05     | Ô chọn phiếu; assessment từng dòng; mất được tính là đã xử lý; chờ approval; quote, thu thêm/hoàn thật                                  | Bảng kiểm định, breakdown, modal hư hỏng, panel quyết toán |
| POS-07     | QR từ server; paymentId; polling/refetch; trạng thái rỗng/hết hạn/lỗi                                                                               | Trang phụ standalone và bố cục đơn hàng–QR                 |
| MOD-POS-01 | Search bộ/edition/copy thật; mode mua/bán; apply đúng loại dòng                                                                                     | Grid tập và vùng nhập giá phù hợp ngữ cảnh                |
| MOD-POS-02 | Ảnh upload, gửi/đọc request; Admin session thật; bỏ thành công local và không bật PIN giả                                                      | Modal, mô tả, bằng chứng, trạng thái chờ                    |
| HRM-02     | Không nối API trong scope này; không tạo API đọc/ghi roster hoặc assignment                                                                     | Lịch tuần fixture-only theo spec UI hiện hành                 |
| HRM-03     | Giờ server, check-in/out thật, filters/pagination, summary theo scope, gửi giải trình; reuse payroll period hiện có, không tạo attendance lock | Card điểm danh + bảng công trong cùng route                   |

Khả năng loading/error/empty/pending/permission denied phải có ở từng vùng; lỗi API không xóa draft. Input scan hỗ trợ async, ngăn gửi trùng và giữ thông báo theo barcode. Không bật nút xác nhận chỉ vì UI đã tính tổng. Không thêm mã màn hình vào UI.

### Cache và đồng bộ

Query keys gồm actor/scope/filters/document ID để không trộn dữ liệu sau đổi user. Sign-out/đổi user xóa cache nhạy cảm và đóng display. Mutation thành công invalidate có mục tiêu:

- Sale/deposit: detail + copy availability + cash summary/ledger + customer summary/tier; payment polling cập nhật đúng document.
- Extension: rental detail/history và nghĩa vụ; không invalidate ledger vì chưa thu tiền.
- Return/approval: return quote/detail + rental + copy + customer + approvals; settle mới đổi ledger.
- Cash close: current session/ledger/header; nguồn cash phải recheck server dù UI còn cache OPEN.
- HRM-02 schedule remains fixture-only; attendance reads use actor-scoped work records; existing PDR-009 request review contract remains unchanged.
- Check-out/duyệt giải trình: current attendance + records + summary + trạng thái stale của payroll draft khi liên quan.

Không optimistic-update trạng thái đã thanh toán, đã giao sách, đã quyết toán hoặc đã duyệt. Có thể giữ local input trước submit nhưng kết quả cuối lấy từ server.

## 9. Thứ tự triển khai đề xuất và checkpoint

Đây là **roadmap thiết kế**, chưa phải implementation plan SDD được duyệt. Sau khi giải quyết gate và duyệt spec, kế hoạch thực thi chỉ lưu tại `docs/plans/`, tiến độ chỉ cập nhật `todo.md`; không tạo một tracker thứ hai trong tài liệu này.

| Thứ tự | Slice giao được                                                                                           | Phụ thuộc / gate                                                                                    | Mốc kiểm chứng                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 0        | Chốt rule/spec các vùng thiếu, đối chiếu trạng thái docs–code, xác định policy chưa sẵn sàng | OQ/PDR/spec tại mục 4; không ép chốt mọi OQ để làm lookup                                    | Các slice không bị P0 có spec Accepted; slice bị chặn được chỉ rõ                     |
| 1        | M1 lookup sách/khách/policy và MOD-POS-01 đúng context                                                  | API hiện có + spec picker                                                                           | Search/chọn thật, không tạo copy/payment khi chỉ Apply draft thu mua                        |
| 2        | M2 mở/đọc/đóng ca; M3 cash ledger core và reservation chung                                            | OQ-008 cho chi/ngoại lệ; chuẩn hóa call sites buyback/payroll                                     | Một session hoạt động; thu/chi nguồn hiện có lên đúng sổ; close cạnh tranh bị chặn |
| 3        | M4 bán bằng tiền mặt, receipt và phục hồi draft                                                       | 1–2; OQ-003/004/006 đã được giải quyết                                                        | Scan → cash → PAID → SOLD → ledger/chi tiêu, retry không trùng                            |
| 4        | M5 thuê bằng cọc cash, lookup và gia hạn                                                                | Rule `BR-RENT-009`/spec Accepted                                                             | Cọc đúng giá thực tế; hạn mức có sách đang thuê; phí theo RentalRate/24h             |
| 5        | M6 return/approval/settle, thu bổ sung và refund                                                           | 4; damage config DB-driven; OQ-005/008 trước nhánh hoàn tất                                    | Trả toàn phiếu, mất không cần scan, duyệt thật, settlement nhất quán                   |
| 6        | M3 PayOS link/webhook/reconciliation + POS-07 thật                                                        | ADR/spec Accepted; webhook HTTPS được xác nhận                                                | QR đúng source; webhook duplicate/late/wrong không tạo PAID sai                              |
| 7        | M4 đảo giao dịch 24h gắn approval hiện có                                                              | Spec SALE-008, ledger/refund đã có                                                                 | Admin duyệt thực hiện đảo đúng một lần, cập nhật chi tiêu/kho                        |
| HR-A     | M8 đọc công/summary theo ca và scope                                                               | PDR-009 + spec SHIFT/ATT Accepted                                                            | Không lộ công người khác; đọc đúng work record, không fixture                         |
| HR-B     | Không có trong scope: weekly roster giữ fixture-only                                                | OQ-015 resolved; giữ schema Task 0 đã áp dụng, không thêm consumer/API                       | Không mutation roster; không tạo work record từ lịch dự kiến                           |
| HR-C     | M8 check-in/out và cầu nối payroll theo ca                                                          | HR-A; `OQ-010` chỉ chặn overnight/OT policy; không tạo attendance-period lock                | Server time, không công giả; sửa công bị guard; payroll cũ không bị viết lại          |

Có thể làm HR-A trong lúc nhánh POS triển khai. Bảng roster đã được tạo bởi SQL Task 0 và người dùng xác nhận đã chạy production; không drop nhưng không dùng trong code theo scope hiện tại. Không chạy đồng thời các migration xung đột payment/cash/schema công khi contract chưa chốt. Không gọi một module hoàn tất nếu mới có API đọc hoặc mới dựng adapter giả.

## 10. Acceptance và kiểm chứng cho giai đoạn implement

| Nhóm               | Ca kiểm thử phải có                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Định danh/kho     | ISBN không thêm trực tiếp vào giỏ; cùng barcode scan hai lần; SALE_ONLY/RENTAL_ONLY/BOTH; copy chưa định giá/INVENTORY_LOCKED; hai người tranh một copy; sale cạnh rental; claim hết hạn và release không để index line draft chặn vĩnh viễn                                                                                                                                                                             |
| Cash                | Hai request mở đồng thời chỉ một thành công; pending variance ngăn mở mới; ledger gồm cash buyback/payroll/refund; transfer không vào két; cashReceived/change đúng; close tranh với payout/thu tiền chỉ có thứ tự commit hợp lệ                                                                                                                                                                                         |
| Payment             | Double-click/timeout sau commit/replay sau refresh CSRF không tạo giao dịch trùng; crash sau call tạo link rồi retry theo orderCode; key khác payload bị 409; webhook PayOS chữ ký sai, callback probe, duplicate, sai số tiền/tài khoản/reference/paymentLinkId, late event và QR cũ; ReturnUrl/query/BroadcastChannel giả success không đổi trạng thái; cancel/expiry không release claim trước khi backend xác nhận |
| Sale/membership     | Vãng lai; Thường/Bạc/Vàng; không dùng giá bìa; đổi khách sau quote; in lại; rollback toàn bộ nếu một cập nhật thất bại; reversal được duyệt và cập nhật chi tiêu đúng một lần                                                                                                                                                                                                                                    |
| Rental/extension    | Khách thiếu hồ sơ, nợ/quá hạn; hai phiếu đồng thời vượt hạn mức; cọc 100% không giảm; config đổi không sửa snapshot; giới hạn 2 lần/7 ngày và còn hạn; không ghi payment khi gia hạn                                                                                                                                                                                                                               |
| Return/approval     | Phiếu khác không scan được; chưa đủ disposition không settle; LOST đủ disposition; chờ Admin không settle; sửa assessment làm approval/quote cũ hết hiệu lực; refund/thu thêm/net-zero; tiền và copy chỉ cập nhật một lần                                                                                                                                                                                             |
| HR scope/quyền     | C/I gọi store/đổi employeeId/đoán record/export không đọc được người khác; revoke operation có hiệu lực request tiếp theo; controller mới chưa cấp quyền bị deny; giữ denied route personal                                                                                                                                                                                                                               |
| Per-shift attendance | Actor scope, check-out trước check-in, client clock sai, double punch, thiếu checkout; ca qua ngày/OT theo policy OQ-010; leave/swap không tự tạo work record hoặc giờ công                                                                                                                                                                                                  |
| Payroll bridge      | Cùng công cho attendance, giải trình và payroll; OT không cộng hai lần; lock tranh với review; initialize lấy đúng snapshot; draft stale bị chặn approve; không sửa kỳ đã trả; payout không có duplicate payment                                                                                                                                                                                                            |
| Hồi quy UI         | POS-06, approvals, customers/history, catalog stock locks, HR requests, payroll/payslip, session/CSRF và permission matrix vẫn đúng; màn hình 390/768/1440px và bàn phím/scan hoạt động                                                                                                                                                                                                                                               |

Test nghiệp vụ tiền/quyền/state từ acceptance; test concurrency/unique/transaction trên PostgreSQL thật hoặc test database tương thích, không chỉ EF InMemory. Các test frontend hiện có nhiều source/structure checks; chúng không thay thế E2E xuyên FE–API–DB.

Lệnh gate khi triển khai:

```bash
dotnet restore backend.sln
dotnet build backend.sln --no-restore
dotnet test backend.sln --no-build

# Từ app/frontend; backend cổng 4000 phải đang chạy khi regenerate:
bun run generate:api
bun run test
bun run lint
bun run build

# Từ repository root:
git diff --check
git status --short
```

Thực hiện manual/E2E cho từng slice với auth và dữ liệu DB thật; ghi command, kết quả và phạm vi chưa kiểm chứng vào `todo.md`. Không lấy warning/lỗi baseline cũ làm kết quả hiện tại nếu chưa chạy lại. Lượt công việc hiện tại chỉ tạo tài liệu thiết kế và tracker; không build/test ứng dụng vì chưa đổi mã thực thi.

## 11. Đầu ra tiếp theo sau review thiết kế

1. Chốt các câu hỏi thuộc nghiệp vụ tại mục 4; tạo decision mới khi thay đổi phạm vi, giữ lịch sử decision cũ.
2. Viết/duyệt spec backend theo các nhóm `CASH/PAY`, `SALE`, `RENT/EXT`, `RETURN`, `SHIFT/ATT`; mỗi spec có input, quyền, state, snapshot và acceptance. Vùng P0 chưa resolved tiếp tục ở backlog phân tích.
3. Sau spec Accepted, tách implementation plan thành slice nhỏ ở `docs/plans/`, liên kết các step phase 06–09/11 hiện có; cập nhật status/evidence trong tracker duy nhất.
4. Builder tự chọn chi tiết lớp/DTO/mapping/index và tối ưu query trong ràng buộc trên; không cần thêm kiến trúc dịch vụ phân tán hay thiết kế UI mới. Các lựa chọn policy chưa chốt không thuộc quyền tự suy diễn của builder.

## 12. Evidence của lượt thiết kế

- Đã đối chiếu metadata và screenshot đủ 10 màn hình qua Figma MCP, cùng source route/component/controller/service/model hiện tại.
- Builder check độc lập đã đọc bản thiết kế, yêu cầu làm rõ ba điểm (quyền két chung, bank event tồn tại trước finalize, mốc nhận trả/quote revision); cả ba đã được bổ sung. Kết quả kiểm tra lại: không còn câu hỏi quan trọng ngoài các gate đã ghi rõ.
- Kiểm tra cấu trúc: đủ 10 screen IDs và 8 mục module; các liên kết file nội bộ trỏ tới file tồn tại. `git diff --check` được kiểm tra trong lượt bàn giao.
- Không sửa mã thực thi, generated contract hoặc migration; không chạy build/test ứng dụng. Chưa kiểm chứng live API, PostgreSQL concurrency, ngân hàng hoặc E2E. Các lệnh ở mục 10 là gate cho giai đoạn implement, không phải kết quả test của lượt này.
