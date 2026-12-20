# Specification: Payments, VietQR & Bank Webhooks (Full-Stack Vertical Slice)

- **Status:** Superseded by [PAY-001 PayOS Hosted Checkout](./PAY-001-payments-payos-webhooks.md)
- **FEATURE_SLUG:** `payments-vietqr`
- **SHARED_PIPELINE_PATH:** `/home/phamhoangthai/Documents/project/cloud-bookstore/.pipeline/payments-vietqr`
- **PIPELINE_MODE:** `FAST_DELIVERY`
- **TDD_RED_PHASE:** `skip`
- **GATE_1_MODE:** `auto_if_no_open_questions`
- **UI_IMPACT:** `true`
- **SCREENSHOTS_REQUIRED:** `true`
- **PROJECT_RULES:** `AGENTS.md, app/frontend/AGENTS.md`
- **REQUIRED_SKILLS:** `/home/phamhoangthai/Documents/project/cloud-bookstore/.agents/skills/verify-cloudbook/SKILL.md, /home/phamhoangthai/.gemini/config/skills/ui-verify/SKILL.md, /home/phamhoangthai/.gemini/config/skills/adr/SKILL.md, /home/phamhoangthai/.gemini/config/skills/pr-review/SKILL.md`
- **ADR_REQUIRED:** `true`
- **ADR_TARGET_PATH:** `docs/decisions/ADR-010-vietqr-and-bank-webhook-integration.md`
- **RELEVANT_ADRS:** `docs/decisions/ADR-005-stable-session-csrf-token-and-csrf-scope.md, docs/decisions/ADR-006-integration-secret-protection.md, docs/decisions/ADR-007-dynamic-role-permissions-and-immediate-config.md, docs/decisions/ADR-009-remove-bearer-fallback.md`
- **BASE_BRANCH:** `feat/cash-sessions-and-payments`
- **TARGET_BRANCH:** `feat/payments-vietqr`
- **VERIFICATION_COMMANDS:** `dotnet build backend.sln --no-restore && dotnet test backend.sln --no-restore --verbosity minimal && (cd app/frontend && bun run test && bun run lint && bun run build)`

---

## 1. OPEN QUESTIONS & BLOCKING GATES (Gate 1 Prerequisite)
NONE - Ready for Gate 1 Approval (Autonomous Execution authorized for `OQ-006` via `ADR-010` and `OQ-008` cash-drawer balance policy).

---

## 2. Overview & User Stories
- **Context & Objectives:** Deliver the full-stack vertical slice for **Payments, VietQR & Bank Webhooks** (`PAY-001`..`PAY-007`, `INTEGRATION-001`), formalizing `ADR-010` to unblock `OQ-006` (P0) and enforcing `OQ-008` (P1) for cash payouts.
  Provide atomic payment-to-source coordination without client self-confirmation, authoritative backend status polling across `/pos` and `/pos/customer-display`, VietQR EMVCo + QuickLink generation, authenticated idempotent bank webhook processing, and an Admin-only reconciliation queue.
- **User Stories:**
  - As a `CASHIER` or `ADMIN`, I want to initiate cash or VietQR payments linked to a source document (such as a `DRAFT` sale invoice) and display an authoritative VietQR code on `/pos` and `/pos/customer-display`, so that customers can pay reliably and invoices complete automatically only upon backend-verified payment.
  - As a bank webhook provider (`sepay`, `casso`, or `generic`), I want to deliver signed/API-key authenticated credit notifications to `POST /api/payment-webhooks/{provider}` with idempotent handling, so that valid payments settle atomically and discrepancies are safely queued without data loss.
  - As an `ADMIN`, I want to inspect and manually resolve webhook discrepancies (`UNDERPAID`, `OVERPAID`, `REFERENCE_NOT_FOUND`, `ACCOUNT_MISMATCH`, `EXPIRED_LATE`, `INVALID_PAYMENT_STATE`, `ALREADY_SETTLED`) with mandatory audit reasons, while non-Admin staff are blocked from manual reconciliation.

---

## 3. Testable Acceptance Criteria / Behavioral Invariants (Given/When/Then)

- **AC 1 (SSOT ADR, Spec & Open Questions):**
  Given `OQ-006` is P0 blocking Payments/VietQR, When implementation completes, Then `docs/decisions/ADR-010-vietqr-and-bank-webhook-integration.md` exists with `Status: Accepted`, `docs/decisions/README.md` indexes `ADR-010`, `docs/OPEN_QUESTIONS.md` marks `OQ-006` as `Resolved` (citing `ADR-010`) and `OQ-008` as `Resolved` (or aligned with `409 Conflict`), `docs/specs/PAY-001-payments-vietqr-webhooks.md` is authored and `Accepted`, and `docs/plans/todo.md` (`P06-S02`, `P06-S03`) is updated with verification evidence.

- **AC 2 (`POST /api/payments` - Source Linkage, Idempotency & No Client Self-Confirmation):**
  Given an authenticated `ADMIN` or `CASHIER` with a valid `DRAFT` `SaleInvoice` (with >=1 active line), When calling `POST /api/payments` with `Method = BANK_TRANSFER, Direction = IN, PaymentType = SALE, SaleInvoiceId`, Then the backend creates a `PaymentModel` strictly in `Status = PENDING` (`PaidAt = null`, `BankReference = null`), returns `201 Created`, and ignores/forbids any client attempt to self-confirm as `SUCCEEDED`.
  Given the same `IdempotencyKey` and identical source/method/direction/amount, When retrying `POST /api/payments`, Then the backend returns the existing payment idempotently (`200 OK`) without creating a duplicate row; if the same `IdempotencyKey` is reused for a different source/method/amount, it returns `409 Conflict`.
  Given `0` or `>1` source FK IDs, or a source FK mismatched with `PaymentType`, When calling `POST /api/payments`, Then the backend returns `400 Bad Request`.

