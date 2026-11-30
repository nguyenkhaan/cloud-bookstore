# POS, ca két, HRM và PayOS — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nối API thật cho POS/ca két/HRM; payment làm sau cùng, webhook PayOS hoặc sync xác thực trực tiếp với PayOS xác nhận tiền vào.

**Architecture:** Sale, rental và return được làm theo lát cắt dọc tới ranh giới payment pending. Source giữ status hiện có; backend chỉ finalize sau khi payment thành công. Payment là boundary cuối gồm cash ledger, PayOS payment link/webhook, rồi QR UI/UAT. ASP.NET Core là nguồn tính tiền/state/quyền/transaction; React dùng TanStack Query và contract OpenAPI sinh tự động.

**Tech Stack:** ASP.NET Core 10, EF Core 10/Npgsql/PostgreSQL, xUnit, React 19, TypeScript, Vite, TanStack Query v5, React Router v7, Bun, PayOS REST/HMAC-SHA256.

**Spec:** [design Draft / In Review](../designs/2026-11-30-pos-hrm-api-integration-design.md), `PAY-*`, `CASH-*`, `SALE-*`, `RENT-*`, `RETURN-*`, `SHIFT-001`, `ATT-*`.

## Global Constraints

- The owner identifies production's database source as `DatabaseUrl` in `appsettings.json`; do not substitute `DATABASE_URL`, `ConnectionStrings:DefaultConnection`, seed JSON, or another source when reasoning about production data. This checkout's `Program.cs` and design-time factory currently use `ConnectionStrings:DefaultConnection`, while checked-in `appsettings.json` has no `DatabaseUrl` key. Treat this as an unresolved mismatch; do not infer or print configured values, or run database operations against either setting until resolved. Tests must use explicit disposable local `TEST_POSTGRES_CONNECTION`, never appsettings.
- `OQ-003`, `OQ-004`, `OQ-006` đã được giải quyết tại `BUSINESS_RULES.md`/`ADR-008`; không hardcode chính sách hư hỏng từ seed. Lịch tuần ngoài phạm vi hiện tại theo PDR-006; các trạng thái ca qua ngày/OT phụ thuộc `OQ-010`.
- Damage `PenaltyPct`/`CopyStatusAfter` phải đọc từ database lúc tạo quote, rồi snapshot theo revision; thiếu cấu hình thì fail closed. Không dùng `data.json` hoặc model defaults làm nguồn policy. `BR-RENT-002`, `BR-LATE-*`, `BR-LOST-001` còn Proposed: không đưa các ngưỡng/công thức đó vào code.
- `CopyBarcode` định danh bản vật lý; backend tính tiền VNĐ bằng `long`; frontend không gửi total đã chốt.
- Trước Task 13, không source nào được finalize từ client: sale giữ `DRAFT` khi payment `PENDING`, rental giữ `AWAITING_DEPOSIT`, return settlement ở trạng thái chờ; không UI/API nào tự đặt payment `SUCCEEDED`.
- Nếu cần simulator cho test, chỉ DI ở Development/test và production fail-closed. Không có endpoint/UI “thanh toán thành công giả”.
- Command có `Idempotency-Key`, `expectedVersion`, audit actor từ JWT, transaction PostgreSQL và operation permission; contract frontend chỉ sinh qua `bun run generate:api`.
- Secret PayOS chỉ ở backend secret manager/environment; không có `VITE_*`, response, log, fixture hay Git.
- Kết thúc **mỗi task** bằng focused test, gates liên quan và `git diff --check`; khi commit, stage đầy đủ các file thực tế của task (kể cả `app/backend/Program.cs` và contract sinh ra), kiểm tra staged diff, không stage thay đổi không liên quan.

## Review Focus

1. Claim cùng `CopyBarcode` từ hai thu ngân chỉ một request thành công — Task 3 PostgreSQL concurrency test.
2. Retry/refresh command không nhân đôi chứng từ hoặc payment — Tasks 5–9, 13.
3. Đổi khách/dòng khi chờ thanh toán hủy quote/claim cũ — Tasks 5–9.
4. Cashier/Inventory không thể đọc hoặc sửa record HR của người khác — Tasks 10–11.
5. Webhook, query ReturnUrl hay BroadcastChannel không thể giả thành công — Tasks 14–16.

## Dependency graph và cấu trúc

```text
Task 0: soạn một SQL migration → Task 1: Accepted SSOT → chốt SQL + user chạy
                                 → PostgreSQL test harness → reservation/idempotency
                                        ├→ lookup → sale → rental → renewal → return
                                        └→ per-shift attendance read → check-in/out/payroll bridge
cash-session core → harden buyback/payroll → cash settlement → PayOS adapter → webhook → QR UI/UAT
settlement/refund → sale reversal; per-shift attendance read → check-in/out/payroll bridge
```

