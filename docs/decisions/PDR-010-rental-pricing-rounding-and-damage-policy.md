# PDR-010: Chính sách đơn giá thuê, làm tròn và xử lý hư hỏng/mất sách khi trả

## Status

Accepted

## Date

2026-12-19

## Context

`PDR-003` đã chốt nguyên tắc cọc 100% giá bán thực tế, thu phí thuê và gia hạn theo thời gian thực tế lúc trả, và khấu trừ phạt/bồi thường vào cọc. Tuy nhiên hai quyết định chặn (`P0`) vẫn còn mở tại `OPEN_QUESTIONS.md`:

- `OQ-003`: Đơn giá thuê mặc định, cách tính ngày lẻ khi trả sớm/quá hạn và quy tắc làm tròn tiền VNĐ.
- `OQ-004`: Nguồn khung mức hư hỏng chuẩn, tỷ lệ bồi thường, trạng thái bản sách sau khi trả và cách tính phí đối với cuốn bị mất.

Ngoài ra, trong mã nguồn hiện tồn tại hai chỗ lưu mức hư hỏng khác nhau: bảng `damage_levels` cũ (chỉ có `LIGHT` 20% và `HEAVY` 50%, không có màn hình quản trị) và cấu hình Chính sách thuê `SCR-SYS-01` (`SystemSettingsService`, key `rental.damage_penalties_json`, mặc định 20% / 40% / 70% và 100% mất sách) đã có sẵn UI/API quản trị cùng audit log.

## Decision

### 1. Giải quyết `OQ-003` — Đơn giá thuê, cách tính ngày và làm tròn

- **Đơn giá thuê/ngày (`DailyRate`)**:
  - Hệ thống không dùng đơn giá thuê mặc định toàn cục.
  - Mọi bản sách cho phép thuê (`BOTH` hoặc `RENTAL_ONLY`) **bắt buộc có `BookCopy.RentalRate > 0`** trước khi đưa vào phiếu thuê (khớp ràng buộc sẵn có tại `BookCopyValidator`). Giá trị này được snapshot vào `RentalLine.DailyRate` tại thời điểm thêm bản sách vào phiếu.
- **Tính số ngày thuê thực tế khi trả (gồm cả trả sớm và gia hạn)**:
  - Thời lượng giữ thực tế được tính từ `RentalSlip.ActivatedAt` đến thời điểm trả `returnedAt`, làm tròn lên theo từng block 24 giờ, tối thiểu 1 ngày:
    - `actualDays = max(1, ceil((returnedAt - activatedAt) / 24h))`
  - Nếu khách trả sớm hơn số ngày đã đăng ký, hệ thống chỉ tính phí cho số ngày thực tế đã giữ (`actualDays`).
  - Trong phạm vi hạn trả (`inTermDays = min(actualDays, RentalLine.TotalDays)`), số ngày được tách thành hai phần không trùng lặp để hạch toán đúng doanh thu thuê gốc và doanh thu gia hạn:
    - `baseDays = min(inTermDays, RentalLine.InitialDays)`
    - `extensionDays = max(0, inTermDays - RentalLine.InitialDays)`
    - `ChargedRentFee = RoundVnd(baseDays * DailyRate * (1 - RentDiscountPct / 100))`
    - `ChargedExtensionFee = RoundVnd(extensionDays * DailyRate * (1 - RentDiscountPct / 100))`
- **Tính phạt quá hạn**:
  - Áp dụng thời gian miễn phạt `gracePeriodHours` từ cấu hình `SCR-SYS-01` (mặc định 2 giờ) sau `RentalLine.DueAt`.
  - Nếu `returnedAt <= DueAt + gracePeriodHours` thì `LateDays = 0`, `ChargedLatePenalty = 0`.
  - Nếu `returnedAt > DueAt + gracePeriodHours`:
    - `LateDays = ceil((returnedAt - (DueAt + gracePeriodHours)) / 24h)`
    - `ChargedLatePenalty = min(BookPriceSnapshot, RoundVnd(LateDays * DailyRate * latePenaltyRatePct / 100))` (mặc định `latePenaltyRatePct = 150%`, không áp dụng giảm giá thành viên).
- **Quy tắc làm tròn tiền (`RoundVnd`)**:
  - Mọi kết quả tiền sau khi nhân tỷ lệ giảm giá hoặc tỷ lệ phạt đều làm tròn về **số nguyên đơn vị VNĐ** (`Math.Round(value, 0, MidpointRounding.AwayFromZero)`).
  - Việc làm tròn bước lẻ khi thu/thối tiền mặt thực tế tại quầy do thu ngân xử lý ngoài hệ thống.

### 2. Giải quyết `OQ-004` — Mức hư hỏng, mất sách và trạng thái bản sách sau trả

