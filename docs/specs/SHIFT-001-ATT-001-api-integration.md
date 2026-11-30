# Spec: SHIFT-001 / ATT-001 — API ca làm và chấm công

## Status

Accepted

## Objective

Nối nguồn dữ liệu ca/lần làm hiện có vào API chấm công, giữ nhân viên chỉ đọc/sửa dữ liệu của mình, để Admin quản lý phạm vi cửa hàng và nối tổng hợp công với payroll theo kỳ đã chấp thuận.

## References

- Features: `SHIFT-001`, `ATT-001`, `ATT-002`, `PAYROLL-001`–`PAYROLL-003`, `RBAC-*`, `AUD-001`.
- Rules: `BR-ATT-001`–`BR-ATT-004`, `BR-PAYROLL-002`–`BR-PAYROLL-004`.
- Decisions: `PDR-006`, `PDR-008`, `PDR-009`, `ADR-007`.
- Existing UI spec: [SHIFT/ATT Figma redesign](./SHIFT-001-ATT-001-figma-hrm-redesign.md).
- Design: [POS/HRM API integration](../designs/2026-11-30-pos-hrm-api-integration-design.md).

## Actors and Permissions

- Admin may read store-wide shifts/attendance and approve attendance adjustments.
- Cashier and Inventory Manager may read only their own attendance and submit their own permitted check-in/out or explanation requests.
- Backend derives employee identity from JWT; it ignores client-supplied employee IDs, approvers and ownership claims.
- Only Admin may approve another employee's adjustment; maker-checker prevents self-approval.

## Preconditions

- `EmployeeWorkRecordModel` remains the canonical per-shift attendance source. A person may have multiple shifts per day, uniquely ordered by `shift_no`.
- Work duration is not inferred from a missing check-in or check-out.
- Payroll period and payslip behavior follows PDR-009; this spec does not add a second lock lifecycle for attendance periods.

## Main Flow

1. Employee reads own current/per-period work records through a database-filtered `mine` scope; Admin reads the permitted store scope.
2. Check-in/out commands use server UTC time, authenticated employee identity, idempotency and expected version.
3. A complete shift with both check-in and check-out can be aggregated for payroll; missing either endpoint yields `MISSING_PUNCH` and does not invent hours.
4. Employee submits leave/swap/attendance-explanation request with reason and signed evidence where applicable.
5. Admin approves/rejects with reason and audit. Only an approved attendance explanation changes the source work record, appending prior/new values.
6. Payroll initialization uses the same work-record source and period snapshot. Adjustments after a payroll draft is initialized mark it stale or require the existing payroll adjustment path; paid entries are not silently rewritten.

## Alternate and Error Flows

- Non-Admin attempts to query another employee, store scope, export store data or mutate ownership are denied at the database/API boundary.
- Duplicate check-in/out with the same idempotency key returns the prior result; a second conflicting punch is rejected with current state.
- Check-out before check-in, inactive employee, wrong period or stale version is rejected.
- Approved leave/swap records remain history and do not create a worked attendance record or payroll hours by themselves.
- Overnight shift, permitted punch windows and overtime calculation remain governed by `OQ-010`; no client clock value is trusted.
- A change affecting an initialized payroll draft marks it stale and requires recalculation/review; paid payroll is immutable.

## Data and State Changes

- Work records are the source of truth for per-shift time and payroll inputs.
- Request history is append-only and carries requester, reviewer, decision, reason, evidence, timestamps and target work-record version.
- Approved edits write audit and work-record changes atomically.
- Query scope is applied in SQL before pagination, summary, filters and export.
- Weekly roster publication/assignment is explicitly outside this scope under `PDR-006` and the user's resolved decision in `OQ-015`; a future expansion needs a new PDR/spec.

## Acceptance Criteria

1. **Given** a Cashier requests `scope=store` or another employee ID, **when** the API queries attendance, **then** it denies the request or returns only the caller's own rows; no frontend-only filtering is used.
2. **Given** an employee checks in, **when** the server accepts the command, **then** stored time comes from the server and the actor comes from JWT.
3. **Given** a work record has only one punch, **when** payroll aggregates it, **then** it is marked missing and no worked hours are fabricated.
4. **Given** an employee submits an attendance explanation, **when** the same employee tries to approve it, **then** the API rejects self-approval.
5. **Given** Admin approves a valid adjustment, **when** it commits, **then** prior/new values, reason and approver are audited atomically.
6. **Given** approved leave or shift-swap exists, **when** payroll initializes, **then** the request alone does not create hours or a worked record.
7. **Given** a work record changes after payroll draft initialization, **when** that draft is approved, **then** a stale source is detected and the old values are not silently paid.
8. **Given** weekly roster publication is outside the accepted scope, **when** Task 10 is implemented, **then** no schedule mutation endpoint or roster consumer is added.

## Non-functional Requirements

- Enforce actor scope and permission on every read/write route and export.
- Use server-side pagination and aggregation on authorized rows only.
- Store evidence through existing Cloudinary signed upload intents and append audit in the same transaction where feasible.
- Keep local/demo-only UI status out of persisted API results.

## Open Questions

- `OQ-010` remains P1 for overnight shifts, punch windows and overtime calculations. Basic server-timestamped per-shift records do not accept client-supplied time or assume a fixed shift duration.
- Weekly roster scheduling/publish/assignment is explicitly out of this scope under the user's decision and current `PDR-006`; the existing UI remains fixture-only.