| Khu vực      | Chủ thể chính                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------- |
| Shared POS    | `BookCopyReservationModel`, `BookCopyReservationService`, `Dto/PosDto`                            |
| POS           | `CashSessionService`, `SaleService`, `RentalService`, `ReturnService` và controller/DTO riêng |
| Payment cuối | `PaymentService`, `IPaymentGateway`, `PayOsPaymentGateway`, `PayOsWebhookInboxModel`            |
| Frontend      | feature service/hook/type cho shift, sale, rental, return, payment; panel hiện có chỉ là consumer   |
| HRM           | `Roster*`, `AttendanceService`; dùng lại `HrRequestService`/`HrPayrollService`                |

## Ordered tasks

### Task 0: Chuẩn bị một SQL migration duy nhất cho toàn bộ kế hoạch

**Files:**

- Create: `app/backend/sql/POS-HRM-API-IMPLEMENTATION-001.sql`
- Create: `app/backend/src/Scripts/ManualSqlMigrationRunner.cs`
- Modify: `app/backend/Program.cs`
- Inspect: `app/backend/src/Data/AppDbContext.cs`, model và migrations EF hiện có; các quyết định/spec ở Task 1 và thiết kế mục 7.

**Interfaces:** Một script PostgreSQL chứa DDL, constraint/index và backfill thực sự cần cho Tasks 3–17. `dotnet run --no-launch-profile -- --apply-pos-hrm-sql` đọc `ConnectionStrings:DefaultConnection` và chạy đúng script. Script ghi nhận riêng trong `AppManualMigrations`, không sửa `__EFMigrationsHistory`; implementation phải map EF model/snapshot theo schema này và không tạo migration SQL thứ hai.
**Acceptance:** Runner chỉ nhận cờ cố định, không nhận path SQL tùy ý, không log connection string; chạy thành công trên PostgreSQL tạm dựng từ chuỗi EF hiện có, giữ nguyên draft cũ và dừng an toàn khi có xung đột/lần chạy lại. Người dùng tự áp dụng lên DB đích; agent không chạy DDL trên DB đích.

- [X] Khảo sát EF schema, migration history, query/index hiện có cho reservation, sale/reversal, rental/return, payment/inbox, cash và roster/attendance. Evidence: database cấu hình trong `appsettings.json` ở baseline `20261125190809_AddHrmWaveBPayrollAndPayslips`; có 1 phiếu thuê nháp với 1 dòng `PENDING_DEPOSIT`, 1 phiếu trả nháp chưa gắn dòng, không có payment pending, 1 cash session chưa đóng. Index cash hiện tại đã là unique constant partial index; EF model trong checkout cần được đồng bộ để không làm yếu invariant này. `ReturnModel.ReturnedAt` hiện non-null và mặc định `now()`.
- [X] Tạo file duy nhất `app/backend/sql/POS-HRM-API-IMPLEMENTATION-001.sql`. Các policy tài chính chưa chốt chỉ được lưu thành snapshot/amount do server tính; file không đặt giá thuê, tỷ lệ phạt, làm tròn hoặc quyết định payout.
- [X] Thêm transaction, advisory lock, lock/statement timeout, baseline guard, cash/copy-conflict preflight; dừng thay vì tự xóa dữ liệu. Backfill draft sale/thuê đang tồn tại vào reservation `LegacyHold` không hết hạn cho tới khi được tiếp tục/hủy rõ ràng. Ghi nhận script trong `AppManualMigrations`, không sửa EF history. Backup trước khi chạy; nếu lỗi trước COMMIT, PostgreSQL rollback toàn transaction.
- [X] Kiểm thử trên PostgreSQL 17 tạm: dựng đầy đủ baseline bằng toàn bộ chuỗi EF, áp dụng script, kiểm tra version column/return receipt/cash index/manual marker; lần chạy hai bị từ chối. Fixture có copy đang thuê và bán đồng thời bị preflight chặn, transaction rollback sạch; fixture draft thuê được backfill thành legacy hold.
- [X] Thêm CLI runner dùng connection string backend, không khởi động HTTP server, không log secret; xác nhận command áp dụng script trên DB tạm và exit code 1 khi chạy lại. Lệnh production từ `app/backend`: `dotnet run --no-launch-profile -- --apply-pos-hrm-sql`. Các task triển khai API vẫn phụ thuộc Task 1 Accepted và xác nhận người dùng đã áp dụng script thành công.
- [X] Ghi rõ quy tắc nếu phát hiện schema thiếu trước khi người dùng chạy: cập nhật **cùng file** và chạy lại kiểm chứng trên database tạm; sau khi đã chạy, không âm thầm sửa file hay tạo migration thứ hai.

**Lệnh áp dụng từ thư mục `app/backend` (đọc `ConnectionStrings:DefaultConnection` mà không in connection string):**

```bash
dotnet run --no-launch-profile -- --apply-pos-hrm-sql
```

### Task 1: Chốt SSOT, mở P0 và baseline

**Files:**

