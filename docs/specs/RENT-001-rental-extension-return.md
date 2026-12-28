# Spec: RENT-001 — Cho thuê, gia hạn và trả sách tại quầy

## Status

Accepted

## Objective

Cho phép Thu ngân (`CASHIER`) và Quản trị viên (`ADMIN`) thực hiện trọn vẹn vòng đời cho thuê sách nội bộ tại quầy `/pos` (3 tab **Thuê sách**, **Gia hạn**, **Trả sách**): lập phiếu thuê nháp, quét `CopyBarcode` để khóa từng bản sách vật lý, thu đủ 100% tiền cọc trước khi giao sách, gia hạn tại quầy theo đúng giới hạn, và kiểm định – báo giá – quyết toán toàn bộ phiếu khi khách trả sách.

## References

- **Feature IDs**: `RENT-001`–`RENT-005`, `EXT-001`–`EXT-002`, `RETURN-001`–`RETURN-006`, `MEMBER-001`–`MEMBER-005`, `BOOK-006`, `BOOK-007`, `AUD-001`
- **Business Rules**: `BR-GEN-001`–`BR-GEN-009`, `BR-COPY-001`–`BR-COPY-002`, `BR-INV-004`, `BR-INV-007`, `BR-RENT-001`–`BR-RENT-008`, `BR-RETURN-001`–`BR-RETURN-003`, `BR-LATE-001`–`BR-LATE-003`, `BR-DAMAGE-001`, `BR-LOST-001`, `BR-MEMBER-001`–`BR-MEMBER-008`, `BR-PAY-001`, `BR-PAY-005`, `BR-CONFIG-002`
- **Workflows**: `WF-02`, `WF-03`, `WF-04`
- **Decision Records**: `PDR-001`, `PDR-002`, `PDR-003`, `PDR-005`, `PDR-007`, `PDR-008`, `PDR-010`, `ADR-001`, `ADR-002`, `ADR-003`, `ADR-005`, `ADR-007`, `ADR-009`
- **Resolved Open Questions**: `OQ-003` (`PDR-010`), `OQ-004` (`PDR-010`)
- **Related Plans**: [`phase-08-thue-sach.md`](../plans/phase-08-thue-sach.md), [`phase-09-gia-han-tra-sach.md`](../plans/phase-09-gia-han-tra-sach.md)

## Actors and Permissions

Hệ thống áp dụng RBAC động theo thao tác (`RolePermissionService`, module `Rentals`, `ADR-007`). Mọi endpoint `POST`/`DELETE` đều áp dụng cookie auth + CSRF token (`ADR-005`, `ADR-009`).

| Màn hình `/pos` | API Endpoint | `ADMIN` | `CASHIER` | `INVENTORY_MANAGER` |
| --- | --- | :---: | :---: | :---: |
| `/pos` - thuê | `POST /api/rentals` | ✔ | ✔ | ✘ (`403`) |
| `/pos` - thuê, gia hạn, trả | `GET /api/rentals/{id}` | ✔ | ✔ | ✘ (`403`) |
| `/pos` - thuê | `POST /api/rentals/{id}/lines` | ✔ | ✔ | ✘ (`403`) |
| `/pos` - thuê | `DELETE /api/rentals/{id}/lines/{lineId}` | ✔ | ✔ | ✘ (`403`) |
| `/pos` - thuê | `POST /api/rentals/{id}/cancel` | ✔ | ✔ | ✘ (`403`) |
| `/pos` - thuê | `POST /api/rentals/{id}/complete` | ✔ | ✔ | ✘ (`403`) |
| `/pos` - gia hạn, trả | `GET /api/rentals` | ✔ | ✔ | ✘ (`403`) |
| `/pos` - gia hạn | `POST /api/rentals/{id}/extensions` | ✔ | ✔ | ✘ (`403`) |
| `/pos` - trả | `POST /api/rentals/{id}/return-quotes` | ✔ | ✔ | ✘ (`403`) |
| `/pos` - trả | `POST /api/rentals/{id}/returns` | ✔ | ✔ | ✘ (`403`) |

- **Bước cần `ADMIN` duyệt**:
  - Mức phạt hư hỏng ngoài khung cấu hình (`SCR-SYS-01`): tạo yêu cầu qua `POST /api/approvals/damage-penalty` và chỉ `ADMIN` phê duyệt/từ chối qua `PATCH /api/approvals/damage-penalty/{id}/status` (`DamagePenaltyApprovalService`).
    - Người đề xuất/thời điểm đề xuất lấy từ audit tạo yêu cầu mới nhất, không lấy người lập phiếu thuê; Admin không tự duyệt yêu cầu do mình gửi (`RBAC-002`). Nếu thiếu audit xác định người đề xuất, trả `409` và yêu cầu gửi lại trước khi duyệt.
  - Khôi phục bản sách từ trạng thái `DAMAGED` hoặc `LOST` về `AVAILABLE`: chỉ `ADMIN` theo `BookCopyValidator`.

## Preconditions

1. Khách hàng phải có hồ sơ trong hệ thống với tối thiểu họ tên (`FullName`) và số điện thoại (`Phone`) (`BR-RENT-001`).
2. Các hạng thành viên (`REGULAR`, `SILVER`, `GOLD`) và cấu hình chính sách thuê (`SCR-SYS-01` qua `SystemSettingsService`) khả dụng.
3. Bản sách vật lý (`BookCopy`) chỉ hợp lệ cho giao dịch thuê mới khi:
   - Có `CopyBarcode` duy nhất hợp lệ (`BR-COPY-001`, `BR-COPY-002`; không dùng `ISBN` để định danh bản sách vật lý).
   - `Status == AVAILABLE`.
   - `Availability` là `BOTH` hoặc `RENTAL_ONLY` (`BR-INV-007`).
   - `SellingPrice > 0` và `RentalRate > 0` (`PDR-010`).
   - Không bị khóa trong `RentalLine` có trạng thái `PENDING_DEPOSIT`/`RENTING` (được đảm bảo ở mức DB bởi partial unique index `uq_rental_line_active_copy`) và không nằm trong `SaleInvoiceLine` trạng thái `ACTIVE` (`BR-GEN-005`).

