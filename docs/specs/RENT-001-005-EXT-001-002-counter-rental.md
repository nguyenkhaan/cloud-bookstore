# Spec: RENT-001–RENT-005 / EXT-001–EXT-002 — Thuê và gia hạn tại quầy

## Status

Accepted

## Objective

Lập phiếu thuê cho khách đủ điều kiện, thu cọc đúng giá trị từng bản, ghi nhận gia hạn không thu tại thời điểm gia hạn và giữ snapshot giá để quyết toán khi trả.

## References

- Features: `RENT-001`–`RENT-005`, `EXT-001`–`EXT-002`, `BOOK-001`–`BOOK-007`, `MEMBER-*`, `PAY-*`.
- Rules: `BR-RENT-*`, `BR-MEMBER-*`, `BR-GEN-009`–`BR-GEN-010`.
- Decisions: `PDR-003`, `PDR-005`, `PDR-007`, `ADR-008`.
- Design: [POS/HRM API integration](../designs/2026-11-30-pos-hrm-api-integration-design.md).

## Actors and Permissions

- Admin or Cashier with POS rental permission creates, reads and updates an eligible draft.
- Backend derives actor, customer tier/limits, copy availability and all prices from current server data.
- No client-supplied deposit, rental rate, fee or due date is authoritative.

## Preconditions

- Customer has required profile fields and has no overdue/unsettled obligation that blocks a new rental.
- Each line uses `CopyBarcode` for a physical copy that is available, enabled for rental and unclaimed.
- Each copy has a database `SellingPrice` and `RentalRate`; if either is missing for the requested operation, block it instead of using a seed/default value.
- Current membership tier's copy and duration limits are checked again under transaction at commit.

## Main Flow

1. Backend creates a rental draft and atomically claims selected copies.
2. For each copy, deposit is 100% of its actual selling price. Member discount does not apply to deposit.
3. The backend snapshots each copy's configured `RentalRate` and current accepted rental policy. The rental fee is calculated per elapsed 24-hour period; any partial period is rounded up to a full period.
4. Backend calculates monetary values in integer VND; any fractional VND result is rounded up to the next whole VND.
5. Rental becomes active only after the full deposit is verified through cash or a confirmed PayOS payment.
6. An active, non-overdue rental may be extended at most twice, by at most seven days per extension. Extension is append-only and creates no payment or cash ledger entry.

## Alternate and Error Flows

- Missing profile, overdue rental, unpaid balance, blocked customer, ineligible channel, unpriced copy or exceeded tier limit rejects the draft with a field-specific reason.
- Concurrent drafts recheck customer limits and copy claims under database locks.
- If customer, due date or line changes, the server increments the version, recalculates deposit and invalidates any previous pending payment.
- A late payment for a canceled or changed draft is reconciled and does not activate the new draft.
- An overdue rental cannot be extended. A third extension or extension over seven days is rejected.

## Data and State Changes

- Rental: `DRAFT → AWAITING_DEPOSIT → ACTIVE → RETURNED`; cancellation releases claims only after payment link is confirmed canceled/expired.
- Snapshot actual selling price, configured per-copy rental rate, tier, limit, deposit and due-time policy on the rental lines.
- A rental line's deposit is not eligible member spend. Rental fees paid at return are eligible spend under membership rules.
- Extension history stores prior/new due date, actor, reason and version; existing extension records are not overwritten.
- Existing accepted policy gives each member tier's maximum copy count and rental duration; Figma values do not override it.

## Acceptance Criteria

1. **Given** an eligible copy with actual selling price 100,000 VND, **when** a rental draft is created, **then** its deposit is 100,000 VND regardless of membership discount.
2. **Given** a copy with RentalRate 5,000 VND and a 25-hour elapsed rental, **when** the fee is quoted, **then** two 24-hour periods are billable before other accepted adjustments.
3. **Given** a monetary formula produces 95.95 VND, **when** the amount is persisted, **then** it becomes 96 VND.
4. **Given** a rental beyond the customer's tier limit, **when** another draft is committed concurrently, **then** the backend admits no more copies than the limit.
5. **Given** a rental that is overdue, **when** extension is requested, **then** the command is rejected and no payment/ledger entry is created.
6. **Given** two prior valid extensions, **when** a third is requested, **then** the request is rejected without changing the due date.
7. **Given** an extension succeeds, **when** payment and ledger records are inspected, **then** none was added by the extension.

## Non-functional Requirements

- Query customer obligations and tier rules with server-side scoping; do not load another customer's data into frontend for filtering.
- Use transaction and version checks for copy claims, eligibility and extension history.
- Keep price, membership and payment details out of unprivileged projections.

## Open Questions

- `BR-DAMAGE-001` controls database-configured damage compensation at return; it does not change deposit or rental-rate/day calculation in this spec.
- `BR-RENT-002` remains Proposed for the profile-document threshold; do not add a new threshold check until that rule is accepted.
