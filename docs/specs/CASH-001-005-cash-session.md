# Spec: CASH-001–CASH-005 — Ca két tiền mặt

## Status

Accepted

## Objective

Mở, ghi sổ và đóng một ca két có kiểm soát; giữ số dư tiền mặt lý thuyết tách biệt khỏi chuyển khoản và bảo toàn lịch sử sau khi đóng.

## References

- Features: `CASH-001`–`CASH-005`, `PAY-001`.
- Rules: `BR-PAY-001`, `BR-CASH-001`–`BR-CASH-003`.
- Decisions: `PDR-006`, `ADR-007`, `ADR-008`.
- Design: [POS/HRM API integration](../designs/2026-11-30-pos-hrm-api-integration-design.md).

## Actors and Permissions

- Admin and Cashier with the exact cash operation permission may open/read/operate a session.
- Cashier submits a close count and explanation; only Admin may approve a variance or exceptional adjustment.
- Backend derives actor identity from the authenticated session; clients cannot choose the ledger actor.

## Preconditions

- At most one store cash session is open, matching `PDR-006` and the existing unique partial index.
- Opening amount is a non-negative integer VND value. Cash movements require an open session and source document.

## Main Flow

1. Authorized user opens the cash session with the counted opening float; concurrent attempts result in one open session.
2. Each cash receipt or payout is appended with its source, actor, amount, direction, timestamp and idempotency key.
3. The current ledger is derived as opening balance + cash IN − cash OUT ± approved adjustments.
4. User closes the session by submitting counted cash and, if variance exists, a reason.
5. A zero-variance close becomes read-only. A variance waits for Admin review; approval records the resolution and closes the session without rewriting prior ledger entries.

## Alternate and Error Flows

- Transfers do not affect physical cash balance.
- A cash command racing with close is serialized; it either commits before close or is rejected after close.
- Duplicate cash commands return the prior result; same idempotency key with changed amount/source is a conflict.
- A closed session cannot receive new movements or be edited; corrections use an audited adjustment.
- A payout that would make the theoretical balance negative is blocked pending the cash-shortfall policy (`OQ-008`).

## Data and State Changes

- Session states: `OPEN → PENDING_VARIANCE_APPROVAL` when variance exists, or `OPEN → CLOSED` on zero variance/approved closure.
- Movements are append-only and reference exactly one source. Reversal is a new movement.
- Expected balance, counted amount, variance, reason, approval actor and close time are retained.
- Existing cash index/constraint must remain unique; no weaker index or query-time workaround is allowed.

## Acceptance Criteria

1. **Given** no session is open, **when** two users open concurrently, **then** only one request succeeds and no duplicate session exists.
2. **Given** an open session, **when** an eligible cash transaction commits, **then** its source and ledger movement commit atomically and the expected balance changes once.
3. **Given** a transfer payment, **when** it succeeds, **then** the cash expected balance is unchanged.
4. **Given** a session with nonzero variance, **when** it is submitted for close, **then** the reason is required and unapproved variance cannot be silently discarded.
5. **Given** an Admin-approved variance, **when** close completes, **then** prior movements remain unchanged and the closed session is read-only.
6. **Given** a closed session, **when** a new payout targets it, **then** the command is rejected without partial payment or ledger writes.
7. **Given** a payout exceeding the theoretical cash balance, **when** it is attempted, **then** it is blocked until the `OQ-008` policy is accepted.

## Non-functional Requirements

- Serialize session open/close and ledger mutations in PostgreSQL transactions.
- Keep ledger reads indexed by session/time; do not replace existing uniqueness with slower scans.
- Audit exceptional adjustments with actor, reason and before/after values.

## Open Questions

- `OQ-008` remains P1 for cash payout when available balance is insufficient; until then, fail closed.
- The design proposes a shared store session for all authorized cashiers; verify operation-permission scope during implementation without weakening row-level audit.