## API Contracts (10 Endpoints)

### 1. `POST /api/rentals` — Lập phiếu thuê nháp và kiểm tra điều kiện khách

- **Request body**:
  - `customerId` (`Guid`, bắt buộc)
  - `rentalDays` (`short?`, tùy chọn; nếu truyền phải nằm trong `1..tier.MaxRentalDays`, nếu bỏ trống mặc định `min(7, tier.MaxRentalDays)`)
- **Kiểm tra điều kiện khách (`BR-RENT-001`, `BR-RENT-003`)**:
  - Khách tồn tại, có `FullName` và `Phone` không rỗng.
  - Không bị gắn cờ chặn thuê (`Customer.IsFlagged == false`).
  - Không có phiếu đang thuê quá hạn (bất kỳ `RentalLine` nào có `Slip.Status == ACTIVE && Line.Status == RENTING && Line.DueAt < now`).
  - Không có nghĩa vụ tài chính chưa thanh toán (`AdditionalAmountDue > AdditionalAmountPaid` trên các phiếu/lượt trả chưa hủy).
  - Số bản sách đang giữ (`heldBookCount`: các `RentalLine` có `Slip.Status == ACTIVE && Line.Status == RENTING`) nhỏ hơn `tier.MaxBooks` (còn ít nhất 1 suất thuê).
- **Hành vi**:
  - Tạo `RentalSlip` mới với `SlipNo` duy nhất (định dạng `RENT-YYYYMMDD-NNNN`), `CustomerId`, snapshot `TierId` hiện tại của khách, `RentDate = DateOnly.FromDateTime(now)`, `Status = DRAFT`, `CreatedBy = actorId`.
  - Ghi audit log `RENTAL_SLIP_CREATE`.
- **Response (`201 Created`)**: Chi tiết phiếu nháp (`RentalDetailResponse`) gồm thông tin khách, hạn mức hạng (`maxBooks`, `maxRentalDays`, `rentDiscountPct`, `heldBookCount`, `remainingBookQuota`), trạng thái yêu cầu CCCD/địa chỉ và danh sách `lines` rỗng.

### 2. `GET /api/rentals` — Tra cứu danh sách phiếu thuê

- **Query params**:
  - `search` (`string?`): tìm theo `SlipNo`, `CopyBarcode` của bản thuộc phiếu, `Customer.FullName` hoặc `Customer.Phone`.
  - `status` (`RentalSlipStatus?`): lọc trạng thái (`DRAFT`, `AWAITING_DEPOSIT`, `ACTIVE`, `RETURNED`, `CANCELLED`).
  - `customerId` (`Guid?`): lọc theo khách.
  - `overdueOnly` (`bool?`): chỉ lấy phiếu `ACTIVE` có ít nhất 1 dòng `RENTING` với `DueAt < now`.
  - `page` (`int`, mặc định `1`), `pageSize` (`int`, mặc định `20`, tối đa `100`).
- **Response (`200 OK`)**: `PagedResult<RentalListItemResponse>` gồm mã phiếu, khách hàng, hạng, trạng thái, số lượng bản sách, tổng cọc, hạn trả sớm nhất/muộn nhất, cờ quá hạn, số lần gia hạn đã dùng / tối đa.

### 3. `GET /api/rentals/{id}` — Xem chi tiết phiếu thuê, lịch sử gia hạn và phí dự kiến

- **Query params**:
  - `previewDays` (`short?`, tùy chọn): nếu truyền (trong phạm vi hợp lệ), tính thêm phí dự kiến theo số ngày yêu cầu (dùng khi xem trước lúc lập phiếu hoặc gia hạn).
- **Response (`200 OK`)**: `RentalDetailResponse` bao gồm:
  - Thông tin phiếu (`id`, `slipNo`, `status`, `rentDate`, `createdAt`, `activatedAt`, `closedAt`, `createdBy`).
  - Thông tin khách hàng (`id`, `fullName`, `phone`, `nationalId`, `address`, `isFlagged`, tên hạng & snapshot hạn mức/chiết khấu, `heldBookCount`, `remainingBookQuota`).
  - Danh sách bản sách (`lines`): `lineId`, `copyId`, `copyBarcode`, `titleName`, `volumeLabel`, `conditionGrade`, `dailyRate`, `bookPriceSnapshot`, `depositAmount`, `rentDiscountPct`, `initialDays`, `totalDays`, `dueAt`, `extensionCount`, `baseRentFee`, `extensionFeeTotal`, `status`, thông tin kiểm định/phạt hư hỏng (`copyCondition`, `damageNote`, `damageNeedsApproval`, `damageApprovalStatus`, `chargedDamagePenalty`, `damageApprovedBy`, `damageApprovalReason`).
  - Lịch sử gia hạn (`extensions`): danh sách các lần gia hạn (`seq`, `extendedAt`, `daysAdded`, `extensionFee`, `oldDueAt`, `newDueAt`, `performedByName`).
  - Thông tin tổng hợp: `totalDeposit`, `requiresIdentityVerification` (`totalDeposit > 1_000_000`), `hasRequiredIdentity` (`!string.IsNullOrWhiteSpace(NationalId) && !string.IsNullOrWhiteSpace(Address)`), `estimatedRentFee`, `estimatedExtensionFee`, `previewFeeForRequestedDays`, `policySnapshot` (`maxExtensions`, `extensionDaysPerTime`, `gracePeriodHours`, `latePenaltyRatePct`, danh sách mức hư hỏng chuẩn từ `SCR-SYS-01`).
  - Lịch sử thanh toán (`payments`) gắn với phiếu hoặc lượt trả.