- **AC 3 (`POST /api/payments` - Atomic Cash Sale Completion & `OQ-008` Cash Payout Limit):**
  Given an open `CashSession` and a `DRAFT` `SaleInvoice` with active lines, When calling `POST /api/payments` with `Method = CASH, Direction = IN, PaymentType = SALE, SaleInvoiceId, CashReceived >= TotalPayable`, Then inside one atomic transaction the backend creates the `SUCCEEDED` cash payment linked to the open `CashSession`, transitions `SaleInvoice` to `PAID` with `InvoiceNo`, transitions all line `BookCopy` items to `SOLD`, updates customer `EligibleSpend` and membership tier, and writes `AuditLogs`.
  If no `CashSession` is `OPEN` -> `409 Conflict`; if `CashReceived < Amount` -> `400 Bad Request`.
  Given an open `CashSession` with theoretical balance `B` (`OpeningBalance + SUM(CASH IN SUCCEEDED) - SUM(CASH OUT SUCCEEDED)`), When calling `POST /api/payments` with `Direction = OUT, Method = CASH` and `Amount > B`, Then the backend rejects with `409 Conflict` (`OQ-008`).
  When `Direction = OUT, Method = CASH` and `Amount <= B` with a valid source document, Then it succeeds and reduces theoretical cash balance by `Amount`.

- **AC 4 (`GET /api/payments/{id}` - Authoritative Status, Lazy Expiry & Authorized Cross-Screen Access):**
  Given an existing payment `id`, When an authenticated `ADMIN` or `CASHIER` calls `GET /api/payments/{id}`, Then the backend returns authoritative payment state (`id`, `paymentNo`, `status`, `method`, `direction`, `paymentType`, `amount`, `cashReceived`, `changeAmount`, `qrReference`, `qrPayload`, `qrImageUrl`, `qrExpiresAt`, `bankName`, `bankBin`, `accountNo`, `accountHolder`, `bankReference`, `createdAt`, `paidAt`, `isExpired`, `hasReconciliationIssue`, `reconciliationReason`, and `sourceSummary` including `sourceType`, `sourceId`, `sourceCode`, `sourceStatus`, `customerName`, `customerTier`, `subtotal`, `discountTotal`, `totalPayable`, `lines`).
  If `Status == PENDING` and `QrExpiresAt <= now`, `GET /api/payments/{id}` transitions `Status` to `EXPIRED` and reports `status = EXPIRED, isExpired = true`.
  Given an unauthenticated request -> `401 Unauthorized`; given `INVENTORY_MANAGER` -> `403 Forbidden`; given non-existent ID -> `404 Not Found`.

- **AC 5 (`POST /api/payments/{id}/vietqr` - EMVCo + QuickLink Generation & Reuse/Regenerate):**
  Given a `PENDING` `BANK_TRANSFER` `IN` payment and valid `VietQrIntegrationDto` configured in `SystemSettings` (real bank name/BIN and numeric `AccountNo`, non-demo), When calling `POST /api/payments/{id}/vietqr`, Then the backend generates a unique uppercase alphanumeric `QrReference` (`CB{yyMMdd}{8chars}`), sets `QrExpiresAt = now + expireMinutes` (default 15, clamped 5..60), computes a valid EMVCo VietQR `qrPayload` (NAPAS 247 IBFT `A000000727` + CRC16-CCITT) and QuickLink `qrImageUrl`, writes an audit log (`PAYMENT_VIETQR_GENERATED`), and returns `200 OK`.
  Calling again while unexpired (with `forceRegenerate != true`) returns the exact same `QrReference` and `QrExpiresAt` idempotently.
  Each issued reference snapshots its non-secret beneficiary, which GET, QR reuse, and webhook matching use even after a settings change.
  A pre-migration reference without a beneficiary snapshot is not shown or automatically settled; the cashier can regenerate it and any incoming credit to the old reference enters reconciliation.
  Calling after expiry (or with `Status == EXPIRED` while source `SaleInvoice` is still `DRAFT`) generates a new unique `QrReference`, resets `Status = PENDING`, and extends `QrExpiresAt`.
  Calling on a `SUCCEEDED` or `CANCELLED` payment -> `409 Conflict`; calling on a `CASH` or `OUT` payment -> `400 Bad Request`; calling when VietQR bank settings are unconfigured/demo -> `503 Service Unavailable`.

