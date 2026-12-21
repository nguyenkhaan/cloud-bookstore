# Spec: INT-BOOK-001 - Tra cuu metadata an ban qua Google Books / Open Library

## Status
Accepted (implementation scope approved via `/grill-me` on 2026-12-21)

## Objective
Internal bookstore staff need to look up book edition metadata by ISBN-10 or ISBN-13 from Google Books (with automatic Open Library fallback) when registering editions, creating supplier stock receipts, and evaluating customer buybacks.
Manual confirmation is mandatory before persisting any metadata, and external outages must never block manual entry.

## References
- Feature IDs: `INT-BOOK-001`, `INT-BOOK-002`, `INTEGRATION-003`, `EDITION-001`, `EDITION-002`, `EDITION-003`, `INV-002`, `BUY-002`.
- Business rules: `BR-EDITION-001` through `BR-EDITION-004`, `BR-INT-001`, `BR-INT-002`.
- Decision records: `PDR-004` (real integrations with manual fallback), `PDR-005` (book hierarchy `BookSeries -> BookTitle -> BookEdition -> BookCopy`).
- Related plan: `docs/plans/phase-03-danh-muc-an-ban-ban-sach.md` (`P03-S02`).

## Actors and Permissions
- `ADMIN`, `INVENTORY_MANAGER`, `CASHIER`: allowed to call `GET /api/editions/isbn-lookup/{isbn}` via dynamic RBAC permission `Editions.LookupEditionByIsbn`.
- Creating or editing `BookTitle` / `BookEdition` records remains protected by `BookTitles.CreateTitle` and `Editions.CreateEdition` / `Editions.UpdateEdition`.
- On `/pos` (Buyback tab), all staff roles may prefill the buyback evaluator from external candidates, while inline catalog registration is gated to roles with `Editions.CreateEdition`.

## Preconditions
- Staff user is authenticated with a valid cookie session.
- `BookMetadata` options are configured on the server (`appsettings.json` or `BookMetadata__*` environment variables); if no API key is present, Google Books is called without a `key=` parameter.
- Optional fallback reads non-DEMO, unmasked values saved under `integrations.config_json` in `SystemSettingsService`.

## Main Flow
1. Backend receives `GET /api/editions/isbn-lookup/{isbn}`.
2. Backend normalizes the ISBN (strips hyphens and spaces, uppercases trailing `X`) and validates the ISBN-10 (mod-11) or ISBN-13 (`978`/`979` mod-10) checksum.
3. Backend checks `IMemoryCache` for key `isbn-lookup:{normalizedIsbn}` and returns the cached response when present (with `isbn` set to the current request string).
4. Backend calls Google Books Volumes API (`volumes?q=isbn:{normalizedIsbn}&maxResults=5`) with server-configured timeout and optional API key.
5. When Google Books succeeds with at least one candidate, backend caches the result for `CacheMinutes` (default 15 minutes) and returns `200 OK` with `source: "GOOGLE_BOOKS"`, `fallbackUsed: false`, and `providerUnavailable: false`.
6. When Google Books returns zero candidates or fails (HTTP error, timeout, network error, invalid JSON), backend falls back to Open Library (`api/books?bibkeys=ISBN:{normalizedIsbn}&format=json&jscmd=data`).
7. When Open Library succeeds with at least one candidate, backend caches the result and returns `200 OK` with `source: "OPEN_LIBRARY"`, `fallbackUsed: true`, `providerUnavailable: false`, and a Vietnamese `warningMessage`.

## Alternate and Error Flows
- Invalid ISBN format or checksum returns `400 Bad Request` with a Vietnamese validation message.
- When both providers fail, backend does NOT cache the result and returns `200 OK` with `source: null`, `fallbackUsed: true`, `providerUnavailable: true`, empty `candidates`, and a Vietnamese `warningMessage` directing staff to enter metadata manually.
- When both providers succeed with zero matches, backend caches the empty result and returns `200 OK` with `providerUnavailable: false`, empty `candidates`, and a Vietnamese `warningMessage`.
- When one provider fails and the other succeeds with zero matches, backend does NOT cache the empty result so transient outages do not stick.
- Open Library endpoint overrides from Admin Settings are only accepted when they use `https://` and point to `openlibrary.org` or a subdomain of `openlibrary.org`.
- Google Books API keys are never written to logs.

## Data and State Changes
- `GET /api/editions/isbn-lookup/{isbn}` is read-only and returns external candidates only; frontends query `GET /api/editions?isbn=...` separately for local database editions.
- `coverThumbnailUrl` is upgraded to `https://` when possible and used for picker preview only; edition covers continue to persist through the existing Cloudinary upload flow without hotlinking external URLs or changing database schema.
- When saving a confirmed edition, `metadataSource` records `GOOGLE_BOOKS`, `OPEN_LIBRARY`, or `MANUAL`.
- `CopyBarcode` remains the sole identifier for physical copies (`BookCopy`); ISBN is used only to look up or suggest edition metadata.

## Acceptance Criteria
1. Given a valid ISBN-10 or ISBN-13 (with or without hyphens/spaces), when `GET /api/editions/isbn-lookup/{isbn}` is called, then backend queries Google Books first and falls back to Open Library on miss or error.
2. Given an invalid ISBN or failed checksum, when `GET /api/editions/isbn-lookup/{isbn}` is called, then backend returns `400 Bad Request`.
3. Given both upstream providers fail, when `GET /api/editions/isbn-lookup/{isbn}` is called, then backend returns `200 OK` with `providerUnavailable: true`, empty `candidates`, and does not cache the failure.
4. Given a successful lookup, when the same ISBN is queried again within 15 minutes, then backend serves the cached response without calling upstream providers.
5. On `/catalog/titles/:titleId` (and `/catalog/editions/:editionId`), `EditionEditorDialog` lets staff look up an ISBN, shows a non-blocking notice for existing local editions sharing that ISBN, requires explicit click to apply a suggestion, reminds staff to verify edition details before saving, sends `metadataSource`, and preserves manual entry on failure.
6. On `/stock-receipts`, staff can open the inline ISBN lookup and registration modal (or trigger it automatically when quick-searching an ISBN with 0 or multiple local matches), add a matching local edition in one click, or pick an existing title / create a new title from an external candidate, persist the confirmed edition, and automatically append the line to the receipt.
7. On `/pos` (Buyback tab only), scanning or entering an ISBN queries local editions and external candidates in parallel, displays multiple local editions for disambiguation when needed, allows all roles to prefill the evaluator from an external candidate (opening manual fields if VND cover price is missing), and offers inline catalog registration only for roles with `Editions.CreateEdition`.

## Non-functional Requirements
- External HTTP requests use server-configured timeouts (default 8 seconds, valid range 1 to 30 seconds).
- `HttpClient` logging redacts headers and does not emit raw query strings containing API keys.
- In-memory caching reduces repeated upstream calls and quota usage.
- Frontend UI preserves responsive behavior at `390px`, `768px`, and `1440px`, accessible labels, keyboard navigation, and live error/status announcements.

## Open Questions
None blocking implementation.
Setting UI updates for `/settings/integrations` are intentionally out of scope for this slice.
