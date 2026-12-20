# Spec: PAY-001 - PayOS Hosted Checkout and Webhooks

## Status
Accepted.
Supersedes [VietQR and Bank Webhooks](./PAY-001-payments-vietqr-webhooks.md).

## Objective
Cashiers can accept inbound transfers at the physical counter without handling bank details or generating QR codes locally.
Cash remains available when the customer cancels or the gateway is unavailable.

## References
- `PAY-001` through `PAY-007`, `INTEGRATION-001`, `BR-PAY-001` through `BR-PAY-005`, `BR-CASH-002`, `BR-INT-001`, `BR-INT-002`, `OQ-006`, and `OQ-008`.
- [ADR-011](../decisions/ADR-011-payos-payment-gateway-and-hosted-checkout.md), [ADR-012](../decisions/ADR-012-payos-backend-env-configuration.md), and [ADR-006](../decisions/ADR-006-integration-secret-protection.md).

## Actors and Preconditions
- Server configuration (`PayOS__*`) provides PayOS gateway credentials (`ClientId`, `ApiKey`, `ChecksumKey`) and URLs; Admin configures PayOS payment wait timeout (`ExpireMinutes`, `5..60` minutes) in `/settings/integrations` and reviews reconciliation events.
- Admin and Cashier can operate POS payments; Inventory Manager cannot.
- Payment requires an eligible source and a positive amount in whole VND; cash transactions require an open cash session.

## Main Flow
1. POS creates the payment with `POST /api/payments` and an idempotency key.
2. An inbound `BANK_TRANSFER` starts as `PENDING`; `POST /api/payments/{id}/payos-link` creates hosted checkout for the current amount.
3. POS opens `checkoutUrl` in a new tab; the customer display can redirect to it while the checkout is pending, unexpired and still matches the source.
4. On return or cancel, both views poll `GET /api/payments/{id}`; browser query parameters never confirm or cancel the local payment.
5. `POST /api/payment-webhooks/payos` verifies the signature and settles the exact matching payment once.
6. Successful sale settlement atomically records the payment, completes the invoice and updates copy status and eligible customer spending without changing the cash drawer.

## Alternate and Error Flows
- Repeating a matching idempotency key returns the original payment; changing request identity or amount returns `409`.
- Unavailable credentials or gateway errors leave payment retryable and allow cash fallback.
- Active links are reused; expired links can be rotated with best-effort cancellation of the prior link.
- If cancellation succeeds but creating the replacement fails, the retired link is cleared and the expired payment can retry link creation.
- Any draft line, customer, or applied pricing edit cancels pending or expired transfer attempts, even when the total is unchanged.
- A stale checkout is hidden on both POS screens; a late credit to a cancelled attempt requires reconciliation instead of settling the edited sale.
- A missing or invalid signature returns `401`; any unconfigured PayOS credential returns `503` before the webhook is processed.
- The verified PayOS dashboard ping and unsuccessful or non-positive transfers do not settle or enqueue a reconciliation.
- A signed but unmatched, underpaid, overpaid, late, invalid-state or already-settled transfer is stored as a reconciliation; an incorrect link ID is classified as `PAYMENT_LINK_MISMATCH`.
- Admin can list and resolve events at `/api/payments/reconciliations`; resolving or ignoring requires a reason, and approving settlement requires a valid target.
- Completing the sale with cash or cancelling the sale retires applicable PayOS attempts and requests best-effort cancellation after the local transaction commits.

## Data and Acceptance Criteria
- `PayOsOrderCode`, `PayOsPaymentLinkId`, `CheckoutUrl` and `PayOsExpiresAt` identify the active checkout; migrated legacy pending VietQR attempts are expired, not carried into PayOS as actionable links.
- Successful records are immutable; a duplicate provider event never repeats settlement.
- `uq_cash_single_open` and `uq_payment_webhook_provider_event` remain in place.
- PayOS `ClientId`, `ApiKey`, `ChecksumKey`, and redirect/webhook URLs live exclusively in server `PayOS` configuration (`IOptions<PayOsOptions>`), never exposed or writable via `/api/settings/integrations` or stored in `integrations.config_json` / `AuditLogs`.
- `GET /api/settings/integrations` returns `payOs: { expireMinutes, isConfigured, status }` and `PUT /api/settings/integrations` accepts `{ expireMinutes }` (`5..60`) per [ADR-012](../decisions/ADR-012-payos-backend-env-configuration.md).
- Hosted links and return destinations are validated; `PayOS:BaseUrl`, credentials, and callback URLs are server-only.
- The dashboard and revenue reports identify PayOS transfers without counting them as drawer cash.
- Verification uses a local mock gateway and covers checkout, return and cancellation, signed settlement, reconciliation, fallback and responsive layouts.

## Open Questions
None.