### 4. `POST /api/rentals/{id}/lines` — Quét `CopyBarcode`, kiểm tra và khóa bản sách

- **Request body**:
  - `copyBarcode` (`string`, bắt buộc; chuẩn hóa trim + uppercase).
  - `rentalDays` (`short`, bắt buộc; trong khoảng `1..tier.MaxRentalDays`).
- **Kiểm tra & khóa**:
  - Phiếu phải ở trạng thái `DRAFT`.
  - Kiểm tra bản sách theo `CopyBarcode`: tồn tại, `Status == AVAILABLE`, `Availability ∈ {BOTH, RENTAL_ONLY}`, `SellingPrice > 0`, `RentalRate > 0`.
  - Không trùng bản đã có trong phiếu hiện tại; không thuộc `RentalLine` có `Status ∈ {PENDING_DEPOSIT, RENTING}` hoặc `SaleInvoiceLine` có `Status == ACTIVE`.
  - Kiểm tra hạn mức: `heldBookCount + currentDraftLineCount + 1 <= tier.MaxBooks`.
  - Tạo `RentalLine` với:
    - `Status = PENDING_DEPOSIT` (khóa atomic bằng unique partial index `uq_rental_line_active_copy`; nếu gặp xung đột concurrent trả `409 Conflict`).
    - `BookPriceSnapshot = copy.SellingPrice.Value`
    - `DepositAmount = copy.SellingPrice.Value` (100% giá bán thực tế, không áp giảm giá thành viên — `BR-RENT-004`, `BR-RENT-005`).
    - `DailyRate = copy.RentalRate.Value`
    - `RentDiscountPct = tier.RentDiscountPct`
    - `InitialDays = rentalDays`, `TotalDays = rentalDays`
    - `DueAt = now.AddDays(rentalDays)` (sẽ được chốt lại tính từ `ActivatedAt` khi `complete`).
    - `BaseRentFee = RoundVnd(rentalDays * DailyRate * (1 - RentDiscountPct / 100))` (phí dự kiến).
- **Response (`201 Created`)**: `RentalDetailResponse` đã cập nhật.

### 5. `DELETE /api/rentals/{id}/lines/{lineId}` — Bỏ bản sách khỏi phiếu nháp và giải phóng khóa

- **Kiểm tra**:
  - Phiếu phải ở trạng thái `DRAFT`.
  - `lineId` thuộc phiếu `id` và đang ở trạng thái `PENDING_DEPOSIT`.
- **Hành vi**:
  - Xóa bản ghi `RentalLine` khỏi phiếu nháp (giải phóng khóa `uq_rental_line_active_copy` để bản sách có thể đưa vào giao dịch khác).
- **Response (`200 OK`)**: `RentalDetailResponse` sau khi bỏ dòng.

### 6. `POST /api/rentals/{id}/cancel` — Hủy phiếu thuê nháp và giải phóng bản đã khóa

- **Request body** (tùy chọn):
  - `reason` (`string?`, tối đa 500 ký tự).
- **Kiểm tra**:
  - Phiếu phải ở trạng thái `DRAFT` hoặc `AWAITING_DEPOSIT`. Phiếu `ACTIVE`, `RETURNED` hoặc đã `CANCELLED` trả `409 Conflict`.
- **Hành vi** (trong transaction):
  - Chuyển `RentalSlip.Status = CANCELLED`, `ClosedAt = now`.
  - Chuyển toàn bộ `RentalLine` thuộc phiếu sang `Status = CANCELLED` (giải phóng index khóa `uq_rental_line_active_copy`).
  - Ghi audit log `RENTAL_SLIP_CANCEL`.
- **Response (`200 OK`)**: `RentalDetailResponse` với trạng thái `CANCELLED`.

### 7. `POST /api/rentals/{id}/complete` — Thu đủ 100% cọc và kích hoạt phiếu thuê

- **Request body**:
  - `paymentMethod` (`PaymentMethod`: `CASH` hoặc `BANK_TRANSFER`, bắt buộc).
  - `idempotencyKey` (`string`, bắt buộc, tối đa 80 ký tự).
  - `cashReceived` (`long?`, tùy chọn khi `CASH`; nếu truyền phải `>= totalDeposit`).
  - `bankReference` (`string?`, tùy chọn khi `BANK_TRANSFER`, tối đa 80 ký tự).
  - `rentalDays` (`short?`, tùy chọn để cập nhật đồng bộ số ngày thuê cho toàn phiếu trước khi chốt, phải trong `1..tier.MaxRentalDays`).
- **Idempotency**:
  - Nếu `idempotencyKey` đã tồn tại và gắn đúng với `RentalSlipId == id` (đã `SUCCEEDED`), trả về `200 OK` cùng `RentalDetailResponse` hiện tại mà không tạo payment trùng.
  - Nếu `idempotencyKey` đã dùng cho chứng từ khác, trả `409 Conflict`.
