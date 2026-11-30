# Spec: PAY-001–PAY-007 — Thanh toán tại quầy

## Status

Accepted

## Objective

Thu tiền mặt hoặc nhận tiền vào qua PayOS cho một chứng từ POS; chỉ phát hành kết quả nghiệp vụ khi backend có bằng chứng thanh toán hợp lệ.

## References

- Features: `PAY-001`–`PAY-007`, `CASH-001`–`CASH-005`, `SALE-005`, `RENT-004`, `RETURN-004`.
- Rules: `BR-PAY-001`–`BR-PAY-006`, `BR-CASH-*`, `BR-GEN-006`.
- Decision: [ADR-008](../decisions/ADR-008-payos-inbound-payment-link-and-webhook.md).
- Design: [POS/HRM API integration](../designs/2026-11-30-pos-hrm-api-integration-design.md).

## Actors and Permissions

- Cashier with the operation permission may create a payment for an eligible POS source and inspect its status.
- Only the backend service may call PayOS or accept its webhook.
- Admin may reconcile a mismatch with a reason and evidence. Maker-checker rules apply where an approval is required.
- No role may change a browser redirect or client-supplied status into a successful payment.

## Preconditions

- The source document exists, is payable, has a current version and has a server-calculated immutable amount for the payment attempt.
- A cash payment has an open cash session. A PayOS payment has server-side credentials and a configured HTTPS webhook URL.
- Each command includes an idempotency key; the backend derives actor and permissions from the authenticated session.

## Main Flow

1. Backend validates the source, amount, direction and payment method.
2. For cash, backend records received amount/change and atomically writes the payment and source transition with the cash ledger.
3. For PayOS, backend creates a pending payment and a provider order code, calls PayOS, then stores the returned link and expiry. The QR is a projection of this pending payment.
4. PayOS sends a webhook. Backend verifies the signature, durably stores the inbox event, then validates the order, source, VND amount, payment link, reference and provider success code.
5. Backend finalizes payment and source in one transaction. A signed direct provider sync uses the same validation/finalizer.
6. POS customer display reads payment status from the backend. Return/Cancel pages only display neutral status and never finalize.

## Alternate and Error Flows

- Duplicate command or webhook returns the existing result and does not duplicate payment, ledger, inventory or membership effects.
- Reusing an idempotency key with a different payload returns a conflict.
- Invalid signature is rejected and is not treated as payment evidence.
- A valid event with wrong amount, source, account, reference, currency, link or terminal source state is durably moved to reconciliation; it does not finalize the source.
- A temporary PayOS error or rate limit leaves the payment pending for bounded retry/backoff; it does not silently switch methods or create unbounded links.
- Cancel/expiry only releases source reservations after backend confirmation from PayOS. A late success after cancellation is reconciled.
- Reconciliation writes actor, reason, evidence, prior state and resulting state to audit.

## Data and State Changes

- Payment direction is constrained by source: customer charges are IN; refunds and payroll are OUT and remain outside PayOS in this scope.
- A provider inbox record is committed before webhook acknowledgement and is unique by provider event/reference identity.
- Successful payments are immutable; corrections use reversal/adjustment records.
- Cash affects the open cash ledger; PayOS transfers do not change physical cash balance.
- Payment amount/source/version and provider identifiers are server-owned; secrets and signature material never enter frontend contracts or logs.

## Acceptance Criteria

1. **Given** a payable sale and open cash session, **when** the cashier records exact cash received, **then** one payment, one cash-ledger entry and one sale finalization commit atomically.
2. **Given** an eligible source, **when** the backend creates a PayOS link, **then** the source remains pending until a verified webhook or backend provider sync succeeds.
3. **Given** a valid signed webhook, **when** it is delivered more than once, **then** the inbox, payment and source transition are each applied at most once.
4. **Given** an invalid signature or a valid callback with mismatched amount/source/reference, **when** it arrives, **then** no POS source is marked paid and the event is rejected or reconciled with an audit record.
5. **Given** a PayOS Return/Cancel URL containing `status=PAID`, **when** the browser opens it, **then** no server payment state changes.
6. **Given** a pending link, **when** a cashier requests cancel, **then** the reservation remains until the backend confirms provider cancellation/expiry.
7. **Given** an outgoing refund or payroll transfer, **when** staff records it, **then** no PayOS payout call or inbound webhook is used.
8. **Given** a reconciliation request, **when** a non-Admin submits it, **then** the backend denies it; an authorized Admin action requires reason/evidence and is audited.

## Non-functional Requirements

- Use fixed-time signature comparison, bounded retries and database uniqueness for idempotency.
- Store only redacted provider payload or a protected payload hash where raw retention is unnecessary; never log credentials.
- A webhook acknowledgement means the event is durably stored, not that its source was necessarily finalized.
- Current upstream PayOS fields/signature rules must be verified against official docs before release.

## Open Questions

- No P0 remains. Refund method, cash shortfall handling and reimbursement accounting remain separate P1/P2 policy gates for the affected flows.