- Create: `docs/decisions/ADR-008-payos-inbound-payment-link-and-webhook.md`, `docs/specs/PAY-001-007-counter-payment.md`, `docs/specs/CASH-001-005-cash-session.md`, `docs/specs/SALE-001-008-counter-sale.md`, `docs/specs/RENT-001-005-EXT-001-002-counter-rental.md`, `docs/specs/RETURN-001-006-settlement.md`, `docs/specs/SHIFT-001-ATT-001-api-integration.md`
- Modify: `docs/{OPEN_QUESTIONS,FEATURE}.md`, `docs/requirements/BUSINESS_RULES.md`, `docs/decisions/README.md`, `docs/plans/{README.md,todo.md}`, `docs/architecture/SYSTEM_CONTEXT.md`, related active design/specs/plans that still treated the resolved P0s or weekly roster as current scope.

**Dependency:** Task 0 supplies the additive schema. Policy-dependent code/mutations remain blocked until the relevant artifacts in this task are Accepted; the user can apply the schema script independently.

**Interfaces:** Produces Accepted state machines for cash, sale, rental, return, per-shift attendance and PayOS inbound-only. Weekly roster API/publish is excluded by the user's scope decision and PDR-006.
**Acceptance:** Không P0 nào còn chặn task mutation; PayOS Return/Cancel UI-only, webhook authoritative; payout vẫn ngoài scope; không triển khai weekly roster hoặc attendance-period lock riêng.

**Migration note:** Người dùng đã xác nhận đã chạy SQL Task 0 lên production. Giữ nguyên `hr_rosters`, `hr_shift_slots`, `hr_shift_assignments` và FK đã tạo; không drop, không thêm API/consumer cho weekly roster trong scope hiện tại.

- [X] Write the decision/spec/rule changes and their Given/When/Then acceptance criteria. The user confirmed the 24-hour rental rate rule, round-up to whole VND, database-driven damage policy, PayOS inbound-only and per-shift HR scope.
- [X] Obtain human approval for the confirmed policies; mark the reviewed ADR/specs Accepted. Leave `BR-RENT-002`, `BR-LATE-*`, `BR-LOST-001` Proposed, and `OQ-005`/`OQ-008`/`OQ-010` as gates for only the affected branches.
- [X] Add `POS-HRM-API-000…017` index rows to `todo.md`.
- [X] Verify: `rg -n 'OQ-00[346]' docs && git diff --check`.
- [X] Commit:

```bash
git add docs/decisions docs/specs docs/OPEN_QUESTIONS.md docs/FEATURE.md docs/requirements/BUSINESS_RULES.md docs/plans
git commit -m "docs: accept POS HRM payment specifications"
```

### Task 2: PostgreSQL integration harness and contract preflight

**Files:**

- Create: `app/backend.IntegrationTests/{backend.IntegrationTests.csproj,PostgresFixture.cs,DatabaseConcurrencyTests.cs}`
- Modify: `backend.sln`
- Inspect: existing `app/frontend/package.json` `generate:api` script; do not change it if it already fails on an unreachable OpenAPI endpoint.

**Interfaces:** Provides `TEST_POSTGRES_CONNECTION` and a transaction-cleanup fixture for Tasks 3–16. Integration tests never read production `DatabaseUrl`, `appsettings.json`, or production configuration.
**Acceptance:** Connection guard allows only loopback hosts and a standalone `test`, `tests`, or `integration` database-name token; a missing variable skips only the PostgreSQL-specific test, while an invalid supplied value fails. PostgreSQL transaction rollback releases its advisory lock for a competing connection. No schema or data is created by this harness. API contract generation remains an explicit preflight via the existing `bun run generate:api` command.

- [X] Add a standalone integration-test project and include it in `backend.sln`; do not alter the unit-test project or frontend package because existing dependencies/scripts suffice.
- [X] Add local-only connection validation and rollback-on-dispose transaction fixture; never print the connection string.
- [X] Verify guard rejection (including `cloudbookstore_latest`) and transaction lock isolation on a disposable PostgreSQL 17 container; no migration/DDL runs.
- [X] Reuse the existing API contract preflight command from `app/frontend`: `bun run generate:api` against `http://localhost:4000/openapi/v1.json`. It was not invoked because this task changes no API contract; starting the app for it could load production `DatabaseUrl` from `appsettings.json`.
- [X] `dotnet build backend.sln --no-restore`: passed, 0 warnings/errors. Focused integration tests on PostgreSQL 17: 4/4 passed. Full `dotnet test backend.sln --no-build`: 318/319 unit tests passed, plus 4/4 integration tests; the existing unrelated `StockOutServiceTests.CreateAndConfirmStockOut_TransitionsCopyStatusToDisposedAndBlocksRentedCopies` fails with `NotFoundException` in `StockOutHelper.GetByIdAsync`.
- [X] `git diff --check` passed.
- [X] Commit: `git commit -m "test: add PostgreSQL integration harness for POS workflows"`

### Task 3: Shared reservation, version and idempotency

**Files:**