- **AC 6 (`POST /api/payment-webhooks/{provider}` - Auth, CSRF Bypass, Idempotency & Atomic Settlement):**
  Given `POST /api/payment-webhooks/{provider}` with `[AllowAnonymous]`, When a provider (`sepay`, `casso`, or `generic`) sends a POST request without cookies or CSRF token:
  - Missing or invalid HMAC-SHA256 signature (`X-Webhook-Signature` / `X-Casso-Signature`) or API key (`Authorization: Apikey ...` / `secure-token`) -> `401 Unauthorized` (verified with constant-time comparison).
  - Unconfigured webhook secrets in `VietQrIntegrationDto` -> `503 Service Unavailable`.
  - Unsupported provider -> `400 Bad Request`.
  - HMAC covers the exact bounded request bytes, and each provider accepts only the credential headers defined by ADR-010.
  - SePay uses `transferType`, generic uses `direction`, and Casso derives credit from a positive amount; invalid JSON, missing required direction, and malformed amounts return `400 Bad Request`.
  - A valid authenticated outbound or nonpositive transfer returns `200 OK` with `outcome = IGNORED_OUTBOUND` (`PAY-006`), never modifying any payment.
  - Valid authenticated inbound credit matching `QrReference`, the snapshotted receiving `AccountNo`, `Status == PENDING`, `now < QrExpiresAt`, and exact `Amount`: atomically marks `Payment.Status = SUCCEEDED`, sets `BankReference` and `PaidAt`, completes the linked, settleable `DRAFT` `SaleInvoice` (`PAID`, `InvoiceNo`, copies `SOLD`, `EligibleSpend` + tier recalculation), inserts `payment_webhook_events` (`MATCHED`), writes `AuditLogs`, and returns `200 OK`.
  - Replaying the exact same `(Provider, ExternalEventId)` returns `200 OK` with `duplicate = true`, `outcome = DUPLICATE`, without mutating payment or invoice (`PAY-004`).

- **AC 7 (Discrepancy Queue & Admin-Only Manual Reconciliation - `PAY-005`):**
  Given a valid authenticated inbound webhook with any mismatch (`REFERENCE_NOT_FOUND`, `ACCOUNT_MISMATCH`, `UNDERPAID`, `OVERPAID`, `EXPIRED_LATE`, `INVALID_PAYMENT_STATE`, or `ALREADY_SETTLED` with different `ExternalEventId`), When received by `POST /api/payment-webhooks/{provider}`, Then the payment is NOT marked `SUCCEEDED`, the source invoice is NOT completed, and a `payment_webhook_events` row is persisted with `ProcessingOutcome = RECONCILIATION_REQUIRED`, `ReconciliationStatus = PENDING`, and the exact `MismatchReason`, plus an `AuditLogs` entry (`ActorId = null`).
  An edited total, missing active lines, or unavailable or rental-only copy is classified against locked source state before success is staged.
  Given `GET /api/payments/reconciliations` and `POST /api/payments/reconciliations/{eventId}/resolve`:
  - The list accepts one-based `page`, `pageSize` (1 to 200), and `status` (`PENDING` by default, `RESOLVED`, `IGNORED`, or `ALL`), and returns `items`, `page`, `pageSize`, `totalCount`, and `pendingCount`.
  - Queue records retain the normalized transfer memo and extracted VietQR reference separately from the bank transaction reference.
  - `ADMIN` can list pending/resolved events and resolve a `PENDING` event with mandatory `Reason` via `APPROVE_AND_SETTLE` (atomically marks target `PENDING`/`EXPIRED` payment `SUCCEEDED` and completes linked `DRAFT` `SaleInvoice`), `MARK_RESOLVED`, or `IGNORE`, recording `ResolvedBy`, `ResolvedAt`, `ResolutionNote`, and `AuditLogs`.
  - `CASHIER` and `INVENTORY_MANAGER` receive `403 Forbidden`.

- **AC 8 (Immutability, RBAC Matrix & Secret Protection):**
  Given `PaymentsController` actions (`CreatePayment`, `GetPayment`, `GenerateVietQr`, `GetReconciliations`, `ResolveReconciliation`), When inspecting `RolePermissionService.Defaults`, Then module `Payments` ("Thanh toán & VietQR") is registered with `ADMIN`+`CASHIER` allowed for the 3 POS endpoints and `AdminOnly = true` locked for the 2 reconciliation endpoints.
  There are NO `PUT`/`PATCH`/`DELETE` endpoints on `/api/payments/{id}` (`PAY-007`).
  `GET /api/settings/integrations` continues to mask `ApiKey` and `ChecksumSecret` (`ADR-006`); no payment or webhook response ever leaks secret values.

- **AC 9 (Frontend `/pos`, `/pos/customer-display` & Admin Reconciliation UI + Contract Regeneration):**
  Given regenerated `app/frontend/src/contract/api-contract.ts` (via `bun run generate:api`, never hand-edited):
  - On `/pos` (`PosSalePanel` + `PosPaymentPanel`): selecting `VietQR` enables creating a `BANK_TRANSFER` payment (`POST /api/payments`) and generating VietQR (`POST /api/payments/{id}/vietqr`), rendering a crisp inline SVG QR code (from `qrPayload`, zero external image dependency), countdown timer to `qrExpiresAt`, bank/account/amount/transfer reference details, polling `GET /api/payments/{id}` until settled/expired/reconciliation, handling regenerate-on-expiry, switching back to cash fallback (`BR-INT-002`), and automatically refreshing the completed `SaleInvoice` receipt when backend confirms `SUCCEEDED` (with zero client-side "confirm paid" button!).
  - On `/pos`: clicking "Màn hình khách hàng" passes the active `paymentId` via `/pos/customer-display?paymentId={id}` and `BroadcastChannel('cloud-bookstore-pos-display')` (`{ type: 'POS_PAYMENT_SELECTED', paymentId }`); `/pos/customer-display` fetches authoritative status exclusively via `GET /api/payments/{id}` (never trusting status from BroadcastChannel), rendering live line items, VietQR SVG, countdown, paid confirmation, expired/reconciliation warning, or clean standby/error states.
  - On `/pos`: `ADMIN` users (with `Payments.GetReconciliations`) see a "Đối soát VietQR" button + drawer listing pending/resolved webhook discrepancies and allowing Admin resolution with mandatory reason; `CASHIER` and `INVENTORY_MANAGER` do not see it.
  - Cash and VietQR use separate idempotency keys, and completing the same sale in cash retires its pending or expired bank attempts atomically.
  - Either screen shows a scannable code only for a pending, unexpired payment with a QR payload; the cashier can retry failed QR generation against the same pending payment.
  - All UI flows pass mobile (`390px`), tablet (`768px`), and desktop (`1440px`) responsive, accessibility, keyboard, and full-stack isolated Playwright E2E checks (`verify-cloudbook`).

