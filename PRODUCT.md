# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Store staff at a single physical bookstore, working at the counter or in the stockroom. Customers are business records, never system users.

- **Cashier / Thu ngân (`CASHIER`)**: runs the counter during a cash shift. Sells, rents, extends, accepts returns, buys used books from customers, takes payment (cash, VietQR) and is accountable for the till. Works fast, with a barcode scanner in hand and a customer waiting.
- **Inventory / Quản lý kho (`INVENTORY_MANAGER`)**: maintains the catalog (series → title/volume → edition → physical copy), receives stock from suppliers, issues and prints `CopyBarcode` labels, runs stock counts, raises adjustment requests.
- **Admin / Quản trị viên (`ADMIN`)**: runs the store. Manages accounts, permissions, business configuration, staff, shift attendance and pay, reports, and is the only approver for sensitive exceptions (price changes, stock/cash variances, reversals, locked-data edits).

Exactly three roles; there is no fourth "manager" role. Permissions per action are configurable by Admin (ADR-007).

## Product Purpose

Mây Portal lets one physical bookstore track every individual physical book copy, every counter transaction and every staff member's responsibility in one system, instead of loose notes and memory. Success: staff finish all store work in one system, and Admin can reconcile book ↔ money ↔ who did it without a customer-facing interface.

## Positioning

Identity is per physical copy, not per ISBN. Each copy carries an internal unique `CopyBarcode`; ISBN only identifies an edition and is optional. Every sale, rental, return and stock count scans the `CopyBarcode`, so the lifecycle, price, grade and condition of each individual book is traceable, and every money movement traces back to a document, a staff member and a cash shift.

## Operating Context

- Everything happens in person at the counter; customers never log in. Customers receive one-way notifications via Zalo.
- Primary devices: desktop/laptop at the counter with a barcode scanner (Barcode ISBN EAN-13 and `CopyBarcode`) and a label printer; tablets for stock counting in the stockroom.
- Workflows: POS sale, rental with deposit and return settlement, rental extension, used-book buy-in with A/B/C/D grading, supplier receiving, stock count with copy locking, cash shift open/close, shift attendance, approval queue.
- Must keep working at the counter when external integrations (VietQR, Zalo, Google Books/Open Library) are temporarily down.
- The only unauthenticated surfaces are staff-facing: sign-in/password flows and an internal welcome/entry page that introduces Mây Portal to staff before they sign in. Nothing public-facing for customers.

## Capabilities and Constraints

- Book hierarchy: Bộ sách (series) → Đầu sách/tập (title/volume) → Ấn bản (edition: optional ISBN, publisher, year, reprint, format, cover price, cover image) → Bản sách (physical copy: unique `CopyBarcode`, grade, condition, cost, selling price, rental rate).
- Copies are available for both Sale and Rental by default; inventory staff may restrict a copy to Sale-only or Rental-only.
- Rental deposit (`Tiền cọc`) = 100% of the copies' actual selling price (`Giá bán thực tế`), never the cover price (`Giá bìa`). Rental fees are computed by rate × actual duration and settled on return.
- Membership tiers Thường / Bạc / Vàng are computed automatically from valid cumulative spending; there are no points, wallets or prepaid cards.
- Finalized financial data is immutable; corrections are reversals, never deletes. All approvals record requester, approver, before/after, reason and time.
- Out of scope: any customer login or self-service, online reservation/purchase/delivery, multi-branch, multi-tenant SaaS, stationery/F&B, automated tax filing.
- Undecided: quantitative targets (transaction speed, variance, uptime) are open in `OQ-014`; some auth and buy-in limits are open policy in `docs/OPEN_QUESTIONS.md`.
- Terminology is canonical Vietnamese per `docs/product/GLOSSARY.md` (Đầu sách, Ấn bản, Bản sách, CopyBarcode, Giá bìa, Giá bán thực tế, Tiền cọc, Phí thuê, Ca thu ngân, Giao dịch đảo…).

## Brand Commitments

- Official name everywhere in UI: **Mây Portal**. "Cloud Bookstore" is only the repository's technical name; the `brand.name` value "Nhà Sách Mây" in `src/lib/brand.ts` is pending alignment to this decision.
- UI language is Vietnamese (`lang="vi"`).
- Existing assets: logo mark at `app/frontend/src/assets/images/Logo.svg`; store name "Nhà Sách Cơ sở 01", address Thủ Đức, tagline "Kết nối ước nguyện" (in `src/lib/brand.ts`).

## Evidence on Hand

- Product docs: `docs/product/` (vision, scope, roles, glossary), `docs/FEATURE.md`, `docs/requirements/`, decision records in `docs/decisions/`.
- Seed data: `app/backend/src/Data/data.json`.
- No real store photography, customer testimonials, usage metrics or press exist in the repo. Do not fabricate any of these; the login screen currently uses an Unsplash stock photo.

## Product Principles

1. **The physical copy is the unit of truth.** Every screen that touches a book in a transaction resolves to a `CopyBarcode`, never an ISBN.
2. **Money must trace back.** Every amount links to a document, a staff member and a shift; mistakes are reversed, not erased.
3. **Speed at the counter beats decoration.** A customer is waiting; scanning, totals and payment state must be readable at a glance.
4. **Exceptions go up, not around.** Anything outside the standard rule becomes an Admin approval request, visibly.
5. **Degrade, don't stop.** When an integration fails, staff can continue manually.

## Accessibility & Inclusion

No formal standard has been set. Working assumption: WCAG 2.2 AA contrast and full keyboard operation (scanner input behaves as keyboard), touch targets of at least 44px for tablet use in the stockroom, and respect for `prefers-reduced-motion` (already honored in the codebase).