- **Kiểm tra**:
  - Phiếu ở trạng thái `DRAFT` hoặc `AWAITING_DEPOSIT` và có ít nhất 1 `RentalLine` (`PENDING_DEPOSIT`).
  - Kiểm tra lại điều kiện khách (`IsFlagged`, quá hạn, nghĩa vụ chưa thanh toán, `heldBookCount + lines.Count <= tier.MaxBooks`).
  - Nếu `totalDeposit > 1_000_000` VNĐ (`BR-RENT-002`): bắt buộc khách có đủ `NationalId` và `Address` không rỗng; nếu thiếu trả `400 BadRequest` nêu rõ trường còn thiếu.
  - Kiểm tra lại toàn bộ `BookCopy` trong phiếu vẫn đang ở `Status == AVAILABLE`, `Availability ∈ {BOTH, RENTAL_ONLY}` và không bị khóa bởi hóa đơn bán `ACTIVE`.
- **Hành vi** (trong 1 database transaction):
  - Nếu `paymentMethod == CASH`, tự động tìm `CashSession` đang `OPEN` (nếu có) và gắn `CashSessionId` (theo pattern `CustomerBuybackService`).
  - Tạo bản ghi `PaymentModel`: `Direction = IN`, `PaymentType = RENTAL_DEPOSIT`, `Method = paymentMethod`, `Amount = totalDeposit`, `Status = SUCCEEDED`, `RentalSlipId = slip.Id`, `CashReceived`, `BankReference`, `IdempotencyKey`, `CreatedBy = actorId`, `PaidAt = now`.
  - Cập nhật `RentalSlip`: `Status = ACTIVE`, `ActivatedAt = now`, `RentDate = DateOnly.FromDateTime(now)`.
  - Cập nhật từng `RentalLine`: `Status = RENTING`, `DueAt = now.AddDays(line.InitialDays)` (và cập nhật `BaseRentFee` nếu `rentalDays` được đổi ở bước chốt).
  - Cập nhật từng `BookCopy`: `Status = RENTED`.
  - Ghi audit log `RENTAL_SLIP_COMPLETE`.
- **Response (`200 OK`)**: `RentalDetailResponse` ở trạng thái `ACTIVE` kèm thông tin chứng từ thanh toán cọc.

### 8. `POST /api/rentals/{id}/extensions` — Gia hạn phiếu thuê tại quầy

- **Request body**:
  - `daysAdded` (`short`, bắt buộc; phải thỏa `1 <= daysAdded <= policy.ExtensionDaysPerTime`, mặc định tối đa `7` ngày).
  - `note` (`string?`, tùy chọn).
- **Kiểm tra (`BR-RENT-007`, `EXT-001`, `EXT-002`)**:
  - Phiếu phải ở trạng thái `ACTIVE` và còn ít nhất 1 dòng `RENTING`.
  - Phiếu **phải còn hạn tại thời điểm gia hạn**: tất cả dòng `RENTING` phải thỏa `now <= line.DueAt`. Nếu quá hạn trả `409 Conflict` (*"Phiếu đã quá hạn, không được gia hạn."*).
  - Đọc `maxExtensions` và `extensionDaysPerTime` từ `SystemSettingsService.GetRentalPolicyAsync()` (mặc định `2` lần và `7` ngày/lần).
  - Kiểm tra số lần gia hạn hiện tại của phiếu/dòng: `line.ExtensionCount < maxExtensions`. Nếu đã đạt giới hạn trả `409 Conflict`.
  - Không có nghĩa vụ chưa thanh toán hoặc cờ chặn mới cần xử lý (nếu `Customer.IsFlagged`, trả `409 Conflict`).
- **Hành vi** (trong transaction):
  - **Không tạo payment / không thu tiền ngay** (`EXT-002`, `PDR-003`).
  - Với từng `RentalLine` đang `RENTING`:
    - `oldDueAt = line.DueAt`
    - `newDueAt = oldDueAt.AddDays(daysAdded)`
    - `extensionFee = RoundVnd(daysAdded * line.DailyRate * (1 - line.RentDiscountPct / 100))`
    - Tạo bản ghi `RentalExtensionModel` mới (`Seq = line.ExtensionCount + 1`, `ExtendedAt = now`, `DaysAdded = daysAdded`, `ExtensionFee = extensionFee`, `LatePenaltyLocked = 0`, `OldDueAt = oldDueAt`, `NewDueAt = newDueAt`, `PerformedBy = actorId`) — không ghi đè lịch sử cũ.
    - Cập nhật `line.ExtensionCount += 1`, `line.TotalDays += daysAdded`, `line.DueAt = newDueAt`, `line.ExtensionFeeTotal += extensionFee`.
  - Ghi audit log `RENTAL_SLIP_EXTEND`.
- **Response (`201 Created`)**: `RentalDetailResponse` với hạn trả mới, lịch sử gia hạn và phí dự kiến cập nhật.

### 9. `POST /api/rentals/{id}/return-quotes` — Kiểm định và báo giá quyết toán trả sách (Read-only, không ghi DB)

- **Request body**:
  - `returnedAt` (`DateTime?`, tùy chọn cho preview; mặc định thời điểm hiện tại của server `TimeProvider.GetUtcNow()`).
  - `items` (`List<ReturnLineEvaluationRequest>`, bắt buộc): mỗi phần tử đại diện cho **1 bản sách thuộc phiếu**:
    - `copyBarcode` (`string`, bắt buộc).
    - `condition` (`CopyCondition`: `NORMAL`, `DAMAGED`, `LOST`).
    - `damageConditionName` (`string?`): bắt buộc khi `condition == DAMAGED` và chọn mức thuộc khung chuẩn `SCR-SYS-01` (khớp theo `conditionName` trong `RentalPolicyConfigDto.DamagePenalties`, không gồm dòng "Mất sách").
    - `isCustomDamage` (`bool`, mặc định `false`): đặt `true` khi áp hư hỏng ngoại lệ đã/đang gửi qua `DamagePenaltyApprovalService`.
    - `customDamagePenaltyAmount` (`long?`): dùng để ước tính khi `isCustomDamage == true` nếu dòng chưa có số tiền duyệt lưu trên DB.
    - `damageNote` (`string?`, ghi chú tình trạng).