- Create: `app/backend/src/Models/{BookCopyReservationModel,PosCommandIdempotencyModel}.cs`, `app/backend/src/Services/{BookCopyReservationService,PosCommandIdempotencyService}.cs`, `app/backend/src/Dto/PosDto/CommandDtos.cs`, `app/backend.Tests/Services/BookCopyReservationServiceTests.cs`, `app/backend.IntegrationTests/BookCopyReservationConcurrencyTests.cs`
- Modify: `app/backend/src/{Data/AppDbContext.cs,Models/SaleInvoiceModel.cs,Models/RentalSlipModel.cs,Models/ReturnModel.cs}`, `app/backend/Program.cs`

**Interfaces:** Produces `ClaimAsync(...)`, `ReleaseOwnerAsync(ownerId)`, optimistic version and idempotency lookup for later source services. `ExpiresAt = NULL` with `LegacyHold = true` means an existing draft has no accepted expiry and can only be released by explicit resume/cancel.
**Acceptance:** One active claim per copy over sale+rental, deterministic locking, cancellation/expiry releases atomically, key+different payload returns 409. A pending PayOS link prevents release until provider cancellation/expiry is confirmed; late paid events enter reconciliation.

- [x] Write duplicate/cross-channel/expiry/idempotency PostgreSQL tests; PayOS cancel/expiry versus webhook race tests remain in Tasks 14–15.
- [x] Map EF models to the single SQL schema from Task 0; preserve legacy history and create no additional migration.
- [x] Implement source-owned claim/release service, optimistic versions, idempotency and DI registration.
- [x] Verify focused unit test (1/1), PostgreSQL 17 integration tests (5/5), single SQL migration on disposable DB, backend build (0 warnings/errors), and `git diff --check`.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/backend.IntegrationTests
git commit -m "feat: add shared copy reservation and command concurrency guards"
```

### Task 4: POS lookup and QuickSeriesPicker

**Files:**

- Create: `app/backend/src/{Dto/PosDto/PosLookupDtos.cs,Services/PosLookupService.cs,Controllers/PosLookupController.cs}`, `app/frontend/src/features/pos/pos-lookup.{service,hook,type}.ts`, `app/frontend/tests/pos-lookup.test.mjs`
- Modify: `app/frontend/src/features/pos/components/{QuickSeriesPickerModal,PosScannerField,PosSalePanel,PosRentalPanel}.tsx`, `app/backend/Program.cs`

**Interfaces:** Produces `GET /api/pos/series/{seriesId}/picker?mode=sale|buyback`; GET previews availability but never creates reservation.
**Acceptance:** Sale needs available `CopyBarcode`; buyback retains edition flow; no cost-price leak.

- [x] Cover BOTH/SALE_ONLY, same-ISBN edition ambiguity, missing sale barcode, and buyback edition selection in focused service tests.
- [x] Implement server lookup projection and staff permission checks; register `PosLookup` in the dynamic RBAC catalog. Sale responses contain only available sale-channel CopyBarcode and never cost price.
- [x] Generate the contract and bind the picker and sale scanner to live API lookups; leave transaction and buyback execution fixtures for their later tasks.
- [ ] Verify full gates and keyboard/responsive smoke. Backend build and focused tests pass; frontend build/lint pass, while the full frontend suite has an unrelated existing HR attendance structure-test failure.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/frontend/src app/frontend/tests
git commit -m "feat: connect POS book lookup and series picker"
```

### Task 5: Sale draft and server quote, awaiting payment

**Files:**

- Create: `app/backend/src/{Dto/SaleDto/SaleDtos.cs,Services/SaleService.cs,Controllers/SalesController.cs}`, `app/backend.Tests/Services/SaleServiceTests.cs`, `app/frontend/src/features/pos/sale.{service,hook,type}.ts`, `app/frontend/tests/pos-sale.test.mjs`
- Modify: `app/backend/src/{Models/SaleInvoiceModel.cs,Models/SaleInvoiceLineModel.cs,Data/AppDbContext.cs}`, `app/frontend/src/features/pos/components/{PosSalePanel,PosPaymentPanel}.tsx`

**Interfaces:** Produces draft/lines/quote/cancel/receipt endpoints and `AWAITING_PAYMENT`; consumes Task 3 reservation.
**Acceptance:** Backend snapshots tier/price/discount; cancel releases claim; no payment, SOLD copy or PAID invoice yet.

