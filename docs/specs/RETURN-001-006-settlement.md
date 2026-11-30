# Spec: RETURN-001–RETURN-006 — Nhận trả và quyết toán

## Status

Accepted

## Objective

Nhận đủ sách của một phiếu thuê, ghi nhận tình trạng từng bản, tính nghĩa vụ theo snapshot và chỉ đổi trạng thái kho sau khi khoản thu/hoàn và phê duyệt bắt buộc hoàn tất.

## References

- Features: `RETURN-001`–`RETURN-006`, `RENT-*`, `PAY-*`, `BOOK-003`, `RBAC-003`, `AUD-001`.
- Rules: `BR-RETURN-*`, `BR-LATE-*`, `BR-DAMAGE-*`, `BR-LOST-001`, `BR-GEN-006`, `BR-GEN-009`–`BR-GEN-010`.
- Decisions: `PDR-003`, `PDR-005`, `ADR-008`.
- Design: [POS/HRM API integration](../designs/2026-11-30-pos-hrm-api-integration-design.md).

## Actors and Permissions

- Admin or Cashier with return-intake permission identifies the source rental and receives all physical copies.
- Authorized staff records condition and evidence. Admin alone approves damage compensation or sensitive exceptions.
- Backend owns return timestamp, configured damage policy lookup, amount calculation and resulting copy state.

## Preconditions

- Rental is active and belongs to the selected customer. Every line receives a disposition: physical copy scanned by `CopyBarcode`, or explicitly declared lost with required reason/permission.
- `BR-DAMAGE-001` configuration exists in the database for every applicable damage level. No seeded/default/hardcoded rate or copy status may substitute for a missing configuration row.
- The active return revision has no payment or quote tied to a prior assessment revision.

## Main Flow

1. Backend creates a return draft without finalizing the returned timestamp.
2. Staff scans each physical copy or marks the line lost. For received copies, staff records condition and can attach evidence through a signed upload intent.
3. Once all lines have a disposition and staff confirms receipt, backend records immutable server `ReceivedAt`; do not overwrite the legacy `ReturnedAt` value set when the draft was created. Time spent waiting for internal approval is not added to the rental duration.
4. Backend calculates rental/late amounts using rental snapshots and queries each applicable damage row from the live database. It calculates damage compensation as actual selling price × configured `PenaltyPct`, rounded up to integer VND, and reads the result status from that row's `CopyStatusAfter`.
5. Backend snapshots the database policy values and assessment revision into the quote. Admin approval binds to that exact return, line, amount and revision.
6. Settlement offsets obligations against deposit. If additional payment is due, the return remains pending until a verified IN payment; if refund is due, staff records the external OUT payment or permitted cash refund; zero-net settlement creates no zero-value payment.
7. Backend atomically finalizes return, rental, copy states, eligible spend, ledger/payment references and audit.

## Alternate and Error Flows

- No return can settle while a line lacks disposition, required damage approval, final quote version or a matching payment/refund.
- Missing/invalid damage configuration blocks quoting with an actionable configuration error; there is no hardcoded fallback.
- A database configuration change affects newly generated quote revisions. An already issued quote retains its recorded values; re-quote creates a new revision and invalidates prior approval/payment.
- Editing an assessment invalidates the quote and approval for that revision.
- Late or duplicate payment for an old quote goes to reconciliation and cannot settle the current return.
- A lost copy is a completed disposition without a physical scan; its amount/status follow the accepted lost-book policy, without charging the copy's selling price twice.
- Cash refund that exceeds available session balance is gated by `OQ-008`; transfer refund method/evidence is gated by `OQ-005`.

## Data and State Changes

- `Return.Status`: `DRAFT → READY → SETTLED`; `return_settlements.Status` separately tracks `AWAITING_PAYMENT`, `AWAITING_EXTERNAL_REFUND`, or `SETTLED`.
- Persist `ReceivedAt`, line disposition, condition, evidence intent/result, assessment revision, quote breakdown, configured `PenaltyPct`, `CopyStatusAfter`, approver and settlement references.
- Damage configuration is queried from PostgreSQL at quote time, never hardcoded in backend/frontend/SQL seed as the business source.
- Approval and quote are immutable snapshots. Changes create a new revision; no completed financial record is overwritten.
- Copy status after damage settlement comes from the stored configuration. Existing database uniqueness/locks continue to protect active copy ownership.

## Acceptance Criteria

1. **Given** one line remains without scan/lost disposition, **when** return settlement is requested, **then** it is rejected without changing rental, copy or payment state.
2. **Given** all lines have disposition, **when** staff confirms receipt, **then** server time is stored once and remains unchanged by later approval delay.
3. **Given** a damage-level configuration row has `PenaltyPct=20` and `CopyStatusAfter=DAMAGED`, **when** the copy's stored actual selling price is 200,000 VND, **then** the quote uses 40,000 VND and proposes `DAMAGED`.
4. **Given** an applicable damage configuration is absent, **when** a quote is requested, **then** the system blocks quote generation rather than using seed or hardcoded values.
5. **Given** damage configuration changes, **when** a new quote revision is requested, **then** it reads the new database values; the old immutable settlement snapshot is unchanged.
6. **Given** an Admin approved an assessment, **when** the assessment changes, **then** the old approval and quote cannot be reused.
7. **Given** a return has a verified additional charge, **when** settlement commits, **then** payment, rental, copy states and eligible spend change exactly once.
8. **Given** a lost line, **when** disposition is recorded, **then** no physical barcode scan is required and the line cannot be charged twice for the copy value.

## Non-functional Requirements

- Read damage configuration, lock the quote revision and commit settlement with transaction/version checks.
- Use `long` integer VND and `decimal` only for configured percentages; round each positive fractional charge up to the next VND.
- Audit assessment, approval, snapshot values, incoming/outgoing payment reference and status changes.
- Proof uploads use existing signed upload intent flow; do not accept arbitrary URLs.

## Open Questions

- `BR-LATE-001`–`BR-LATE-003` and `BR-LOST-001` remain Proposed; do not calculate those unresolved components until their rules are accepted.
- `OQ-005` remains P1 for transfer refund method/evidence; `OQ-008` remains P1 for cash shortage. Those settlement branches stay blocked until their respective policies are accepted.