- **Kiểm tra (`BR-RETURN-001`, `BR-RENT-008`)**:
  - Phiếu phải ở trạng thái `ACTIVE`.
  - Không chấp nhận trả từng phần: `items` phải phủ **đủ 100% các `RentalLine` đang `RENTING`** của phiếu, không thiếu bản, không trùng `CopyBarcode`, và từ chối mọi `CopyBarcode` không thuộc phiếu (`400 BadRequest`).
- **Công thức tính trên từng dòng (theo `PDR-010`)**:
  - Nếu `condition == LOST`:
    - `chargedRentFee = 0`, `chargedExtensionFee = 0`, `lateDays = 0`, `chargedLatePenalty = 0`, `chargedDamagePenalty = 0`
    - `lostRetainedAmount = line.DepositAmount`
    - `lineTotalObligation = line.DepositAmount`
    - `copyStatusAfter = BookCopyStatus.LOST`
  - Nếu `condition ∈ {NORMAL, DAMAGED}`:
    - `actualDays = max(1, (short)Math.Ceiling((returnedAt - activatedAt).TotalHours / 24.0))`
    - `inTermDays = min(actualDays, line.TotalDays)`
    - `baseDays = min(inTermDays, line.InitialDays)`
    - `extDays = max(0, inTermDays - line.InitialDays)`
    - `discountFactor = 1m - (line.RentDiscountPct / 100m)`
    - `chargedRentFee = RoundVnd(baseDays * line.DailyRate * discountFactor)`
    - `chargedExtensionFee = RoundVnd(extDays * line.DailyRate * discountFactor)`
    - Quá hạn: `graceDeadline = line.DueAt.AddHours(policy.GracePeriodHours)`; nếu `returnedAt > graceDeadline`:
      - `lateDays = (short)Math.Ceiling((returnedAt - graceDeadline).TotalHours / 24.0)`
      - `chargedLatePenalty = min(line.BookPriceSnapshot, RoundVnd(lateDays * line.DailyRate * (policy.LatePenaltyRatePct / 100m)))`
    - Hư hỏng (khi `condition == DAMAGED`):
      - Nếu chọn mức trong khung chuẩn `SCR-SYS-01`: `chargedDamagePenalty = RoundVnd(line.BookPriceSnapshot * matchedPolicy.PenaltyPct / 100m)`, `requiresApproval = false`.
      - Nếu hư hỏng ngoại lệ (`isCustomDamage == true` hoặc `line.DamageNeedsApproval == true`):
        - Nếu `line.DamageApprovedBy != null`: lấy `line.ChargedDamagePenalty` đã được Admin duyệt (`approvalStatus = APPROVED`, `requiresApproval = false`).
        - Nếu chưa duyệt (`PENDING_APPROVAL` hoặc `REJECTED` hoặc chưa tạo yêu cầu duyệt): đánh dấu `requiresApproval = true` (chặn đóng phiếu tại `POST /returns`), vẫn trả số tiền ước tính để hiển thị.
    - `lineTotalObligation = chargedRentFee + chargedExtensionFee + chargedLatePenalty + chargedDamagePenalty`
    - `copyStatusAfter = condition == NORMAL ? BookCopyStatus.AVAILABLE : BookCopyStatus.DAMAGED`
- **Tổng hợp cấp phiếu**:
  - `totalDeposit = Sum(line.DepositAmount)`
  - `totalObligation = Sum(lineTotalObligation)`
  - `netSettlement = totalDeposit - totalObligation`
    - Nếu `netSettlement >= 0`: `refundAmount = netSettlement`, `additionalAmountDue = 0` (hoàn cọc cho khách).
    - Nếu `netSettlement < 0`: `refundAmount = 0`, `additionalAmountDue = -netSettlement` (khách cần thanh toán bổ sung).
  - `eligibleSpendGain = Sum(chargedRentFee + chargedExtensionFee)` (chỉ các dòng không mất — `BR-MEMBER-002`, `BR-MEMBER-003`).
  - `canSettle`: `true` chỉ khi mọi dòng hợp lệ và không còn dòng nào `requiresApproval == true`.
- **Bảng ví dụ số tham chiếu (`PDR-010`, làm tròn số nguyên VNĐ)**:

| Tình huống | Đầu vào mẫu | Kết quả mong đợi |
| --- | --- | --- |
| Trả sớm (hạng Bạc `-5%`) | `BookPrice = 100.000`, `DailyRate = 3.000`, `InitialDays = 7`, giữ 50 giờ (`actualDays = ceil(50/24) = 3`), `NORMAL` | `ChargedRentFee = Round(3 * 3.000 * 0.95) = 8.550`; `Refund = 91.450`; `EligibleSpend += 8.550` |
| Gia hạn 1 lần (+5 ngày), trả sau 9 ngày (Thường `0%`) | `DailyRate = 2.000`, `InitialDays = 7`, `TotalDays = 12`, giữ 9 ngày, `NORMAL` | `baseDays = 7` → `ChargedRentFee = 14.000`; `extDays = 2` → `ChargedExtensionFee = 4.000`; `EligibleSpend += 18.000` |
| Trả trễ 1 giờ 59 phút | `gracePeriodHours = 2`, `returnedAt = DueAt + 1h59m` | `LateDays = 0`, `ChargedLatePenalty = 0` |
| Trả trễ 2 giờ 1 phút (mức phạt `150%`) | `DailyRate = 3.000`, `BookPrice = 100.000`, `returnedAt = DueAt + 2h01m` | `LateDays = ceil(1m / 24h) = 1`; `ChargedLatePenalty = Round(1 * 3.000 * 1.5) = 4.500` (không giảm theo hạng) |
| Trả trễ rất lâu (chạm trần giá bán) | `DailyRate = 3.000`, `BookPrice = 50.000`, `LateDays = 20` | `20 * 3.000 * 1.5 = 90.000` → bị trần tại `ChargedLatePenalty = 50.000` |
| Hư hỏng chuẩn 40% (`SCR-SYS-01`) | `BookPrice = 85.000`, `condition = DAMAGED` (40%) | `ChargedDamagePenalty = 34.000`; `BookCopy → DAMAGED`; không cộng vào `EligibleSpend` |
| Phiếu 2 cuốn: 1 cuốn mất + 1 cuốn bình thường | Cuốn 1 (`Deposit = 100.000`, `LOST`); Cuốn 2 (`Deposit = 80.000`, `DailyRate = 2.000`, giữ 5 ngày, Thường `0%`, `NORMAL`) | Cuốn 1: `LostRetainedAmount = 100.000`, phí thuê/trễ = `0`, `BookCopy → LOST`. Cuốn 2: `ChargedRentFee = 10.000`, `BookCopy → AVAILABLE`. Tổng hoàn cọc = `180.000 - 110.000 = 70.000`; `EligibleSpend += 10.000` |
| Làm tròn VNĐ lẻ `.5` | `DailyRate = 2.500`, `actualDays = 1`, hạng Bạc (`-5%`) → `2.375` hoặc `DailyRate = 2.550`, `-5%` → `2.422,5` | `Math.Round(2422.5m, 0, MidpointRounding.AwayFromZero) = 2.423` VNĐ |
- **Response (`200 OK`)**: `ReturnQuoteResponse` đầy đủ breakdown từng dòng và tổng hợp cấp phiếu (không thay đổi DB).

### 10. `POST /api/rentals/{id}/returns` — Quyết toán toàn bộ phiếu, cập nhật bản sách và đóng phiếu

- **Request body**:
  - `items` (`List<ReturnLineEvaluationRequest>`, bắt buộc — giống `return-quotes`, server **luôn tự tính lại toàn bộ số tiền**, không tin số tiền FE gửi lên).
  - `settlementMethod` (`PaymentMethod?`: `CASH` hoặc `BANK_TRANSFER`; bắt buộc khi `refundAmount > 0` hoặc `additionalAmountDue > 0`).
  - `idempotencyKey` (`string`, bắt buộc, tối đa 80 ký tự).
  - `cashReceived` (`long?`, tùy chọn khi `additionalAmountDue > 0 && settlementMethod == CASH`; nếu truyền phải `>= additionalAmountDue`).
  - `bankReference` (`string?`, tùy chọn khi `settlementMethod == BANK_TRANSFER`).
- **Idempotency**:
  - Nếu `idempotencyKey` đã tạo thanh toán/quyết toán thành công cho chính phiếu `id` (đã `RETURNED`), trả `200 OK` cùng kết quả quyết toán hiện có.
- **Kiểm tra**:
  - Phiếu phải ở trạng thái `ACTIVE` và chưa có `ReturnModel` nào ở trạng thái `SETTLED`.
  - Đủ 100% `CopyBarcode` thuộc phiếu, không thiếu/trùng/lạ (`BR-RENT-008`, `BR-RETURN-001`).
  - Không còn dòng hư hỏng ngoại lệ nào chưa được Admin phê duyệt (`DamageNeedsApproval == true && DamageApprovedBy == null` → trả `409 Conflict` nêu rõ các `CopyBarcode` đang chờ Admin duyệt).
  - Nếu `additionalAmountDue > 0` hoặc `refundAmount > 0`, bắt buộc có `settlementMethod`.