- [ ] Write failing tests for guest/tier/price change/duplicate scan/customer change/cancel release.
- [ ] Implement command transaction, version and audit; add expected OpenAPI responses.
- [ ] Generate contract and bind cart/customer/scanner UI to hooks; show “Chờ thanh toán”.
- [ ] Verify focused, PostgreSQL and full gates.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/backend.IntegrationTests app/frontend/src app/frontend/tests
git commit -m "feat: add POS sale drafts awaiting payment"
```

### Task 6: Rental eligibility, draft and pending deposit

**Files:**

- Create: `app/backend/src/{Dto/RentalDto/RentalDtos.cs,Services/RentalService.cs,Controllers/RentalsController.cs}`, `app/backend.Tests/Services/RentalServiceTests.cs`, `app/frontend/src/features/pos/rental.{service,hook,type}.ts`, `app/frontend/tests/pos-rental.test.mjs`
- Modify: `app/backend/src/{Models/RentalSlipModel.cs,Models/RentalLineModel.cs,Data/AppDbContext.cs}`, `app/frontend/src/features/pos/components/PosRentalPanel.tsx`

**Interfaces:** Produces eligibility/draft/line/cancel/receipt APIs and frozen pending-deposit source for Task 13.
**Acceptance:** Eligibility reruns under lock; deposit equals actual selling price with no tier discount; rental stays `AWAITING_DEPOSIT`.

**Policy gate:** `BR-RENT-002` remains Proposed; do not enforce a new ID/address threshold until separately accepted.

- [ ] Write failing overdue/flagged/profile/limit/concurrent/channel/deposit tests.
- [ ] Implement server command and reservation lifecycle only for policy accepted in Task 1.
- [ ] Generate contract and replace rental fixture state with query/mutation hooks and inline blockers.
- [ ] Verify focused, integration and full gates.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/backend.IntegrationTests app/frontend/src app/frontend/tests
git commit -m "feat: add rental drafts and deposit eligibility"
```

### Task 7: Immutable rental extensions

**Files:**

- Create: `app/backend/src/Dto/RentalDto/RentalExtensionDtos.cs`, `app/backend.Tests/Services/RentalExtensionServiceTests.cs`, `app/frontend/tests/pos-renewal.test.mjs`
- Modify: `app/backend/src/{Services/RentalService.cs,Controllers/RentalsController.cs,Models/RentalExtensionModel.cs}`, `app/frontend/src/features/pos/{rental.service.ts,rental.hook.ts,rental.type.ts,components/PosRenewalPanel.tsx}`

**Interfaces:** Produces extension quote/commit/history APIs.
**Acceptance:** Active/non-overdue only, at most two × seven days, immutable history; writes neither Payment nor cash ledger.

- [ ] Write failing overdue/third extension/race/history tests.
- [ ] Implement versioned quote/commit using UTC server time and policy snapshot.
- [ ] Generate contract and bind renewal UI, including disabled/error states.
- [ ] Verify focused and full gates.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/frontend/src app/frontend/tests
git commit -m "feat: add POS rental extension workflow"
```

### Task 8: Return intake, assessment and damage approval

**Files:**

- Create: `app/backend/src/{Dto/ReturnDto/ReturnDtos.cs,Services/ReturnService.cs,Controllers/ReturnsController.cs}`, `app/backend.Tests/Services/ReturnServiceTests.cs`, `app/frontend/src/features/pos/return.{service,hook,type}.ts`, `app/frontend/tests/pos-return-assessment.test.mjs`
- Modify: `app/backend/src/{Models/ReturnModel.cs,Models/RentalLineModel.cs,Models/RentalLineImageModel.cs,Data/AppDbContext.cs,Services/ApprovalServices/DamagePenaltyApprovalService.cs,Controllers/DamagePenaltyApprovalsController.cs}`, `app/frontend/src/features/pos/components/{PosReturnPanel,DamageReviewModal}.tsx`

**Interfaces:** Produces return draft, scan/lost, receive and assessment APIs; hands quote source to Task 9.
**Acceptance:** `ReceivedAt` is server-recorded only after every line scanned or declared lost; legacy `ReturnedAt` is preserved; altered assessment invalidates prior quote/approval; no settlement.

- [ ] Write failing wrong-slip/duplicate/lost/incomplete/revision/server-time tests.
- [ ] Implement state machine, upload intent binding, audit and maker-checker repair without breaking existing approval callers.
- [ ] Generate contract and bind panel/modal; remove local approved/settled success paths.
- [ ] Verify focused, approvals regression and full gates.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/frontend/src app/frontend/tests
git commit -m "feat: add return intake and damage assessment workflow"
```

### Task 9: Return quote states, no payment execution

**Files:**

- Create: `app/backend.Tests/Services/ReturnSettlementQuoteTests.cs`, `app/frontend/tests/pos-return-settlement.test.mjs`
- Modify: `app/backend/src/{Services/ReturnService.cs,Dto/ReturnDto/ReturnDtos.cs,Controllers/ReturnsController.cs}`, `app/frontend/src/features/pos/{return.service.ts,return.hook.ts,return.type.ts,components/PosReturnPanel.tsx}`

**Interfaces:** Produces locked quote/revision and `AWAITING_ADDITIONAL_PAYMENT` / `AWAITING_REFUND_CONFIRMATION` for Task 13.
**Acceptance:** Net quote separates deposit/fee/penalty; it writes no payment, cash, copy status or settled return.

