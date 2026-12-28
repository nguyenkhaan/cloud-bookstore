# CASH-001 - Cash Sessions

Status: Accepted.

This specification covers `CASH-001` through `CASH-005`.

An active cash session is unique across the store while its status is `OPEN` or `PENDING_VARIANCE_APPROVAL`.

The theoretical balance equals opening balance plus successful cash inflows minus successful cash outflows plus approved in-session adjustments.

Bank transfer payments and unsuccessful payments do not affect the cash drawer balance.

A cashier or Admin can open and close a cash session.

On deployments with a saved RBAC matrix, new non-decision `CashSessions.*` permissions remain denied until an Admin explicitly grants the needed actions to Admin and Cashier in Settings and saves the matrix.
Catalog defaults apply only when no matrix has been saved, and protected Admin-only access remains available under [ADR-007](../decisions/ADR-007-dynamic-role-permissions-and-immediate-config.md).
Inventory Managers cannot receive Cash Sessions permissions.

A closing count that differs from the theoretical balance requires a non-empty variance note and puts the session into `PENDING_VARIANCE_APPROVAL`.

An Admin other than the closer must approve or reject a pending variance.

An Admin other than the requester must approve or reject a pending cash adjustment.

Cash withdrawals are rejected with `409 Conflict` when they exceed the current theoretical balance.

Adjustments proposed after a session is closed are marked `IsPostClose` and do not change the historical closing values.

Every opening, close, variance decision, and adjustment decision is recorded in the append-only audit log.

The REST surface is exposed under `/api/cash-sessions` and includes current session, session detail, ledger, close, adjustment, and approval endpoints.

The `/pos/shift` page reads the live API and the `/approvals` page exposes the `Ca két & Chênh lệch` tab for permitted users.