- **Hành vi** (trong 1 database transaction):
  - Server tính toán chính thức bằng đúng logic của `return-quotes` tại thời điểm `now = TimeProvider.GetUtcNow()`.
  - Tạo `ReturnModel`: `ReturnNo` duy nhất (`RET-YYYYMMDD-NNNN`), `SlipId = slip.Id`, `Status = SETTLED`, `ReturnedAt = now`, `SettledAt = now`, `CreatedBy = actorId`.
  - Phân bổ `RefundAmount` và `AdditionalAmountDue`/`AdditionalAmountPaid` và ghi đầy đủ các cột `ReturnId`, `CopyCondition`, `DamageLevelId = null`, `DamageNote`, `LateDays`, `ChargedRentFee`, `ChargedExtensionFee`, `ChargedLatePenalty`, `ChargedDamagePenalty`, `LostRetainedAmount` trên từng `RentalLine`:
    - Dòng `LOST`: `RentalLine.Status = LOST`, `BookCopy.Status = LOST`.
    - Dòng `NORMAL`: `RentalLine.Status = RETURNED`, `BookCopy.Status = AVAILABLE`.
    - Dòng `DAMAGED`: `RentalLine.Status = RETURNED`, `BookCopy.Status = DAMAGED`.
  - Tạo `PaymentModel` (nếu số tiền quyết toán > 0):
    - Khi `refundAmount > 0`: `Direction = OUT`, `PaymentType = DEPOSIT_REFUND`, `Amount = refundAmount`, `ReturnId = bookReturn.Id`, `RentalSlipId = slip.Id`, `Status = SUCCEEDED`, gắn `CashSessionId` đang `OPEN` nếu `CASH`.
    - Khi `additionalAmountDue > 0`: `Direction = IN`, `PaymentType = RETURN_CHARGE`, `Amount = additionalAmountDue`, `ReturnId = bookReturn.Id`, `RentalSlipId = slip.Id`, `Status = SUCCEEDED`, gắn `CashSessionId` đang `OPEN` nếu `CASH`.
    - (Trường hợp `refundAmount == 0 && additionalAmountDue == 0`: cọc khấu trừ vừa đủ 100%, không cần phát sinh dòng thu/chi tiền mặt bổ sung.)
  - Đóng `RentalSlip`: `Status = RETURNED`, `ClosedAt = now`.
  - Cộng `eligibleSpendGain = Sum(ChargedRentFee + ChargedExtensionFee)` vào `Customer.EligibleSpend` và gọi `MembershipService.RecalculateCustomerTierAsync(customer.Id)` (`BR-MEMBER-001`–`BR-MEMBER-003`).
  - Ghi audit log `RENTAL_SLIP_RETURN_SETTLED` (và audit biến động trạng thái bản sách nếu cần).
- **Response (`201 Created`)**: `ReturnSettlementResponse` gồm thông tin lượt trả (`returnNo`, `settledAt`), chi tiết từng bản sách, bảng khấu trừ, số tiền hoàn/thu thêm, thanh toán phát sinh và hạng thành viên sau khi tính lại.

## Alternate and Error Flows

| Tình huống | HTTP Status | Hành vi |
| --- | :---: | --- |
| Vai trò `INVENTORY_MANAGER` gọi bất kỳ endpoint `/api/rentals*` nào | `403 Forbidden` | Chặn bởi `PermissionAttribute` / `RolePermissionService`. |
| Khách không tồn tại / phiếu không tồn tại / `CopyBarcode` không tồn tại | `404 Not Found` | Thông báo rõ đối tượng không tìm thấy. |
| Khách bị `IsFlagged`, đang có phiếu quá hạn, còn nghĩa vụ chưa trả hoặc đã giữ đủ `MaxBooks` | `409 Conflict` | Trả rõ lý do chặn; không tạo phiếu nháp. |
| `BookCopy` không ở `AVAILABLE`, chỉ bán (`SALE_ONLY`), thiếu `SellingPrice`/`RentalRate <= 0` | `400 Bad Request` / `409 Conflict` | Từ chối khóa bản sách, không đổi dữ liệu. |
| Hai giao dịch đồng thời quét cùng một `CopyBarcode` | `409 Conflict` | Unique index `uq_rental_line_active_copy` chặn bản ghi thứ hai; bên thua nhận lỗi xung đột rõ ràng. |
| Tổng cọc `> 1.000.000` VNĐ nhưng khách thiếu `NationalId` hoặc `Address` khi `complete` | `400 Bad Request` | Không thu cọc, không kích hoạt phiếu; chỉ rõ trường hồ sơ còn thiếu. |
| Gia hạn phiếu quá hạn, đã đủ `maxExtensions`, hoặc `daysAdded` ngoài `1..extensionDays` | `400 Bad Request` / `409 Conflict` | Không tạo `RentalExtension`, không đổi `DueAt`. |
| Trả thiếu bản sách, quét trùng hoặc quét `CopyBarcode` không thuộc phiếu | `400 Bad Request` | Từ chối báo giá và từ chối quyết toán; không trả từng phần. |
| Có dòng hư hỏng ngoại lệ chưa được Admin phê duyệt khi gọi `POST /returns` | `409 Conflict` | Chặn đóng phiếu; giữ phiếu ở `ACTIVE` và trả danh sách dòng chờ duyệt. |
| Trùng `idempotencyKey` trên cùng phiếu khi retry do mất mạng | `200 OK` | Trả lại kết quả đã hoàn tất, không tạo thanh toán trùng. |

## Data and State Changes

- **Trạng thái `RentalSlip`**: `DRAFT` → `CANCELLED` (khi hủy) hoặc `DRAFT` → `ACTIVE` (khi đủ cọc) → `RETURNED` (khi quyết toán xong).
- **Trạng thái `RentalLine`**: `PENDING_DEPOSIT` → xóa / `CANCELLED` (khi bỏ dòng hoặc hủy phiếu) hoặc `PENDING_DEPOSIT` → `RENTING` (khi đủ cọc) → `RETURNED` / `LOST` (khi quyết toán).
- **Trạng thái `BookCopy`**: `AVAILABLE` → `RENTED` (khi `complete`) → `AVAILABLE` (`NORMAL`) / `DAMAGED` (`DAMAGED`) / `LOST` (`LOST`) (khi `returns`).
- **Snapshot bất biến**: `TierId`, `BookPriceSnapshot`, `DepositAmount`, `DailyRate`, `RentDiscountPct`, `InitialDays`, `RentalExtension` không bị thay đổi nếu Admin sửa giá bản sách hay chính sách `SCR-SYS-01` sau đó (`BR-CONFIG-002`).
- **Audit Log**: Ghi append-only cho `RENTAL_SLIP_CREATE`, `RENTAL_SLIP_CANCEL`, `RENTAL_SLIP_COMPLETE`, `RENTAL_SLIP_EXTEND`, `RENTAL_SLIP_RETURN_SETTLED`.
- **Legacy schema note**: Cột `RentalLine.DamageLevelId` để `null`; bảng `damage_levels` giữ nguyên chưa xóa (`PDR-010`).