- [ ] Write failing zero-net/refund/additional/stale-quote/assessment-change tests.
- [ ] Implement source quote snapshots and guards from Task 1 rules.
- [ ] Bind breakdown and blocked state without fake paid/refunded controls.
- [ ] Verify focused and full gates.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/frontend/src app/frontend/tests
git commit -m "feat: add return settlement quotes awaiting payment"
```

### Task 10: Per-shift attendance read API and role scope

**Files:**

- Create: `app/backend/src/{Dto/HrDto/AttendanceDtos.cs,Services/AttendanceService.cs,Controllers/AttendanceController.cs}`, `app/backend.Tests/Services/AttendanceServiceTests.cs`, `app/frontend/src/features/hr/hr-attendance.{service,hook,type}.ts`, `app/frontend/tests/hr-attendance-api.test.mjs`
- Modify: `app/backend/Program.cs`, `app/frontend/src/features/hr/components/AttendanceTable.tsx`

**Interfaces:** Produces server-filtered read models for `EmployeeWorkRecordModel`, attendance summaries and the existing payroll period. Admin may read authorized store scope; non-Admin is restricted to own rows.
**Acceptance:** Query filters apply before pagination/aggregation/export; weekly roster remains local UI only and no schedule API is introduced.

- [ ] Write failing self/store scope, pagination, summary, export and data-forgery tests.
- [ ] Implement scoped queries using `EmployeeWorkRecordModel`; no roster, slot or assignment mutations.
- [ ] Generate contract and connect only attendance reads; keep weekly roster fixture-only.
- [ ] Verify focused/full gates and Admin/Cashier/Inventory scope checks.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/frontend/src app/frontend/tests
git commit -m "feat: connect scoped per-shift attendance reads"
```

### Task 11: Attendance, self scope and payroll bridge

**Files:**

- Modify: `app/backend/src/{Models/EmployeeWorkRecordModel.cs,Services/AttendanceService.cs,Services/HrRequestService.cs,Services/HrPayrollService.cs,Controllers/AttendanceController.cs,Controllers/HrRequestsController.cs,Controllers/HrPayrollController.cs}`, `app/backend.Tests/Services/AttendanceServiceTests.cs`, `app/frontend/src/features/hr/{hr-attendance.service.ts,hr-attendance.hook.ts,components/IntegratedAttendanceWorkspace.tsx,components/TodayAttendanceCard.tsx}`, `app/frontend/tests/hr-attendance-api.test.mjs`

**Interfaces:** Produces server-clock check-in/out and links current per-shift records to the existing payroll period/source workflow; reuses existing approved adjustment/payroll workflows.
**Acceptance:** Client cannot set time, duplicate punches are idempotent or rejected, missing endpoint is missing attendance, rejected adjustment never changes payroll inputs; no weekly roster or second attendance-period lock lifecycle.

- [ ] Write failing actor-scope forgery/double-punch/order/missing-checkout/approved-adjustment/stale-payroll tests.
- [ ] Implement server timestamps with `TimeProvider`, permissions and audit; preserve denied personal-attendance route. Reuse the existing payroll period lifecycle; do not create a separate attendance-period lock/unlock. Handle only non-overnight/non-OT calculations until `OQ-010` is accepted; never use client time or assume a fixed shift duration.
- [ ] Generate contract and replace fixtures with hooks.
- [ ] Verify attendance/payroll regression, frontend gates and three-role UAT.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/frontend/src app/frontend/tests
git commit -m "feat: connect attendance and payroll source records"
```

### Task 12: Cross-module hardening before payment

**Files:**

- Create: `app/backend.IntegrationTests/PosHrmWorkflowTests.cs`, `app/frontend/tests/pos-hrm-workflow.test.mjs`
- Modify: `app/backend/src/{Services/CustomerBuybackService.cs,Services/HrPayrollService.cs}`, `app/frontend/src/features/pos/{pos.route.ts,pages/PosWorkspacePage.tsx}`, `app/frontend/src/routes/screen-access.policy.ts`, `docs/plans/todo.md`

**Interfaces:** Produces stable source-state/read-model contracts for the payment boundary; `IPaymentSourceFinalizer` itself is introduced and implemented in Task 13; its cash-session core precedes this task.
**Dependency:** Move Task 13 cash-session core (open/close, shared session lock and ledger) before this task; ship the caller guards together with that core. Complete the rest of Task 13 afterwards.
**Acceptance:** Buyback/payroll cannot cash-pay without OPEN session; all POS source states/allowed actions are server-derived; no remaining fixture reports completed transaction.

- [ ] Write failing PIN-bypass/null-session/duplicate-payout/revoked-permission/draft-recovery tests.
- [ ] Normalize source read models and delete only superseded fixture success paths.
- [ ] Verify full PostgreSQL workflow, backend/frontend gates and 390/768/1440 smoke.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/backend.IntegrationTests app/frontend/src app/frontend/tests docs/plans
git commit -m "test: harden POS HRM workflows before payment integration"
```

