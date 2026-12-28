---
name: Mây Portal
description: Internal counter and stockroom system for a single physical bookstore.
colors:
  counter-indigo: "#4f46e5"
  counter-indigo-deep: "#4338ca"
  counter-indigo-press: "#3730a3"
  counter-indigo-wash: "#eef2ff"
  ink: "#0f172a"
  ink-body: "#1e293b"
  ink-muted: "#475569"
  ink-faint: "#64748b"
  rule: "#e2e8f0"
  rule-soft: "#f1f5f9"
  canvas: "#f8fafc"
  surface: "#ffffff"
  surface-subtle: "#f1f5f9"
  ledger-green: "#059669"
  ledger-green-wash: "#ecfdf5"
  caution-amber: "#d97706"
  caution-amber-wash: "#fffbeb"
  void-rose: "#e11d48"
  void-rose-wash: "#fff1f2"
  note-sky: "#0369a1"
  note-sky-wash: "#f0f9ff"
typography:
  page-title:
    fontFamily: "Plus Jakarta Sans, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.33
    letterSpacing: "-0.025em"
  stat-value:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.33
    letterSpacing: "-0.025em"
  card-title:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
    lineHeight: 1.43
    letterSpacing: "-0.01em"
  input:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.33
    letterSpacing: "-0.01em"
  label:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: "-0.01em"
  code:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.33
    letterSpacing: "0em"
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  2xl: "20px"
  full: "9999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
components:
  button-primary:
    backgroundColor: "{colors.counter-indigo}"
    textColor: "{colors.surface}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "8px 14px"
  button-primary-hover:
    backgroundColor: "{colors.counter-indigo-deep}"
  button-primary-active:
    backgroundColor: "{colors.counter-indigo-press}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-body}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "8px 14px"
  button-secondary-hover:
    backgroundColor: "{colors.canvas}"
  button-danger:
    backgroundColor: "{colors.void-rose}"
    textColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "8px 14px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.xl}"
    padding: "20px"
  input-outlined:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.input}"
    rounded: "{rounded.lg}"
    padding: "8px 14px"
    height: "44px"
  badge:
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "2px 8px"
  badge-brand:
    backgroundColor: "{colors.counter-indigo-wash}"
    textColor: "{colors.counter-indigo-deep}"
  nav-item:
    textColor: "{colors.ink-muted}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "10px 12px"
  nav-item-active:
    backgroundColor: "{colors.counter-indigo-wash}"
    textColor: "{colors.counter-indigo-deep}"
  header:
    backgroundColor: "{colors.surface}"
    height: "64px"
    padding: "0 24px"
---

# Design System: Mây Portal

## Overview

**Creative North Star: "The Quiet Counter"**

Mây Portal is the surface a cashier looks at while a customer waits and a scanner beeps. The interface stays quiet so the transaction can be loud: neutral slate paper, hairline rules, and a single indigo voice reserved for what the staff member should do next. Nothing decorates; everything either informs a decision or gets out of the way.

Density is a feature, not a compromise. Staff work all shift long on desktop counters and stockroom tablets, so screens pack tables, totals, barcodes and statuses tightly, held together by consistent 12px corners and 1px rules rather than shadows and color blocks. Status color (green for settled, amber for pending, rose for void or error, sky for notes) appears only where a state needs to be read at a glance.

Rejected outright: purple or neon gradients and glow, glassmorphism and decorative backdrop blur, emoji in place of icons or inside labels, and text too small to read at a counter or on a tablet.

**Key Characteristics:**
- One accent (Counter Indigo) for primary action, focus and the active nav item.
- Flat, rule-defined surfaces; shadow only for floating layers.
- Compact type built around 12px body and 11px labels, never smaller.
- Monospace for every code a human might read aloud or scan: `CopyBarcode`, ISBN, document numbers.
- Calm motion: color transitions of 150–300ms, all disabled under `prefers-reduced-motion`.

## Colors

A cool slate neutral field with one disciplined indigo accent and four semantic status hues, all taken from the Tailwind default palette.