## Acceptance Criteria

- [ ] **AC-01 (Điều kiện khách)**: Khách bị `IsFlagged`, đang có phiếu quá hạn, còn nợ chưa thanh toán, hoặc đang giữ đủ `MaxBooks` bị chặn khi gọi `POST /api/rentals` với lý do rõ ràng và không sinh bản ghi `RentalSlip`.
- [ ] **AC-02 (Khóa bản sách & kênh thuê)**: `POST /api/rentals/{id}/lines` chỉ nhận `BookCopy` trạng thái `AVAILABLE`, kênh `BOTH`/`RENTAL_ONLY`, có `SellingPrice > 0` và `RentalRate > 0`; hai yêu cầu đồng thời cho cùng một `CopyBarcode` chỉ một bên thành công, bên còn lại nhận `409`.
- [ ] **AC-03 (Giải phóng khóa)**: `DELETE /api/rentals/{id}/lines/{lineId}` và `POST /api/rentals/{id}/cancel` giải phóng khóa để `CopyBarcode` đó có thể đưa ngay vào giao dịch khác.
- [ ] **AC-04 (Cọc 100% & CCCD > 1 triệu)**: `POST /api/rentals/{id}/complete` tính cọc bằng đúng 100% tổng `BookPriceSnapshot` (không áp chiết khấu hạng), yêu cầu đủ `NationalId` và `Address` khi tổng cọc `> 1.000.000` VNĐ, chỉ chuyển phiếu → `ACTIVE` và sách → `RENTED` sau khi ghi payment cọc thành công, và đảm bảo idempotent theo `idempotencyKey`.
- [ ] **AC-05 (Gia hạn tại quầy)**: `POST /api/rentals/{id}/extensions` chỉ thành công khi phiếu `ACTIVE`, còn hạn, số lần < `maxExtensions` (mặc định 2), số ngày trong `1..7`; không phát sinh payment; lưu lịch sử `RentalExtension` mới không ghi đè lần cũ.
- [ ] **AC-06 (Trả toàn bộ & tính phí thực tế)**: `POST /api/rentals/{id}/return-quotes` và `POST /api/rentals/{id}/returns` từ chối trả thiếu/trùng/lạ `CopyBarcode`; khách trả sớm chỉ bị tính phí theo số ngày thực tế đã giữ (làm tròn lên block 24h, tối thiểu 1 ngày) có giảm theo hạng; không tính trùng phí thuê gốc và gia hạn.
- [ ] **AC-07 (Miễn phạt & quá hạn)**: Trả trễ trong vòng `gracePeriodHours` (2h) không bị phạt; quá 2h làm tròn lên theo block 24h, phạt `150% * DailyRate` mỗi ngày, không giảm theo hạng và không vượt `BookPriceSnapshot`.
- [ ] **AC-08 (Hư hỏng chuẩn, ngoại lệ & mất sách)**: Hư hỏng thuộc khung `SCR-SYS-01` áp đúng `%` từ `SystemSettingsService` và chuyển bản sách → `DAMAGED`; hư hỏng ngoại lệ chưa được Admin duyệt bị chặn quyết toán (`409`); bản `LOST` giữ 100% cọc, không tính phí thuê/gia hạn/trễ, bản sách → `LOST`, các bản khác trong cùng phiếu vẫn tính bình thường.
- [ ] **AC-09 (Quyết toán & thành viên)**: Cọc dư ghi `DEPOSIT_REFUND` (`OUT`), cọc thiếu ghi `RETURN_CHARGE` (`IN`); chỉ cộng `ChargedRentFee + ChargedExtensionFee` vào `Customer.EligibleSpend` và tự tính lại hạng qua `MembershipService`.
- [ ] **AC-10 (RBAC & Frontend `/pos`)**: `INVENTORY_MANAGER` nhận `403` trên cả 10 endpoint; 3 tab Thuê / Gia hạn / Trả tại `/pos` dùng dữ liệu API thật thay cho fixture cứng và không tự quyết định số tiền chính thức thay Backend.

## Non-functional Requirements

- **Tính nguyên tử & toàn vẹn dữ liệu**: `complete`, `extensions`, `cancel`, `returns` chạy trong database transaction; dựa trên partial unique index `uq_rental_line_active_copy` để chống double-booking.
- **Bảo mật**: Bảo vệ bằng cookie session + CSRF (`ADR-005`, `ADR-009`), RBAC động `RolePermissionService` (`ADR-007`), audit log append-only (`AUD-001`).
- **Contract Sync**: Sau khi hoàn thiện backend endpoints/DTOs, phải sinh lại `app/frontend/src/contract/api-contract.ts` từ OpenAPI (`/openapi/v1.json`).

## Open Questions

- `OQ-006` (`P0` cho tích hợp VietQR/webhook tự động): Tạm thời nằm ngoài phạm vi đợt này; thanh toán chuyển khoản tại quầy dùng phương thức `BANK_TRANSFER` xác nhận thủ công kèm `idempotencyKey` và `bankReference` (tương tự `CustomerBuybackService`) và sẽ kết nối webhook tự động khi Phase 06 hoàn tất.
- `OQ-007` (`P1` cho thông báo Zalo): Lỗi/chưa cấu hình thông báo Zalo không được chặn hay rollback giao dịch thuê/gia hạn/trả (`BR-INT-003`).
