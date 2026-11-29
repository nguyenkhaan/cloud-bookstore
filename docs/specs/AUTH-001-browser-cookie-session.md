# Spec: AUTH-001 - Phiên trình duyệt bằng cookie HttpOnly

## Status

Accepted

## Objective

Nhân viên đăng nhập trên frontend ở domain khác backend mà không để access hoặc refresh token lộ cho JavaScript.
Người dùng giữ phiên liên tục khi access token hết hạn; phiên hết hạn hoặc refresh không hợp lệ phải quay về đăng nhập an toàn.

## References

- `ADR-003` - Xác thực trình duyệt bằng JWT trong cookie HttpOnly
- `OQ-002` - Resolved by `ADR-003`
- `AUTH-001`
- [`ADR-005`](../decisions/ADR-005-stable-session-csrf-token-and-csrf-scope.md) - Stable synchronizer CSRF token and tab-scoped storage
- [`ADR-008`](../decisions/ADR-008-recoverable-session-outage-503.md) - Retryable infrastructure failures during session validation and refresh
- [`ADR-009`](../decisions/ADR-009-remove-bearer-fallback.md) - Cookie-only access authentication and removal of bearer fallback

## Tech Stack and Commands

- Backend: ASP.NET Core 10, cookie-sourced JWT, Redis JTI store, OpenAPI.
- Frontend: React 19, Axios, TanStack Query, Bun.
- Backend: `dotnet restore backend.sln`, `dotnet build backend.sln --no-restore`, `dotnet test backend.sln --no-build`.
- Frontend: `cd app/frontend && bun run test`, `bun run lint`, `bun run build`.
- Contract: serve development OpenAPI on port 4000, then `cd app/frontend && bun run generate:api`.

## Project Structure and Code Style

- Backend auth boundary stays in `src/Controllers`, `src/Services`, `src/Configurations`, and `src/Infrastructure`; request/response contracts stay in `src/Dto/AuthDto`.
- Frontend HTTP policy stays in `src/api`; auth session state, hooks and service stay under `src/features/auth`; cross-feature auth context stays in `src/context`.
- Generated `app/frontend/src/contract/api-contract.ts` is never manually edited.
- C# uses async controller/service methods and typed DTOs.
  TypeScript uses `@/` imports and typed service boundaries and never persists JWTs in web storage.

## Actors and Permissions

- Anonymous staff member: login, register, verify account, password recovery.
- Authenticated staff member: access protected APIs according to existing role authorization.
- Browser frontend: sends credentials and CSRF header; never reads auth cookies or JWT values.

## Preconditions

- Production frontend origins are supplied in configuration and served via HTTPS.
- JWT signing keys and Redis are configured; token JTI allowlisting remains available.
- Browser requests use the configured backend origin and have `withCredentials` enabled.

## Main Flows

### Login and bootstrap

1. FE posts credentials to `POST /api/auth/login` with credentials enabled.
2. BE validates credentials and account state, creates access/refresh JWTs, records JTI state, sets HttpOnly cookies, creates a CSRF session token, and returns `{ csrfToken, user }`.
3. FE retains `csrfToken` in memory and in tab-scoped `sessionStorage` under `cloud-bookstore.csrf-token` and marks the session authenticated.
   FE clears both copies on logout or terminal session failure.
4. After page reload, FE calls `GET /api/auth/session`; BE authenticates from access cookie and returns a valid CSRF token for the active session.

### Protected request and refresh

1. FE sends cookies automatically and adds `X-CSRF-Token` on unsafe methods.
2. BE authenticates only from the access cookie and ignores any `Authorization: Bearer` header.
3. An authenticated unsafe request to a protected endpoint must have an allowed `Origin` and a valid CSRF header bound to its session.
4. On one `401`, FE calls `POST /api/auth/refresh`, sends the current CSRF header and cookies, receives rotated cookies plus a replacement CSRF token, then retries the original request once.
5. If session validation or refresh returns a retryable `503`, FE keeps its in-memory session and CSRF token and does not redirect to login.
   Once the dependency recovers, the browser can use the original cookies and CSRF token to recover the session.
6. A second `401`, a terminal refresh failure (including `401` for an invalid session), or an invalid session clears in-memory auth state and redirects to login with a safe `next` path.

### Logout

1. FE posts `POST /api/auth/logout` with credentials and CSRF header; no refresh token is sent in JSON.
   Where Web Locks are available, FE serializes refresh and logout across same-origin tabs until the response has been received.
   After a successful refresh, FE sends the CSRF rotation via `BroadcastChannel` to open same-origin tabs that hold the previous token, without introducing another storage mechanism.
   Completed rotations can be synchronized without Web Locks; cross-tab serialization of in-flight requests still requires Web Locks.
   If logout is rejected for stale CSRF, FE retries once using proof received from another tab or, if none arrived, proof read from the current access-authenticated session.
   This retry never starts a refresh.