### Task 13: Cash session and cash settlement (payment begins here)

**Files:**

- Create: `app/backend/src/Dto/PaymentDto/{CashSessionDtos,PaymentDtos}.cs`, `app/backend/src/Services/{CashSessionService,PaymentService}.cs`, `app/backend/src/Controllers/{CashSessionsController,PaymentsController}.cs`, `app/backend.Tests/Services/{CashSessionServiceTests,PaymentServiceTests}.cs`, `app/frontend/src/features/pos/pos-shift.{service,hook}.ts`, `app/frontend/src/features/pos/payment.{service,hook,type}.ts`, `app/frontend/tests/pos-cash-payment.test.mjs`
- Modify: `app/backend/src/{Models/CashSessionModel.cs,Models/PaymentModel.cs,Data/AppDbContext.cs}`, `app/backend/Program.cs`, `app/frontend/src/features/pos/components/{CashCountPanel,CashLedgerTable,CloseShiftDialog,PosPaymentPanel}.tsx`, `app/frontend/src/features/pos/pages/PosShiftPage.tsx`

**Interfaces:** First produces cash-session open/close and shared session lock for Task 12; then produces `IPaymentSourceFinalizer.FinalizeAsync(payment, ct)`, cash payment/current-session/close/ledger APIs.
**Acceptance:** Cash is the only inbound settlement method at this stage; external transfer OUT is recorded with evidence, and net-zero return requires no payment. Cash settlement atomically writes payment/source/inventory/customer, needs one OPEN session, computes change, and blocks post-close cash movement.

- [ ] Write failing open/close race, absent session, insufficient cash, retry, one-payment/source, transfer-not-in-cash, variance tests.
- [ ] Implement transaction, source finalizer and required buyback/payroll caller corrections. Implement return net-zero finalization without a zero-value Payment, and idempotent external-transfer OUT confirmation with reference/evidence and permission; cash refund writes OUT atomically. Test all three paths, stale quote and retry.
- [ ] Generate contract and connect POS-01/cash actions; inbound BANK_TRANSFER says “Đang triển khai PayOS”; external transfer OUT remains available for authorized confirmation.
- [ ] Verify focused/PostgreSQL/frontend/full gates.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/backend.IntegrationTests app/frontend/src app/frontend/tests
git commit -m "feat: add cash sessions and POS payment settlement"
```

### Task 14: PayOS configuration and payment-link adapter

**Files:**

- Create: `app/backend/src/Configurations/PayOsSettings.cs`, `app/backend/src/Infrastructure/{IPaymentGateway,PayOsPaymentGateway}.cs`, `app/backend.Tests/Infrastructure/PayOsPaymentGatewayTests.cs`
- Modify: `app/backend/Program.cs, .gitignore`, `app/backend/src/{Models/PaymentModel.cs,Models/Enums/PaymentMethod.cs,Data/AppDbContext.cs,Services/PaymentService.cs,Dto/PaymentDto/PaymentDtos.cs,Controllers/PaymentsController.cs}`

**Interfaces:** Produces `CreateLinkAsync`, `GetLinkAsync`, `CancelLinkAsync` and `PAYOS_QR` pending request.
**Acceptance:** One signed link per source payment; timeout lookup uses same orderCode; Production fails startup without valid secret/HTTPS configuration.

- [ ] Write fake-`HttpMessageHandler` failing tests for HMAC canonical fields, masking, timeout recovery and 429.
- [ ] Add validated options/typed client, map persistence to the Task 0 schema, and enforce the no-track secret rule.
- [ ] Implement create/get/cancel; return only safe QR/display DTO fields.
- [ ] Verify focused/backend gates using non-secret config only; do not call live PayOS yet.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/backend.IntegrationTests app/backend/Program.cs .gitignore
git commit -m "feat: add PayOS payment-link gateway"
```

### Task 15: PayOS webhook inbox and reconciliation

**Files:**

- Create: `app/backend/src/{Models/PayOsWebhookInboxModel.cs,Dto/PaymentDto/PayOsWebhookDtos.cs,Services/PayOsWebhookProcessor.cs,Controllers/PayOsWebhookController.cs}`, `app/backend.Tests/Services/PayOsWebhookProcessorTests.cs`, `app/backend.IntegrationTests/PayOsWebhookConcurrencyTests.cs`
- Modify: `app/backend/src/{Data/AppDbContext.cs,Services/PaymentService.cs,Controllers/PaymentsController.cs}`, `app/backend/Program.cs`, `docs/guides/payos-local-and-production-runbook.md`

**Interfaces:** Produces AllowAnonymous `POST /api/webhooks/payos`, inbox/reconciliation and `POST /api/payments/{id}/sync`.
**Acceptance:** 2xx only after durable inbox write; only a validated matching webhook or authenticated provider sync calls the same finalizer as cash; duplicate/late/wrong events stay auditable without second settlement.