---

## 4. Reuse Inventory & Target File Map

### 4.1 Existing Assets to Reuse (`MUST Reuse - DO NOT Recreate`)
- `app/backend/src/Models/PaymentModel.cs:L4-L27`: Existing payment entity (`PaymentNo`, `IdempotencyKey`, `Direction`, `PaymentType`, `Method`, `Amount`, `Status`, nullable source FKs, `CashReceived`, `QrReference`, `QrExpiresAt`, `BankReference`, `CreatedBy`, `CreatedAt`, `PaidAt`).
- `app/backend/src/Models/CashSessionModel.cs:L4-L17`: Existing cash session entity and `uq_cash_single_open` index.
- `app/backend/src/Services/SaleService.cs:L635-L884` & `app/backend/src/Helpers/SaleInvoiceHelper.cs`: Reuse invoice locking (`LockSaleInvoiceAsync`, `LockBookCopiesByIdsAsync`, `GenerateInvoiceNoAsync`, `GeneratePaymentNo`, `BuildDetailResponseAsync`) and extract a shared internal atomic completion method (`CompleteSaleWithSettledPaymentAsync`) so `SaleService.CompleteSaleAsync` and `PaymentService` share ONE single authoritative sale-finalization path (no duplicated inventory/membership/invoice logic!).
- `app/backend/src/Services/SystemSettingsService.cs:L256-L334`: Reuse `ReadIntegrationsAsync` via a new internal server-only method `GetVietQrConfigInternalAsync(CancellationToken)`.
- `app/backend/src/Services/AuditLogService.cs:L247-L293`: Reuse `CreateAuditLogEntryAsync`.
- `app/backend/src/Services/RolePermissionService.cs:L55-L116`: Extend `BuildCatalog()` with `Payments` module entries.
- `app/backend/src/Exceptions/`: Reuse `BadRequestException`, `UnauthorizedException`, `ForbiddenException`, `NotFoundException`, `ConflictException`, `ServiceUnavailableException`.
- `app/frontend/src/api/client.ts`: Reuse `privateClient` (cookie + CSRF + auto-refresh).
- `app/frontend/src/components/common/`: Reuse `Button`, `Badge`, `Card`, `TextField`, `SelectBox`, `ConfirmationDialog`, `notify` (`AppToast`).
- `app/frontend/src/features/pos/pos-sale.service.ts` & `pos-sale.hook.ts`: Reuse existing sale query/mutation hooks and cache invalidation.
- `app/frontend/src/hooks/usePermissions.ts` & `src/features/auth/auth.hook.ts`: Reuse permission and role checks.

### 4.2 Implementation Files to Create (With Justification)
- `docs/decisions/ADR-010-vietqr-and-bank-webhook-integration.md`: Materialize from `adr-draft.md` (`Status: Accepted`) to unblock `OQ-006`.
- `docs/specs/PAY-001-payments-vietqr-webhooks.md`: Formal SDD feature specification (`Status: Accepted`) for `PAY-001`..`PAY-007` and `INTEGRATION-001`.
- `app/backend/src/Models/PaymentWebhookEventModel.cs` + enums `PaymentWebhookOutcome.cs`, `PaymentWebhookMismatchReason.cs`, `PaymentReconciliationStatus.cs`, `PaymentReconciliationAction.cs`: Required to persist every authenticated webhook event (including unmatched `REFERENCE_NOT_FOUND` events) with unique `(Provider, ExternalEventId)` idempotency and Admin reconciliation tracking (`PAY-004`, `PAY-005`).
- `app/backend/src/Data/Migrations/<Timestamp>_AddPaymentWebhookEvents.cs` (+ Designer & updated `AppDbContextModelSnapshot.cs`): EF Core migration creating `payment_webhook_events` table, unique index `uq_payment_webhook_provider_event`, and FK to `payments` (`DeleteBehavior.NoAction`).
- `app/backend/src/Dto/PaymentDto/PaymentRequests.cs`, `PaymentResponses.cs`, `PaymentWebhookDtos.cs`: Typed request/response contracts for OpenAPI generation.
- `app/backend/src/Helpers/VietQrPayloadBuilder.cs`: Pure C# VietQR EMVCo TLV + NAPAS 247 IBFT + CRC16-CCITT payload builder, Vietnamese bank BIN resolver, QuickLink URL generator, and account number normalizer (zero external NuGet dependencies).
- `app/backend/src/Helpers/PaymentWebhookAuthenticator.cs`: Pure C# provider payload parser (`sepay`, `casso`, `generic`) and constant-time HMAC-SHA256 / API-key verifier.
- `app/backend/src/Services/PaymentService.cs`: Core domain service implementing `CreatePaymentAsync`, `GetPaymentByIdAsync`, `GenerateVietQrAsync`, `ProcessWebhookAsync`, `GetReconciliationsAsync`, `ResolveReconciliationAsync`.
- `app/backend/src/Controllers/PaymentsController.cs`: Authenticated endpoints (`POST /api/payments`, `GET /api/payments/{id}`, `POST /api/payments/{id}/vietqr`, `GET /api/payments/reconciliations`, `POST /api/payments/reconciliations/{eventId}/resolve`).
- `app/backend/src/Controllers/PaymentWebhooksController.cs`: `[AllowAnonymous]` controller for `POST /api/payment-webhooks/{provider}` with raw body buffering for exact HMAC verification.
- `app/frontend/src/features/pos/pos-payment.service.ts`: Typed API client for `/payments` endpoints using `components['schemas']` from generated `api-contract.ts`.
- `app/frontend/src/features/pos/pos-payment.hook.ts`: TanStack Query hooks (`usePaymentDetailQuery`, `useCreatePaymentMutation`, `useGenerateVietQrMutation`, `usePaymentReconciliationsQuery`, `useResolvePaymentReconciliationMutation`).
- `app/frontend/src/features/pos/vietqr-svg.ts`: Pure TypeScript ISO/IEC 18004 QR Code SVG generator (Byte mode, EC-M) rendering real scannable VietQR `<svg>` directly from `qrPayload` without external network requests.
- `app/frontend/src/features/pos/pos-display-channel.ts`: Small shared BroadcastChannel + URL-param helper passing ONLY `paymentId` between `/pos` and `/pos/customer-display`.
- `app/frontend/src/features/pos/components/PaymentReconciliationDrawer.tsx`: Admin-only reconciliation queue drawer on `/pos` for inspecting and resolving webhook discrepancies (`PAY-005`).

