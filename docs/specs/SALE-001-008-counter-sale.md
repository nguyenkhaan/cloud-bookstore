# Spec: SALE-001–SALE-008 — Bán sách tại quầy

## Status

Accepted

## Objective

Tạo hóa đơn quầy bằng các bản sách vật lý, báo giá nhất quán từ backend, nhận đủ tiền trước khi phát hành hóa đơn và hỗ trợ đảo có kiểm soát khi quét nhầm.

## References

- Features: `SALE-001`–`SALE-008`, `BOOK-001`–`BOOK-007`, `MEMBER-001`–`MEMBER-008`, `PAY-*`, `CASH-*`.
- Rules: `BR-SALE-*`, `BR-GEN-003`–`BR-GEN-010`, `BR-COPY-*`, `BR-MEMBER-*`.
- Decisions: `PDR-005`, `PDR-007`, `ADR-007`, `ADR-008`.
- Design: [POS/HRM API integration](../designs/2026-11-30-pos-hrm-api-integration-design.md).

## Actors and Permissions

- Admin or Cashier with POS operation permission creates and updates own/scope-authorized drafts.
- Admin alone approves and executes an eligible reversal.
- Backend derives actor, customer tier, actual selling price, discount and permissions; it ignores client totals and actor IDs.

## Preconditions

- A new line identifies one physical copy by `CopyBarcode`; ISBN/EAN identifies an edition only.
- The copy is available, priced, permitted for sale and not held by an active inventory lock or another sale/rental claim.
- Customer is optional. If selected, membership is read from current eligible spend and its applicable tier.

## Main Flow

1. Backend creates an idempotent draft and claims requested copies under transaction/locking.
2. Backend calculates line price from each copy's actual selling price and applies the accepted member discount; the final VND amount uses the accepted round-up rule.
3. Changing customer or lines increments the draft version and invalidates the prior quote/payment attempt.
4. Cash payment atomically writes the payment, cash ledger, sale state, copy status and eligible spend. PayOS leaves the source pending until provider confirmation.
5. Receipt reads the immutable paid snapshot; reprinting has no financial side effect.
6. For an eligible mistaken scan within 24 hours, Cashier requests a reversal. Admin approval is followed by a single audited reversal transaction and the configured refund/outgoing record.

## Alternate and Error Flows

- Scanning a duplicate/unavailable/wrong-channel copy rejects the affected command atomically; no partial claim is retained.
- A stale version returns a conflict and current server state.
- Canceling a draft releases its claim only when no active payment link can still settle it.
- Payment timeout does not mark sale paid; verified late money goes through reconciliation.
- Reversal outside the 24-hour limit or without Admin approval is rejected.
- Refund method and external payment evidence remain subject to `OQ-005`; sale reversal must not claim refund completion before the corresponding outgoing payment is recorded.

## Data and State Changes

- `SaleInvoice.Status` remains `DRAFT` while its payment is `PENDING`; `PAID` follows verified payment. `CANCELLED` is allowed only after no pending provider link can settle. The UI may project “awaiting payment” from the pending payment; do not add an unsupported invoice status.
- Each line snapshots selling price, member tier/discount, calculated amount and source copy identity.
- Successful sale changes the copy to `SOLD` and updates eligible spend once in the same transaction.
- Paid invoice and payment are immutable; reversal links to the original and appends compensating entries.
- Idempotency key plus payload hash prevents duplicate invoices, payment and reversal execution.

## Acceptance Criteria

1. **Given** a valid available `CopyBarcode`, **when** it is added, **then** the server creates one claim and computes price from that copy's stored selling price.
2. **Given** an ISBN shared by multiple editions, **when** a cashier scans it, **then** it cannot be treated as the physical copy key for a sale line.
3. **Given** a member at each tier, **when** a quote is created, **then** backend tier/discount and round-up calculation match current accepted rules; client-supplied totals are ignored.
4. **Given** two users attempt to sell or rent the same copy concurrently, **when** both commands commit, **then** only one active claim succeeds.
5. **Given** a draft is changed after quote/payment creation, **when** the old payment later succeeds, **then** it cannot finalize the changed source and enters reconciliation if money was received.
6. **Given** exact cash is accepted in an open session, **when** payment commits, **then** sale, copy, eligible spend and ledger update exactly once.
7. **Given** a paid invoice, **when** a receipt is reprinted, **then** the invoice and eligible spend remain unchanged.
8. **Given** an eligible reversal, **when** Admin approves it, **then** exactly one reversal is recorded; a retry cannot reverse twice.

## Non-functional Requirements

- Lock/claim physical copies in a deterministic order and rely on PostgreSQL constraints for cross-channel exclusivity.
- Never expose cost price or provider secrets in sale responses.
- Preserve audit trail for price snapshot, payment, approval and reversal.

## Open Questions

- `OQ-005` remains P1: refund method and evidence requirements. Reversal financial completion remains gated by it.