- [ ] Write failing invalid-signature/probe/duplicate/wrong amount-order-link/expired-source/crash-after-inbox/sync tests.
- [ ] Implement signature validation, unique inbox, transaction processor, source-authorized payment sync and Admin-only reconciliation decisions; webhook bypasses cookie CSRF because it is anonymous.
- [ ] Test that pending PayOS cancellation/expiry cannot release a claim until provider status is confirmed; race late webhook against cancellation and preserve received funds for reconciliation.
- [ ] Confirm registered public webhook via explicit operator runbook, never per browser/request.
- [ ] Verify focused/PostgreSQL plus redacted real low-value PayOS webhook evidence.
- [ ] Commit:

```bash
git add app/backend/src app/backend.Tests app/backend.IntegrationTests docs/guides
git commit -m "feat: finalize POS payments from verified PayOS webhooks"
```

### Task 16: Customer QR display, Return/Cancel routes and UAT

**Files:**

- Create: `app/frontend/src/features/pos/pages/{PaymentReturnPage,PaymentCancelPage}.tsx`, `app/frontend/src/features/pos/components/PayOsQrCode.tsx`, `app/frontend/tests/pos-payos-ui.test.mjs`
- Modify: `app/frontend/{package.json,src/routes/AppRoutes.tsx,src/features/pos/components/PosPaymentPanel.tsx,src/features/pos/components/PosCustomerDisplay.tsx,src/features/pos/pages/PosCustomerDisplayPage.tsx,src/features/pos/payment.service.ts,src/features/pos/payment.hook.ts,src/features/pos/payment.type.ts}`, `docs/plans/todo.md`

**Interfaces:** Consumes Task 14 safe payment DTO and Task 15 terminal/reconciliation state.
**Acceptance:** QR comes from backend payload; authenticated POS/POS-07 polls backend; public Return/Cancel has neutral copy/no sensitive data and cannot settle payment.

- [ ] Write failing UI tests for pending/paid/expired/reconciliation, stale QR, polling cleanup, `status=PAID` query and public routes without session.
- [ ] Add QR library only if no existing dependency can render payload; add Return/Cancel before RequireSession routes.
- [ ] Bind panel/display to API status and delete QR icon/demo BroadcastChannel success behavior.
- [ ] UAT: low-value payment, phone scan, webhook retry, cancel/expiry, source receipt, cash fallback; run all gates and `git diff --check`.
- [ ] Commit:

```bash
git add app/frontend app/backend.Tests docs/guides docs/plans
git commit -m "feat: connect POS QR display to PayOS payment status"
```

### Task 17: SALE-008 reversal after payment/refund

**Files:** Modify sale service/controller, existing disposal-reversal approval service/controller, payment and inventory/customer services and their tests; use the schema from Task 0.
**Dependency:** Tasks 5, 13 and 15; accepted SALE-008 and refund policies.
**Acceptance:** A cashier requests eligible lines within the accepted 24-hour policy; Admin approval executes the reversal once, without rewriting the paid invoice. Refund, sale lines, copy status, eligible spend and membership update consistently; external transfer records its reference rather than triggering a bank payout.

- [ ] Test partial reversal, expired window, duplicate approval/retry, concurrent reversal, unavailable cash and external-transfer reference; verify transaction rollback on failure.
- [ ] Link request, approval and reversal to original sale/lines; enforce maker-checker, source snapshot, permission and idempotency. Update ledger, stock and customer spend atomically with successful execution, or keep a recoverable pending-outgoing state until external payment is confirmed.
- [ ] Generate contract, connect existing approval/sale UI and run sale, approval, membership and PostgreSQL concurrency regressions.

## Completion checklist

- [ ] Confirm the user ran the single SQL script on the target database and record non-sensitive verification evidence; do not run it on the target database as the agent.
- [ ] Update evidence/status for every `POS-HRM-API-*` task in `docs/plans/todo.md`; no DONE without required accepted gate/UAT.
- [ ] Regenerate/review API contract after every backend API batch.
- [ ] Run `dotnet build backend.sln`, `dotnet test backend.sln`, `dotnet test app/backend.IntegrationTests`, `bun run test`, `bun run lint`, `bun run build`, and `git diff --check`.
- [ ] Record baseline failures separately; only call payment complete after real PayOS UAT succeeds.

## Self-review

- **Coverage:** lookup Task 4; sale 5/13/17; rental/extension 6–7/13; return/damage 8–9/13; per-shift attendance read/commands/payroll bridge 10–11; cash/PayOS 13–16; POS-07/Return UI 16. Weekly roster and a separate attendance-period lock are out of scope.
- **Dependency:** Task 3 precedes all copy sources; Task 13 cash-session core precedes Task 12, then Task 13 settlement follows; PayOS follows adapter (14) → webhook (15) → UI/UAT (16).
- **Open-policy:** Task 1 blocks all mutation tasks until Accepted; this prevents P0 policy guesses.
- **Out of scope:** customer portal, automatic PayOS payout, UI redesign, voucher, auto staffing, second provider.