### 4.3 Implementation Files to Modify
- `docs/decisions/README.md:L38-L63`: Add `ADR-010` index row.
- `docs/OPEN_QUESTIONS.md:L1-L26`: Mark `OQ-006` as `Resolved` (citing `ADR-010`) and update `OQ-008` status to `Resolved` (409 Conflict policy).
- `docs/plans/todo.md:L117-L119`: Update `P06-S02` and `P06-S03` statuses and verification evidence.
- `app/backend/src/Data/AppDbContext.cs:L30-L45, L100-L120, L230-L250, L350-L380, L420-L455`: Add `DbSet<PaymentWebhookEventModel> PaymentWebhookEvents`, table mapping `payment_webhook_events`, `uq_payment_webhook_provider_event`, FKs (`NoAction`), string enum conversions.
- `app/backend/src/Services/SystemSettingsService.cs:L255-L265`: Add `Task<VietQrIntegrationDto> GetVietQrConfigInternalAsync(CancellationToken cancellationToken = default)` delegating to `ReadIntegrationsAsync` (server-side only).
- `app/backend/src/Services/SaleService.cs:L635-L884`: Extract internal atomic helper `FinalizeSaleWithPaymentInCurrentContextAsync(...)` (or internal method callable by `PaymentService` inside an existing DB transaction) so `POST /api/payments` (cash), webhook settlement, Admin reconciliation settlement, and `POST /api/sales/{id}/complete` share exact identical sale finalization logic!
  Also handle idempotent retry cleanly if `SaleInvoice` is already `PAID` with the same `PaymentId`.
- `app/backend/src/Services/RolePermissionService.cs:L55-L116`: Add `["Payments"] = "Thanh toán & VietQR"` and friendly action descriptions (`CreatePayment`, `GetPayment`, `GenerateVietQr`, `GetReconciliations`, `ResolveReconciliation`).
- `app/backend/Program.cs:L90-L160`: Register `PaymentService` in DI container (`AddScoped<PaymentService>()`).
- `app/frontend/src/contract/api-contract.ts`: Regenerate via `bun run generate:api` against live backend on port `4000` (NEVER hand-edit).
- `app/frontend/src/features/pos/components/PosPaymentPanel.tsx:L1-L112`: Support real VietQR display (inline SVG QR from `qrPayload`, countdown timer, bank/account/reference details, expiry regenerate button, reconciliation warning banner, pending polling state, and cash fallback).
  Keep backward compatibility with `PosRentalPanel` props!
- `app/frontend/src/features/pos/components/PosSalePanel.tsx:L70-L360, L580-L630`: Wire VietQR checkout flow (`createPayment` -> `generateVietQr` -> poll `GET /api/payments/{id}` -> auto-refresh `SaleInvoice` when `SUCCEEDED`), publish active `paymentId` to `pos-display-channel`, allow switching back to cash or regenerating expired QR, and display bank reference on receipt.
- `app/frontend/src/features/pos/pages/PosWorkspacePage.tsx:L40-L113`: Attach active `paymentId` query param to `/pos/customer-display` link when active; show Admin-only "Đối soát VietQR" button (with pending count badge) + `PaymentReconciliationDrawer` for `ADMIN` users with `Payments.GetReconciliations`.
- `app/frontend/src/features/pos/pages/PosCustomerDisplayPage.tsx:L1-L11` & `app/frontend/src/features/pos/components/PosCustomerDisplay.tsx:L1-L40`: Replace hardcoded mock fixture with live `GET /api/payments/{id}` polling driven by `?paymentId=` URL param + `BroadcastChannel` (`POS_PAYMENT_SELECTED`), rendering real line items, VietQR SVG, countdown, paid/expired/reconciliation/standby/error states.