- **Nguồn khung phạt hư hỏng chuẩn**:
  - Sử dụng duy nhất cấu hình **Chính sách thuê (`SCR-SYS-01`)** từ `SystemSettingsService.GetRentalPolicyAsync()` (`rental.damage_penalties_json`, mặc định: 20% mất/rách bìa nhẹ, 40% vẽ bẩn/ố vàng trang, 70% rách nát nhiều trang/ướt).
  - Khi thu ngân chọn một mức trong khung chuẩn: `ChargedDamagePenalty = RoundVnd(BookPriceSnapshot * penaltyPct / 100)`, lưu tên mức và ghi chú vào `RentalLine.DamageNote`, `DamageNeedsApproval = false`.
- **Hư hỏng ngoại lệ (ngoài khung chuẩn)**:
  - Khi cần áp mức phạt ngoài khung cấu hình, nhân viên gửi yêu cầu qua luồng `DamagePenaltyApprovalService` (`DamageNeedsApproval = true`, lưu `DamageNote` và `ChargedDamagePenalty` đề xuất).
  - Phiếu thuê **bị chặn quyết toán đóng phiếu** cho đến khi Admin phê duyệt (`DamageApprovedBy != null`). Nếu bị Admin từ chối, nhân viên phải điều chỉnh lại thẩm định hoặc gửi duyệt lại trước khi đóng phiếu.
- **Trạng thái `BookCopy` sau khi đóng phiếu trả**:
  - `CopyCondition.NORMAL` → `BookCopyStatus.AVAILABLE`
  - `CopyCondition.DAMAGED` (mọi mức hư hỏng nặng hay nhẹ) → `BookCopyStatus.DAMAGED` (chỉ Admin có quyền chuyển thủ công từ `DAMAGED` về `AVAILABLE` sau khi kiểm tra/khắc phục theo `BookCopyValidator`).
  - `CopyCondition.LOST` → `BookCopyStatus.LOST`
- **Quy tắc tính tiền cho cuốn bị Mất (`LOST`)**:
  - Cửa hàng giữ 100% tiền cọc của cuốn mất (`LostRetainedAmount = DepositAmount`, `RentalLine.Status = LOST`).
  - **Không tính thêm** phí thuê, phí gia hạn hay phạt quá hạn cho cuốn bị mất (`ChargedRentFee = 0`, `ChargedExtensionFee = 0`, `ChargedLatePenalty = 0`, `ChargedDamagePenalty = 0`).
  - Các cuốn khác trong cùng phiếu thuê (nếu có) vẫn được tính phí thuê, gia hạn, phạt quá hạn và hư hỏng như bình thường.
- **Bảng `damage_levels` cũ**:
  - Bảng `damage_levels` và khóa ngoại `RentalLine.DamageLevelId` được đánh dấu **deprecated** (các giao dịch mới để `DamageLevelId = null`).
  - Tạm thời giữ nguyên bảng trong cơ sở dữ liệu (chưa tạo migration xóa bảng) để tránh rủi ro xung đột schema trong quá trình triển khai song song.

## Alternatives Considered

- **Dùng bảng `damage_levels` (`LIGHT` 20% / `HEAVY` 50%)**: Loại vì lệch với cấu hình 20% / 40% / 70% mà Admin đã có màn hình chỉnh sửa trực tiếp tại `SCR-SYS-01`, và chưa có UI quản trị riêng cho `damage_levels`.
- **Tự đặt hằng số `default_daily_rate` fallback khi `BookCopy.RentalRate` rỗng**: Loại vì `BookCopyValidator` đã yêu cầu mọi bản sách khả dụng cho thuê phải có `RentalRate > 0`; từ chối ở POS giúp đảm bảo kỷ luật định giá kho.
- **Cho mức hư hỏng nhẹ về thẳng `AVAILABLE`**: Loại để đảm bảo mọi sách có hư hỏng đều đi qua bước kiểm tra và xác nhận lại tình trạng/giá bán của Admin trước khi đưa trở lại quầy.

## Consequences

- `OQ-003` và `OQ-004` được chuyển sang trạng thái `Resolved`, mở khóa đặc tả và triển khai Phase 08 và Phase 09.
- Mọi thay đổi của Admin trên `SCR-SYS-01` có hiệu lực ngay với các giao dịch thuê/trả mới mà không viết lại snapshot của phiếu đã phát sinh (`BR-CONFIG-002`).
- Không cần tạo migration database mới cho phần hư hỏng trong đợt triển khai này.
- Cần cập nhật `BUSINESS_RULES.md`, `FEATURE.md` và đặc tả `RENT-001-rental-extension-return.md` theo đúng công thức trên.

## Affected Artifacts

`OQ-003`, `OQ-004`, `BR-RENT-006`, `BR-LATE-001`–`BR-LATE-003`, `BR-DAMAGE-001`, `BR-LOST-001`, `RENT-001`–`RENT-005`, `EXT-001`–`EXT-002`, `RETURN-001`–`RETURN-006`, `docs/specs/RENT-001-rental-extension-return.md`.