2. BE validates the access JWT, allowed `Origin`, and CSRF token for cookie-authenticated logout.
   BE revokes the authenticated device session, expires both auth cookies, and returns `204` when revocation completes.
3. If the access cookie is missing or unusable, BE requires a signed, unexpired refresh JWT from the refresh cookie and an allowed `Origin`.
   BE resolves the refresh JTI to the device's access JTI and uses it to validate the presented CSRF token.
   If Redis is unavailable or lacks the refresh mapping, BE can verify the CSRF HMAC against the access JTI from PostgreSQL.
   An already revoked device can still log out with a matching CSRF HMAC to clear its cookies and any remaining Redis keys.
   If PostgreSQL is reachable, BE revokes the session there before attempting Redis cleanup.
   If PostgreSQL is reachable but no longer recognizes the refresh JTI, BE rejects the request with `401` and does not expire cookies on Redis proof alone.
4. If the logout proves the browser session but revocation cannot be confirmed, BE still expires both auth cookies and returns `503` with `{ code: "LOGOUT_REVOCATION_INCOMPLETE", cookiesCleared: true, revocationCompleted: false, message }`.
   If PostgreSQL is unavailable, BE requires CSRF verification through the Redis refresh mapping before clearing cookies for a refresh-cookie logout.
   If neither store can supply the session proof, BE returns `503` without expiring cookies.
   This exception does not apply to protected APIs or refresh, which fail closed during token-state outages without expiring cookies.
5. FE clears its session and CSRF state for every logout outcome.
   FE redirects to `/login` on success, `/login?logout=partial` when the cookies are cleared but revocation is unconfirmed, and `/login?logout=incomplete` when cookie removal cannot be confirmed.

## Contract and Data/State Changes

- `POST /api/auth/login`: request is `{ email, password }`; response is `{ csrfToken, user }` and two `Set-Cookie` headers.
  It must never expose JWTs in JSON.
- `POST /api/auth/refresh`: response is `{ csrfToken, user }` plus rotated auth cookies.
- `GET /api/auth/session`: returns `{ csrfToken, user }` when authenticated.
- `POST /api/auth/logout`: removes `LogoutRequest`; refresh token comes only from cookie.
  The degraded `503` response uses `LogoutIncompleteResponse` and expires both auth cookies.
- Auth cookies are `HttpOnly`; access cookie path is `/api`, refresh cookie path is `/api/auth`; expiry matches the JWT lifetime.
  Cookie names and production policy are configuration, not hard-coded deployment domains.
  `cloudbook_access` and `cloudbook_refresh` carry JWTs exclusively in `HttpOnly` cookies, never in `localStorage`, `sessionStorage`, or JSON responses.
- The CSRF token is returned in JSON to allowed frontend origins, and the server stores only its hash with a lifetime tied to the active session.
  The synchronizer token sent as `X-CSRF-Token` is not an authentication credential and must never be logged.
- CORS allows exact configured origins, `Content-Type`, `Accept`, and `X-CSRF-Token`, and permits credentials.
  No wildcard origin is valid with credentials.
- OpenAPI declares `CookieAuth` for protected operations and `CookieAuth` and `CsrfToken` together for protected unsafe operations.
  The generated frontend contract follows OpenAPI.

## Alternate and Error Flows

- Invalid credentials, lockout, inactive account, expired/revoked JWT, and role changes retain existing status semantics.
- Missing or invalid CSRF token on a cookie-authenticated unsafe request returns `403` without changing state.
- A protected request without a valid access cookie returns `401` without `WWW-Authenticate: Bearer`, even if a bearer header is present.
- A transient Redis or PostgreSQL failure during access-token validation returns `503` without clearing auth cookies, except for explicit logout meeting the requirements above.
- A transient Redis failure during refresh JTI or CSRF lookup or during session rotation writes returns `503` without clearing auth cookies.
  FE treats `503` as retryable without clearing session state, redirecting, or retrying refresh recursively.
- Refresh returns `401` and expires both auth cookies if the refresh cookie is missing, invalid, revoked, or expired, or the account is unavailable.
  Invalid refresh CSRF returns `403` without expiring auth cookies.
- Cookie-authenticated logout expires browser cookies after Origin and CSRF checks pass using the authenticated access JTI or the session proven by a valid refresh JWT.
  A valid access JWT still identifies the session if the refresh cookie cannot be used.
  Without valid access authentication, an invalid or unknown refresh cookie returns `401`, and rejected Origin or CSRF checks return `403`, without expiring cookies.