### 4.4 Test & Fixture Files
- `app/backend.Tests/Services/PaymentServiceTests.cs`: Comprehensive xUnit tests covering `POST /api/payments` (cash atomic sale completion, `OQ-008` cash payout 409 limit, bank transfer PENDING-only, idempotency replay & conflict, source validation), `GET /api/payments/{id}` (authoritative status + lazy expiry with `MutableTimeProvider`), `POST /api/payments/{id}/vietqr` (EMVCo CRC16, QuickLink, idempotent reuse, regenerate after expiry, invalid/demo config 503, settled 409).
- `app/backend.Tests/Services/PaymentWebhookTests.cs`: Comprehensive xUnit tests covering `sepay`/`casso`/`generic` HMAC-SHA256 & API-key verification, constant-time rejection (`401`), unconfigured secrets (`503`), outbound ignore (`PAY-006`), exact match atomic payment+sale settlement, duplicate webhook idempotency (`PAY-004`), all discrepancy reasons (`UNDERPAID`, `OVERPAID`, `REFERENCE_NOT_FOUND`, `ACCOUNT_MISMATCH`, `EXPIRED_LATE`, `INVALID_PAYMENT_STATE`, `ALREADY_SETTLED` -> `RECONCILIATION_REQUIRED`), and Admin reconciliation (`APPROVE_AND_SETTLE`, `MARK_RESOLVED`, `IGNORE`).
- `app/backend.Tests/Controllers/PaymentsControllerAuthTests.cs`: Reflection + `IAuthorizationService` + `CsrfProtectionMiddleware` tests verifying `ADMIN`/`CASHIER`/`INVENTORY_MANAGER` RBAC matrix, Admin-only reconciliation lock, `[AllowAnonymous]` webhook CSRF bypass, and absence of `PUT`/`PATCH`/`DELETE` mutators (`PAY-007`).
- `app/frontend/tests/pos-payment-vietqr.test.mjs`: Frontend tests verifying `pos-payment.service.ts` contract endpoints, `vietqr-svg.ts` deterministic valid SVG QR generation, `PosSalePanel` + `PosPaymentPanel` + `PosCustomerDisplay` + `PaymentReconciliationDrawer` real API wiring, RBAC visibility (Admin-only reconciliation), and zero client self-confirmation.
- `app/frontend/tests/pos-transaction-ui.test.mjs`: Update intentional assertions for wired `PosCustomerDisplayPage.tsx` and `PosPaymentPanel.tsx` while keeping anti-mock-copy and anti-screen-code guards intact.
- Full-stack isolated Playwright E2E verification script (executed against `verify-cloudbook` ephemeral stack with PostgreSQL 17, Redis REST, Mailpit, live ASP.NET Core 10 API, and live Vite frontend): proves end-to-end POS Sale -> VietQR generation -> `/pos/customer-display?paymentId=...` live status -> signed webhook delivery -> automatic settlement across both screens -> duplicate webhook idempotency -> underpaid webhook -> Admin reconciliation drawer resolution -> `CASHIER` 403 on reconciliation -> responsive screenshots (`390px`, `768px`, `1440px`).

### 4.5 Reference Pattern & Contract Files
- `docs/specs/SALE-001-pos-sales.md:L1-L103`: Canonical spec structure & POS payment rules.
- `app/backend/src/Controllers/SalesController.cs:L12-L133`: Controller attribute, audit context, and error handling pattern.
- `app/backend.Tests/Services/SaleServiceTests.cs:L1-L120`: InMemory DbContext + `MutableTimeProvider` testing pattern.
- `app/backend.Tests/Controllers/SalesControllerAuthTests.cs:L1-L96`: RBAC policy test pattern.
- `app/backend.Tests/Infrastructure/CsrfProtectionMiddlewareTests.cs:L1-L106`: `[AllowAnonymous]` CSRF bypass test pattern.
- `app/frontend/src/features/pos/pos-sale.service.ts:L1-L107` & `pos-sale.hook.ts:L1-L120`: Service and TanStack Query hook conventions.

---

## 5. Technical Contracts, Affected Entrypoints, Invariants & DI Seams

- **Affected Entrypoints (Parity Contract):**
  - Backend REST:
    - `POST /api/payments` (`Payments.CreatePayment`, `ADMIN,CASHIER`)
    - `GET /api/payments/{id:guid}` (`Payments.GetPayment`, `ADMIN,CASHIER`)
    - `POST /api/payments/{id:guid}/vietqr` (`Payments.GenerateVietQr`, `ADMIN,CASHIER`)
    - `POST /api/payment-webhooks/{provider}` (`[AllowAnonymous]`, HMAC-SHA256 / API-key auth)
    - `GET /api/payments/reconciliations` (`Payments.GetReconciliations`, `ADMIN` only)
    - `POST /api/payments/reconciliations/{eventId:guid}/resolve` (`Payments.ResolveReconciliation`, `ADMIN` only)
    - `POST /api/sales/{id:guid}/complete` (existing, stays compatible with settled `BANK_TRANSFER` payments + idempotent replay)
  - Frontend Routes & Screens:
    - `/pos` (`PosWorkspacePage` -> `PosSalePanel` + `PosPaymentPanel` + Admin `PaymentReconciliationDrawer`)
    - `/pos/customer-display` (`PosCustomerDisplayPage` -> `PosCustomerDisplay` reading `?paymentId=` + `BroadcastChannel` -> fetching `GET /api/payments/{id}`)

- **Current-State Invariants & Patch Grounding:**
  - `AppDbContext.SaveChangesAsync` throws `InvalidOperationException` if any `AuditLogModel` is modified or deleted; always append new audit rows.
  - `AuditLogService.CreateAuditLogEntryAsync` calls `SaveChangesAsync` internally and validates `Action <= 60`, `EntityType <= 60`, non-empty `Reason` (throws `ValidationException` -> 500 if violated!).
  - `SaleService.CompleteSaleAsync` checks `Payments.IdempotencyKey` BEFORE locking; `SaleInvoiceHelper` guards Postgres SQL (`FOR UPDATE`, `nextval`, `BeginTransactionAsync`) with `if (dbContext.Database.IsRelational())` so tests work on both PostgreSQL and EF Core InMemory.
  - `RolePermissionService.BuildCatalog()` ONLY indexes controllers present in its hardcoded `modules` dictionary; missing `Payments` causes 403 for everyone including `ADMIN`!
  - `SystemSettingsService.GetIntegrationsAsync` ALWAYS masks secrets; internal server-side consumers must call a dedicated `GetVietQrConfigInternalAsync` method that is never exposed on a controller.
  - `CsrfProtectionMiddleware` automatically bypasses endpoints decorated with `[AllowAnonymous]`.
  - Do NOT modify `CashSessionModel` columns or create `/api/cash-sessions/*` controllers (owned by sibling branch `feat/cash-sessions`).

