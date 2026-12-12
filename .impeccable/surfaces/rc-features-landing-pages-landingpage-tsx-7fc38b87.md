---
version: 1
slug: "rc-features-landing-pages-landingpage-tsx-7fc38b87"
primary_target: "app/frontend/src/features/landing/pages/LandingPage.tsx"
related_targets: []
---

# Surface brief: Landing `/` (WEB-001)

- **Mode:** Persuade, quiet register. Primary action: Đăng nhập (signed-in staff: "Vào hệ thống" → dashboard).
- **Audience:** store staff on counter PCs and stockroom tablets; thesis jury on a classroom projector.
- **Visual authority:** inherits the portal's DESIGN.md ("The Quiet Counter"). The earlier own-world direction ("Quầy sách lúc lên đèn") was rejected by the user on 2026-12-12 as off-theme and too colourful.
- **Copy:** plain everyday Vietnamese, light on business rules. No tier thresholds or fee numbers. No testimonials, no metrics.
- **Scope of slice S01:** page structure, copy, static 3D placeholder (SVG still of the robot at the counter, later the no-WebGL fallback). No R3F robot, no GSAP yet; CSS hero entrance and hover states only.
- **Untouched:** login and portal screens, DESIGN.md.
- **Open:** robot built in R3F in the same white/slate + indigo palette (S02); restrained GSAP motion (S03).

## Direction contract

- **THESIS:** The front door of the same quiet portal staff already use; refuses both a separate marketing world and the generic SaaS hero with icon-card rows.
- **OWN-WORLD:** White and slate-50 grounds, slate-900 text, slate-200 hairlines, indigo-600 as the only accent (indigo-50 washes); Plus Jakarta Sans; 12–16px corners; shadow-2xs hairlines; portal Logo mark; white robot with indigo eyes; white rental slip with indigo stamp; index cards in a slate drawer.
- **STORY:** Staff recognise their portal, see in a glance what renting, buying and membership look like, and sign in.
- **FIRST VIEWPORT:** White hero, at least one screen tall but never locked to it. Left cols 1–5: h1, one sentence, Đăng nhập + Xem cách thuê sách, store line. Right cols 6–12: slate-50 rounded stage with the robot behind the counter (placeholder still now).
- **FORM:** seed: none (pinned) — "Landing phải dùng chung hệ thống của portal trong DESIGN.md"; "robot trong hero thành thân trắng/xám slate với mắt phát sáng indigo".
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