- Requests from origins outside the configured allowlist are not allowed CORS credentials and unsafe operations fail origin validation.

## Threat Model and Non-functional Requirements

- Assets: access JWT, refresh JWT, authenticated employee actions, role claims.
- Boundaries: browser-to-API cookies, CSRF header, CORS origin, Redis token/session state.
- XSS: HttpOnly prevents direct JWT extraction; React escaping remains in effect.
- CSRF: synchronizer token plus strict Origin allowlist protect cookie-authenticated unsafe operations.
- Token theft/replay: secure HTTPS cookie transport, JTI allowlist, refresh rotation, and logout revocation limit reuse.
- Configuration: production requires `Secure` cookies and explicit origins; no secrets, JWTs, cookies, or CSRF values may appear in logs/tests.
- Availability: Redis/token-state failure fails closed for protected requests.

## Testing Strategy

- Hosted `StartAuthPipelineAsync` tests provide auth-pipeline component coverage using EF InMemory and fake Redis by default.
  They cover cookie issuance and expiry, mixed credentials using the cookie identity, rejection of bearer-only requests, CSRF, refresh rotation, and logout revocation.
- The authoritative real-store integration gate runs `app/frontend/tests/e2e/auth-hardening.api.mjs` and `app/frontend/tests/e2e/auth-hardening.verification.mjs` against the isolated `verify-cloudbook` stack with real PostgreSQL and Redis.
  The gate also runs the PostgreSQL-dependent backend checks with `CLOUDBOOK_AUTH_TEST_POSTGRES` set to the disposable database; that setting replaces EF InMemory but does not replace the hosted Redis fake.
- Frontend unit tests cover `withCredentials`, CSRF header attachment, one refresh/retry, refresh failure cleanup, and absence of JWTs in web storage.
- Live contract checks verify OpenAPI cookie and CSRF requirements and CORS preflight/header policy.
- Browser/manual checks confirm `Set-Cookie` attributes, no JWTs in web storage, tab-scoped CSRF cleanup, credentialed requests, and no unexpected console or network errors across login, reload, refresh and logout.

## Boundaries

- Always: HTTPS in production, explicit CORS origins, HttpOnly auth cookies, CSRF validation, refresh rotation, tests before delivery, regenerated contract after API changes.
- Ask first: changing production origins, cookie domain/path/lifetime policy, JWT secrets, or rate-limit policy.
- Never: put JWTs in web storage or JSON responses, use CORS wildcard with credentials, log JWT/cookie/CSRF values, or hand-edit generated API contract.

## Acceptance Criteria

- Given a successful login, when FE receives the response, then the browser receives two HttpOnly auth cookies and FE receives `{ csrfToken, user }` without JWTs in JSON.
- Given a page reload with valid cookies, when FE calls session, then protected routes remain available without JWTs in web storage and the tab can resume using its CSRF token.
- Given an unsafe cookie-authenticated request without a valid CSRF header, when BE receives it, then it returns `403` and does not change data.
- Given a valid cookie session, when the access JWT expires, then FE performs at most one refresh and retries the failed request once with rotated cookies.
- Given a transient Redis or PostgreSQL outage during access-token validation, when a protected request cannot be authenticated, then BE returns `503` without expiring auth cookies.
- Given a transient Redis outage during refresh lookup or rotation, when refresh returns `503`, then BE does not expire either auth cookie and FE preserves the in-memory session and CSRF token without redirecting to login.
  The original cookies and CSRF token can be used to refresh after Redis recovers.
- Given a missing, invalid, expired, or revoked refresh cookie or an unavailable account, when refresh returns `401`, then BE expires both auth cookies and FE clears auth state and redirects to login.
- Given invalid CSRF on refresh, when BE rejects the request, then it returns `403` without expiring either auth cookie.
- Given an access cookie and a bearer header for another account, BE authenticates the cookie identity and still requires valid CSRF proof on unsafe operations.
- Given a bearer header and no valid access cookie, a protected endpoint returns `401` without a bearer challenge.
  Logout with no valid access or refresh cookie also returns `401` without revoking a session.
- Given logout with valid session proof, when BE completes or cannot confirm revocation, then browser auth cookies are expired and FE has no persisted credentials.
- Given logout without access authentication, when the refresh-cookie fallback cannot establish session proof, then BE does not expire auth cookies or revoke the session.
- Given a disallowed origin, when it attempts a credentialed request, then CORS does not grant it access.

## Open Questions

- P1: deployment must supply the exact production frontend origin list through configuration before release.
- P1 (resolved): [`ADR-009`](../decisions/ADR-009-remove-bearer-fallback.md) removes bearer fallback.