```csharp
// Backend DTO Contracts (app/backend/src/Dto/PaymentDto/)
public sealed record CreatePaymentRequest(
    string IdempotencyKey,
    PaymentDirection Direction,
    PaymentType PaymentType,
    PaymentMethod Method,
    long? Amount,
    long? CashReceived,
    Guid? SaleInvoiceId,
    Guid? RentalSlipId,
    Guid? ReturnId,
    Guid? StockReceiptId,
    Guid? WorkRecordId,
    string? Note
);

public sealed record GenerateVietQrRequest(bool ForceRegenerate = false);

public sealed record PaymentSourceLineDto(
    Guid Id,
    string CopyBarcode,
    string TitleName,
    long ListPrice,
    decimal DiscountPct,
    long DiscountAmount,
    long FinalPrice
);

public sealed record PaymentSourceSummaryDto(
    PaymentType SourceType,
    Guid SourceId,
    string? SourceCode,
    string SourceStatus,
    string? CustomerName,
    string? CustomerTier,
    long Subtotal,
    long DiscountTotal,
    long TotalPayable,
    IReadOnlyList<PaymentSourceLineDto> Lines
);

public sealed record PaymentDetailResponse(
    Guid Id,
    string PaymentNo,
    string IdempotencyKey,
    PaymentDirection Direction,
    PaymentType PaymentType,
    PaymentMethod Method,
    PaymentStatus Status,
    long Amount,
    long? CashReceived,
    long ChangeAmount,
    Guid? CashSessionId,
    Guid? SaleInvoiceId,
    Guid? RentalSlipId,
    Guid? ReturnId,
    Guid? StockReceiptId,
    Guid? WorkRecordId,
    string? QrReference,
    string? QrPayload,
    string? QrImageUrl,
    DateTime? QrExpiresAt,
    string? BankName,
    string? BankBin,
    string? AccountNo,
    string? AccountHolder,
    string? BankReference,
    DateTime CreatedAt,
    DateTime? PaidAt,
    bool IsExpired,
    bool HasReconciliationIssue,
    string? ReconciliationReason,
    PaymentSourceSummaryDto? SourceSummary
);

public sealed record VietQrResponse(
    Guid PaymentId,
    string PaymentNo,
    PaymentStatus Status,
    long Amount,
    string QrReference,
    string QrPayload,
    string QrImageUrl,
    string BankName,
    string BankBin,
    string AccountNo,
    string AccountHolder,
    DateTime QrExpiresAt,
    short ExpireMinutes
);

public sealed record PaymentWebhookAckResponse(
    Guid EventId,
    string Provider,
    string ExternalEventId,
    string Outcome,
    string? MismatchReason,
    bool Duplicate,
    Guid? PaymentId,
    string? PaymentStatus
);

public sealed record PaymentReconciliationItemResponse(
    Guid EventId,
    string Provider,
    string ExternalEventId,
    string? BankReference,
    string? AccountNo,
    long Amount,
    string? TransferContent,
    Guid? PaymentId,
    string? PaymentNo,
    long? ExpectedAmount,
    string? PaymentStatus,
    string Outcome,
    string MismatchReason,
    string ReconciliationStatus,
    Guid? ResolvedBy,
    string? ResolvedByName,
    DateTime? ResolvedAt,
    string? ResolutionNote,
    DateTime ReceivedAt,
    DateTime? ProcessedAt
);

public sealed record ResolvePaymentReconciliationRequest(
    PaymentReconciliationAction Action, // APPROVE_AND_SETTLE | MARK_RESOLVED | IGNORE
    Guid? TargetPaymentId,
    string Reason
);
```

---

## 5.5 UI & Verification Contract

- **Platform & Attached UI Skill:** Web (React 19 + TypeScript + Tailwind CSS v4) + `/home/phamhoangthai/.gemini/config/skills/ui-verify/SKILL.md` + `/home/phamhoangthai/Documents/project/cloud-bookstore/.agents/skills/verify-cloudbook/SKILL.md`.
- **Allowed UI Elements (Minimal Surface):**
  - `/pos` (`PosSalePanel` + `PosPaymentPanel`): `Tiền mặt` / `VietQR` radio toggle, "Tạo mã VietQR" action, inline SVG QR code (`role="img"`, `aria-label="Mã QR thanh toán VietQR"`), bank/account/amount/transfer reference summary, live expiry countdown, "Tạo lại mã QR" (on expiry), "Chuyển sang tiền mặt" fallback, pending/paid/expired/reconciliation live status badge (`role="status"`).
  Zero client-side "confirm transfer paid" button.
  - `/pos` top bar: "Màn hình khách hàng" link passing `?paymentId=<id>` when active; Admin-only "Đối soát VietQR" button with pending count badge opening `PaymentReconciliationDrawer` (table/list of webhook discrepancy events, status filter, resolve action selector `APPROVE_AND_SETTLE` / `MARK_RESOLVED` / `IGNORE`, optional target payment ID input, mandatory reason textarea, submit & error feedback).
  - `/pos/customer-display` (`PosCustomerDisplayPage` + `PosCustomerDisplay`): Authoritative backend-backed view displaying order items, totals, customer tier, inline SVG VietQR, countdown, live status (`Chờ thanh toán` / `Đã thanh toán` / `Mã QR đã hết hạn` / `Cần đối soát`), standby screen when no active payment, and retryable error state.