### Primary
- **Counter Indigo** (#4f46e5): primary buttons, focus rings (2px, offset 2px), active underline on fields, selected states.
- **Counter Indigo Deep** (#4338ca): primary hover, active nav text, brand badge text, logo wordmark.
- **Counter Indigo Press** (#3730a3): primary pressed state.
- **Counter Indigo Wash** (#eef2ff): active nav background, brand badge fill, info banner fill.

### Neutral
- **Ink** (#0f172a): headings, card titles, input values.
- **Ink Body** (#1e293b): default body text on the canvas.
- **Ink Muted** (#475569): secondary labels, nav items, icons at rest.
- **Ink Faint** (#64748b): subtitles, hints, placeholder-adjacent meta.
- **Rule** (#e2e8f0): card and input borders, dividers, header bottom border.
- **Rule Soft** (#f1f5f9): inner dividers such as card footers.
- **Canvas** (#f8fafc): app background.
- **Surface** (#ffffff): cards, header, sidebar, inputs.
- **Surface Subtle** (#f1f5f9): locked inputs, hover fills, info panels.

### Status
- **Ledger Green** (#059669) on **#ecfdf5**: paid, settled, available, success.
- **Caution Amber** (#d97706) on **#fffbeb**: pending approval, low stock, warnings.
- **Void Rose** (#e11d48) on **#fff1f2**: errors, destructive actions, reversals, sign-out.
- **Note Sky** (#0369a1) on **#f0f9ff**: neutral information badges.

### Named Rules
**The One Voice Rule.** Indigo means "act here" or "you are here". It is never used for decoration, illustration or large fills.

**The Status Earns Color Rule.** A hue other than slate or indigo must map to a state (settled, pending, void, note). If it does not encode state, it is slate.

## Typography

**Sans:** Plus Jakarta Sans (Google Fonts, weights 300–800), falling back to system-ui. Slightly tightened tracking (−0.01em) across the app gives it a compact, ledger-like rhythm.
**Mono:** the platform monospace stack (ui-monospace, SFMono-Regular, Menlo, Consolas) for codes and barcodes.

### Hierarchy
- **Page title** (700, 24px from `sm`, 20px below, line-height 1.33, tracking −0.025em): one per screen, in the page header.
- **Stat value** (700, 24px from `sm`, 20px below): numbers on summary tiles.
- **Card title** (700, 14px): card and panel headings.
- **Input** (400, 15px): values typed or scanned into fields, larger than body so scans are verifiable.
- **Body** (500, 12px, line-height 1.33): default UI text, table cells, buttons, nav.
- **Label** (500, 11px): field meta, badges, stat labels, timestamps.
- **Code** (mono, 12px): `CopyBarcode`, ISBN, invoice and document numbers.

### Named Rules
**The Readable Counter Rule.** 11px is the floor. Text at 9–10px (still present in some badges and stat descriptions) is drift to be raised to 11px when those files are touched.

## Layout

- App shell: fixed-width sidebar on the left (static from `lg`, 1024px; off-canvas drawer with a slate scrim below), sticky 64px header with breadcrumbs, scrolling main area.
- Main padding: 16px on mobile, 24px from `sm` (640px); 24px vertical.
- Page header: title and subtitle on the left, primary action on the right; stacks vertically below `sm`; 24px below it before content.
- Spacing follows Tailwind's 4px scale; cards use 20px padding by default (16px compact, 24px roomy), gaps of 12–16px between cards.
- Dialogs and forms are constrained to `max-w-md` (448px) to `max-w-xl` (576px).
- Touch targets in chrome (menu toggle, bell, profile link) are at least 44px.

## Elevation & Depth

Flat, rule-defined surfaces. Separation comes from 1px Rule borders and the Canvas/Surface tonal step, not from shadow.

**Shadow Vocabulary:**
- `shadow-2xs` (`0 1px rgb(0 0 0 / 0.05)`): resting cards, secondary and filled buttons. A hairline, not a lift.
- `shadow-xs` (`0 1px 2px 0 rgb(0 0 0 / 0.05)`): hover on stat cards, active nav item.
- `shadow-xl` (`0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)`): modals, popovers, select menus. Floating layers only.

### Named Rules
**The Floating-Only Shadow Rule.** A visible shadow means the element floats above the page (dialog, popover, dropdown). Content that sits in the page uses a border.

**The No Glass Rule.** Blur is functional only: the header's light backdrop blur behind sticky content and the mobile scrim. Never use frosted panels as decoration.

## Shapes

- Controls and cards share one family of soft corners: 12px (`rounded-xl`) for buttons, inputs, nav items and banners; 16px (`rounded-2xl`) for cards and stat tiles; 8px for small icon buttons and sub-nav items.
- Pills (`rounded-full`) only for badges, avatars and status dots.
- Borders are 1px Rule (#e2e8f0), sometimes at 80% opacity on cards.
- Icons: line icons (lucide-react and in-house `Icons.tsx`) at 15–19px, inheriting text color.

## Components

### Buttons
Compact and quiet; one primary per area.
- **Shape:** 12px corners; `md` size 8px × 14px padding, 12px semibold text; `lg` 10px × 16px, 14px; `xs` uses 8px corners.
- **Primary:** Counter Indigo fill, white text; hover Deep, pressed Press; disabled lightens to indigo-300.
- **Secondary (default):** white fill, Rule border, Ink Body text; hover Canvas.
- **Outline / Ghost:** indigo-200 border with Deep text / no border with Muted text, both on transparent.
- **Danger / Success:** Void Rose / Ledger Green fills for destructive or settling actions.
- **States:** 2px Counter Indigo focus ring with 2px offset; `loading` swaps the icon for a spinner and disables; transitions are color-only and removed under reduced motion.

### Cards
White Surface, 16px corners, 1px Rule border at 80%, hairline shadow. Optional header row (14px bold title, 12px Faint subtitle, badge, right-aligned action) and a footer separated by a Rule Soft line.

### Stat Cards
Same shell with 16px padding: 11px Muted label, 20–24px bold value colored by state (default Ink, or green/amber/rose/indigo), optional description line.

### Inputs
- **Outlined:** 44px minimum height, white fill, Rule border, 12px corners, 15px value text; focus turns the border Counter Indigo with a 3px indigo ring at 15%; invalid turns it rose; locked (read-only or disabled) uses Canvas fill and Muted text.
- **Underline:** bottom rule only; focus thickens it to indigo. Used on auth screens.
- Label sits above (13px semibold for outlined, 12px for underline); hint below at 12px, rose when invalid.

### Badges
Pill, 1px tinted border, wash fill with the matching deep text (success, warning, danger, info, brand, neutral, orange). Optional 6px status dot that may pulse for live states.

### Navigation
- **Sidebar:** white, logo and store card at top, an uppercase "Không gian làm việc" section label, then nav items: 12px medium text, 19px icon, 12px corners, 10px × 12px padding. Active item gets Indigo Wash fill, Deep text and the `shadow-xs` hairline. Collapsible to icon-only; the HR group expands into a left-ruled sub-list. Sign-out sits at the bottom in rose.
- **Header:** 64px sticky white bar with a bottom Rule, breadcrumbs on the left, notification bell and profile link (avatar, name, role) on the right.

### Signature: Barcode Label
`CopyBarcode` labels are rendered and printed from the app (A4 portrait print layout, 12mm margins, chrome hidden via `print:hidden`). Codes are always monospace.

## Do's and Don'ts

### Do:
- **Do** reserve Counter Indigo (#4f46e5) for the primary action, focus and the current location.
- **Do** separate content with 1px Rule (#e2e8f0) borders and the Canvas (#f8fafc) / Surface (#ffffff) step.
- **Do** set `CopyBarcode`, ISBN and document numbers in monospace.
- **Do** keep 11px as the smallest text size and 44px as the smallest touch target for chrome and inputs.
- **Do** map every non-neutral color to a state: green settled, amber pending, rose void/error, sky note.
- **Do** keep transitions on color, border and shadow only, 150–300ms, disabled under `prefers-reduced-motion`.

### Don't:
- **Don't** use purple or neon gradients, glow effects or gradient text.
- **Don't** use glassmorphism or decorative backdrop blur.
- **Don't** use emoji in labels, buttons, empty states or anywhere icons belong.
- **Don't** set text at 9–10px.
- **Don't** put visible shadows on in-page content; `shadow-xl` is for dialogs, popovers and menus only.
- **Don't** introduce a second accent hue for branding or decoration.