- **Test & Accessibility Hooks:**
  | UI Element / Interaction | Selector / Test Hook | Accessible Role / Label | Expected Behavior |
  | :--- | :--- | :--- | :--- |
  | Method VietQR radio | `data-testid="payment-method-vietqr"` | `radio` / `"VietQR"` | Switches payment panel to VietQR flow |
  | Generate VietQR button | `data-testid="generate-vietqr-btn"` | `button` / `"Tạo mã VietQR"` | Calls `POST /api/payments` + `POST /api/payments/{id}/vietqr` |
  | VietQR SVG image | `data-testid="vietqr-svg"` | `img` / `"Mã QR thanh toán VietQR"` | Renders crisp EMVCo SVG QR without external network load |
  | Payment status badge | `data-testid="payment-status-badge"` | `status` | Announces `PENDING`/`SUCCEEDED`/`EXPIRED`/reconciliation live |
  | Regenerate expired QR | `data-testid="regenerate-vietqr-btn"` | `button` / `"Tạo lại mã QR"` | Re-calls `POST /api/payments/{id}/vietqr` with `forceRegenerate: true` |
  | Customer display link | `data-testid="open-customer-display-link"` | `link` / `"Màn hình khách hàng"` | Opens `/pos/customer-display?paymentId=<id>` |
  | Admin reconciliation button | `data-testid="open-reconciliation-btn"` | `button` / `"Đối soát VietQR"` | Visible ONLY to `ADMIN`; opens `PaymentReconciliationDrawer` |
  | Reconciliation resolve submit | `data-testid="resolve-reconciliation-submit"` | `button` / `"Xác nhận đối soát"` | Calls `POST /api/payments/reconciliations/{eventId}/resolve` |
- **Visual States to Verify (`SCREENSHOTS_REQUIRED: true`):**
  - `01` `/pos` desktop (`1440px`) with active VietQR QR code + countdown + transfer details
  - `02` `/pos/customer-display?paymentId=...` desktop (`1440px`) showing authoritative pending VietQR & then settled `Đã thanh toán` state after webhook
  - `03` `/pos` Admin `PaymentReconciliationDrawer` showing a real `UNDERPAID` webhook discrepancy & resolution flow
  - `04` Mobile (`390px`) & Tablet (`768px`) responsive layouts for `/pos` VietQR panel and `/pos/customer-display` (zero horizontal overflow, zero broken images, zero console/page errors)

---

## 6. Constraints, Security & Error Handling
- **Security & Authorization:**
  - Never allow client self-confirmation of `BANK_TRANSFER` payments (`POST /api/payments` forces `PENDING`; no status field accepted from client).
  - Constant-time HMAC-SHA256 / API-key validation on `POST /api/payment-webhooks/{provider}` with fail-closed `503` if secrets unconfigured and `401` on mismatch.
  - Keep `VietQrIntegrationDto.ApiKey` and `ChecksumSecret` encrypted via Data Protection (`ADR-006`) and masked in all external API responses and audit logs.
  - `POST /api/payment-webhooks/{provider}` uses `[AllowAnonymous]` to bypass cookie+CSRF auth (`ADR-005`, `ADR-009`), while `/api/payments/*` enforces cookie auth + CSRF + dynamic RBAC (`Payments.*`), and reconciliation endpoints enforce `[Authorize(Roles = "ADMIN")]`.
  - No `PUT`/`PATCH`/`DELETE` on `/api/payments/{id}` (`PAY-007`).
  - No new NuGet or npm packages (keep offline-safe and zero bloat).
- **Environment & Runtime Parity:**
  - Use `dotnet build --no-restore` and `dotnet test --no-restore` when packages are already restored to avoid NuGet network timeouts.
  - Database operations must work seamlessly on both PostgreSQL 17 (real transactions + `FOR UPDATE` + unique indexes) and EF Core InMemory (`if (dbContext.Database.IsRelational())`).

---

## 7. Out of Scope & Pre-existing Baseline Notes
- **Out of Scope (Strict Boundaries):**
  - `/api/cash-sessions/*` endpoints and `/pos/shift` API wiring (actively developed on sibling branch `feat/cash-sessions`).
  Do NOT modify `CashSessionModel` schema or add `CashSessionsController`.
  - Rental (`POST /api/rentals/*`), Renewal, Return, and Deposit Refund endpoints (Phase 08/09, blocked by `OQ-003`/`OQ-004`).
  Keep `PosRentalPanel`, `PosRenewalPanel`, `PosReturnPanel`, and `PosShiftPage` untouched beyond preserving `PosPaymentPanel` prop compatibility.
  - Automated outbound bank transfers (explicitly forbidden by `PAY-006` / `BR-PAY-005`).
- **Pre-existing Baseline Issues (Out of Scope):**
  - Backend: 462 passed, 0 failed, 1 skipped (`AuthServiceTests.AccessTokenValidation_http_pipeline_returns_503_when_only_employee_read_fails` - requires `CLOUDBOOK_AUTH_TEST_POSTGRES` env var).
  - Frontend: 312/312 tests pass, `oxlint` 0 warnings / 0 errors, `bun run build` passes (with existing Vite >500 kB chunk warning).
