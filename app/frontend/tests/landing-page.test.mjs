import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = (...parts) => path.join(frontendRoot, 'src', ...parts)
const read = (...parts) => readFileSync(src(...parts), 'utf8')
const landingDir = src('features', 'landing')

function landingSources() {
  const files = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else files.push([entry.name, readFileSync(full, 'utf8')])
    }
  }
  walk(landingDir)
  return files
}

test('WEB-001: "/" renders the lazily loaded landing page instead of redirecting to login', () => {
  const routes = read('routes', 'AppRoutes.tsx')
  assert.doesNotMatch(routes, /path="\/" element=\{<Navigate replace to="\/login" \/>\}/)
  assert.match(routes, /lazy\(\(\) => import\('@\/features\/landing\/pages\/LandingPage'\)\)/)
  assert.match(routes, /path="\/" element=\{<Suspense[^>]*><LandingPage \/><\/Suspense>\}/)
})

test('WEB-001: landing feature owns its page, sections and styles', () => {
  for (const parts of [
    ['pages', 'LandingPage.tsx'],
    ['components', 'LandingAction.tsx'],
    ['components', 'CounterStage.tsx'],
    ['components', 'RentalSlip.tsx'],
    ['components', 'CounterDay.tsx'],
    ['components', 'GradePicker.tsx'],
    ['components', 'Barcode.tsx'],
    ['landing.css'],
  ]) {
    assert.ok(existsSync(path.join(landingDir, ...parts)), `missing src/features/landing/${parts.join('/')}`)
  }
  const page = read('features', 'landing', 'pages', 'LandingPage.tsx')
  for (const id of ['id="o-quay"', 'id="thue-mua"']) assert.match(page, new RegExp(id))
  for (const removed of ['id="thanh-vien"', 'id="trong-kho"', 'CatalogDrawer']) assert.doesNotMatch(page, new RegExp(removed), `${removed} was dropped from the landing`)
  assert.match(page, /<footer\s+className="[^"]*lp-closing/)
  assert.match(page, /export default function LandingPage/)
})

test('WEB-001: primary action signs staff in, or opens the workspace when a session exists', () => {
  const action = read('features', 'landing', 'components', 'LandingAction.tsx')
  assert.match(action, /useAuth\(\)/)
  assert.match(action, /to=\{session \? workspacePaths\.overview : '\/login'\}/)
  assert.match(action, /'Vào hệ thống'/)
  assert.match(action, /'Đăng nhập'/)
})

test('WEB-001: rental slip carries a drawn CopyBarcode, a tear-off stub and the daily fee', () => {
  const slip = read('features', 'landing', 'components', 'RentalSlip.tsx')
  assert.match(slip, /<Barcode /)
  assert.match(slip, /Phí thuê/)
  assert.match(slip, /data-motion="slip-stub"/)
})

test('WEB-001: grades explain condition on hover and keyboard focus', () => {
  const grades = read('features', 'landing', 'components', 'GradePicker.tsx')
  assert.match(grades, /onMouseEnter/)
  assert.match(grades, /onFocus/)
  assert.match(grades, /aria-pressed/)
  assert.match(grades, /aria-live="polite"/)
})

test('WEB-001-S02: the stage keeps the SVG poster and lazy-loads the 3D robot only where WebGL works', () => {
  const stage = read('features', 'landing', 'components', 'CounterStage.tsx')
  assert.match(stage, /data-scene-slot/)
  assert.match(stage, /role="img"/)
  assert.match(stage, /lazy\(\(\) => import\('@\/features\/landing\/components\/robot\/RobotScene'\)\)/)
  assert.match(stage, /getContext\('webgl2'\)/)
  assert.match(stage, /IntersectionObserver/)
  assert.doesNotMatch(stage, /from '@react-three|from 'three'/, 'three.js must stay out of the stage module')
})

test('WEB-001-S02: robot scene renders on demand, caps dpr, tracks the pointer with damping and honours reduced motion', () => {
  const scene = read('features', 'landing', 'components', 'robot', 'RobotScene.tsx')
  assert.match(scene, /frameloop=\{active \? 'demand' : 'never'\}/)
  assert.match(scene, /dpr=\{\[1, 2\]\}/)
  assert.match(scene, /MathUtils\.damp/)
  assert.match(scene, /prefers-reduced-motion: reduce/)
  assert.match(scene, /data-robot-look/)
  assert.match(scene, /MAX_YAW = THREE\.MathUtils\.degToRad\(40\)/)
  assert.match(scene, /MAX_PITCH = THREE\.MathUtils\.degToRad\(20\)/)
  assert.doesNotMatch(scene, /@react-three\/drei|useGLTF|\.glb/, 'robot is built from primitives, no external model')
  const action = read('features', 'landing', 'components', 'LandingAction.tsx')
  assert.match(action, /data-robot-look/)
})

test('WEB-001: landing uses the portal theme only (slate + indigo, no raw colours, no emoji, reduced motion respected)', () => {
  for (const [name, source] of landingSources()) {
    // robot.palette.ts is the one place 3D materials get Tailwind slate/indigo values as hex.
    if (name !== 'robot.palette.ts') assert.doesNotMatch(source, /#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i, `${name} uses a raw colour instead of the Tailwind theme`)
    assert.doesNotMatch(source, /\b(?:bg|text|border|fill|stroke|ring|from|to)-(?:amber|orange|red|rose|emerald|green|teal|sky|blue|violet|purple|fuchsia|pink|yellow|lime|cyan|stone|zinc|neutral|gray)-\d/, `${name} uses a colour outside slate + indigo`)
    assert.doesNotMatch(source, /violet|purple|backdrop-filter|backdrop-blur/i, `${name} breaks the colour guardrail`)
    assert.doesNotMatch(source, /(?![©®™])\p{Extended_Pictographic}/u, `${name} contains an emoji`)
  }
  const page = read('features', 'landing', 'pages', 'LandingPage.tsx')
  assert.match(page, /<Logo /)
  assert.doesNotMatch(page, /h-\[?100svh|h-screen\b/, 'hero must not lock its height to the viewport')
  const css = read('features', 'landing', 'landing.css')
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/)
  assert.doesNotMatch(css, /text-transform:\s*uppercase/)
})

test('WEB-001: section headings open with a large indigo initial while staying one readable heading', () => {
  const heading = read('features', 'landing', 'components', 'SectionHeading.tsx')
  assert.match(heading, /aria-label=\{title\}/)
  assert.match(heading, /aria-hidden="true"/)
  assert.match(heading, /text-indigo-600/)
  assert.match(heading, /normalize\('NFC'\)/)
  const page = read('features', 'landing', 'pages', 'LandingPage.tsx')
  for (const title of ['Giao dịch tại quầy', 'Cho thuê và thu mua sách', 'Bắt đầu ca làm việc']) {
    assert.match(page, new RegExp(`<SectionHeading[^>]*title="${title}"`))
  }
  assert.doesNotMatch(page, /<h2 /, 'section titles go through SectionHeading')
})

test('WEB-001: layout pass adds photo-led sections with varied structures and no image captions', () => {
  const page = read('features', 'landing', 'pages', 'LandingPage.tsx')
  for (const id of ['id="ban-thue-thu-mua"', 'id="ai-dung"']) assert.match(page, new RegExp(id))
  assert.match(page, /title="Phân quyền theo vai trò"/)
  for (const role of ['Thu ngân', 'Quản lý kho', 'Admin']) assert.match(page, new RegExp(role))
  assert.match(page, /Ảnh minh hoạ từ Unsplash/)
  assert.doesNotMatch(page, /<figcaption/)
  const photo = read('features', 'landing', 'components', 'Photo.tsx')
  assert.match(photo, /srcSet=/)
  assert.match(photo, /loading=\{eager \? 'eager' : 'lazy'\}/)
  assert.match(photo, /alt=\{alt\}/)
})

test('WEB-001-S03: page motion runs through GSAP with a reduced-motion gate and no scroll-jacking', () => {
  const motion = read('features', 'landing', 'landing.motion.ts')
  assert.match(motion, /useGSAP\(/)
  assert.match(motion, /prefers-reduced-motion: no-preference/)
  assert.match(motion, /ScrollTrigger/)
  assert.match(motion, /SplitText/)
  for (const hook of ['hero-title', 'counter-step', 'scan-beam', 'deposit-stamp', 'slip-stub']) {
    assert.match(motion, new RegExp(`data-motion="${hook}"|\\[data-motion=${hook}\\]|${hook}`))
  }
  for (const [name, source] of landingSources()) {
    assert.doesNotMatch(source, /ScrollSmoother|scroll-snap|bounce|elastic/i, `${name} uses scroll-jacking or bouncy easing`)
  }
  const page = read('features', 'landing', 'pages', 'LandingPage.tsx')
  assert.match(page, /useLandingMotion\(/)
})

test('WEB-001-S03: Mira greets on arrival and gets shy when her head is petted', () => {
  const scene = read('features', 'landing', 'components', 'robot', 'RobotScene.tsx')
  assert.match(scene, /onPet/)
  assert.match(scene, /shyUntil/)
  assert.match(scene, /wave/)
  const stage = read('features', 'landing', 'components', 'CounterStage.tsx')
  assert.match(stage, /Xin chào quý khách/)
  assert.match(stage, /data-motion="heart"|hearts/)
})

test('WEB-001: copy introduces Mây Portal features in full sentences, without clipped step chips', () => {
  const page = read('features', 'landing', 'pages', 'LandingPage.tsx')
  assert.match(page, /Mây Portal mang đến một giải pháp trọn vẹn để quản lý nhà sách/)
  assert.match(page, /Mỗi giao dịch tại quầy đi qua ba bước/)
  for (const slop of ['So với máy', 'Quét từng cuốn', 'Thiếu hay thừa đều hiện ra ngay', 'Vậy là xong một lượt', 'Phần tính tiền đã có hệ thống lo']) {
    assert.doesNotMatch(page, new RegExp(slop), `"${slop}" should be gone`)
  }
  assert.doesNotMatch(page, /steps: \[/, 'warehouse step chips are removed')
  const day = read('features', 'landing', 'components', 'CounterDay.tsx')
  assert.match(day, /Quét mã sách/)
  assert.match(day, /ca thu ngân/)
})

test('WEB-001-S04: desktop landing is a book of full-screen pages that turn right to left; phones keep scrolling', () => {
  const book = read('features', 'landing', 'components', 'Book.tsx')
  assert.match(book, /\(min-width: 1024px\)/)
  assert.match(book, /useSyncExternalStore/)
  assert.match(book, /transformOrigin: 'left center'/, 'leaves hinge on the left so the right side lifts and turns to the left')
  assert.match(book, /rotationY: -180 \* p/, 'forward turns travel right to left')
  assert.match(book, /rotationZ: LEAD_TILT/, 'the bottom corner leads the turn')
  assert.match(book, /useLayoutEffect\(/, 'transforms are cleared only after React hides the old leaf (no flash)')
  assert.match(book, /back\[turn\.moving\]/, 'the paper back shows in the second half of a turn')
  assert.doesNotMatch(book, /spine|gáy/i, 'no book spine is drawn')
  for (const control of ["'wheel'", "'keydown'", 'ArrowRight', 'ArrowLeft', 'onPointerDown']) assert.match(book, new RegExp(control))
  assert.match(book, /aria-live="polite"/)
  assert.match(book, /inert=/)
  assert.match(book, /history\.replaceState/)
  assert.match(book, /prefers-reduced-motion: reduce/)
  const page = read('features', 'landing', 'pages', 'LandingPage.tsx')
  assert.match(page, /<BookProvider/)
  assert.match(page, /<BookPages>/)
  assert.match(page, /<BookLink\s/)
  const motion = read('features', 'landing', 'landing.motion.ts')
  assert.match(motion, /activeId/, 'page moments replay when a page is turned to')
  const stage = read('features', 'landing', 'components', 'CounterStage.tsx')
  assert.match(stage, /useBook\(\)/, 'Mira pauses when her page is not open')
})

test('WEB-001: closing page is a full-screen photograph with parallax (pointer in the book, scroll on phones)', () => {
  const page = read('features', 'landing', 'pages', 'LandingPage.tsx')
  assert.match(page, /<footer\s+className="[^"]*lp-closing[^"]*min-h-svh[^"]*lg:flex-1/)
  assert.match(page, /data-motion="closing-photo"/)
  assert.match(page, /data-motion="closing-card"/)
  const motion = read('features', 'landing', 'landing.motion.ts')
  assert.match(motion, /activeId === 'bat-dau'/)
  assert.match(motion, /quickTo/)
  assert.match(motion, /'pointermove'/)
  assert.match(motion, /closing-photo[\s\S]*scrub/)
})

test('WEB-001: hero carries a realistic drifting mist along its bottom edge (WebGL, gated, with fallback)', () => {
  const mist = read('features', 'landing', 'components', 'MistLayer.tsx')
  assert.match(mist, /float fbm\(/, 'fractal noise drives the cloud shapes')
  assert.match(mist, /getContext\('webgl'/)
  assert.match(mist, /prefers-reduced-motion: reduce/)
  assert.match(mist, /visibilitychange/)
  assert.match(mist, /pointer-events-none/)
  assert.match(mist, /bg-linear-to-t/, 'a static gradient stands in without WebGL')
  assert.doesNotMatch(mist, /from 'three'|@react-three/, 'no 3D library for a 2D shader')
  const page = read('features', 'landing', 'pages', 'LandingPage.tsx')
  assert.match(page, /<MistLayer \/>/)
  assert.match(page, /<MistLayer position="top" \/>/)
})

test('WEB-001: header turns see-through over the hero so the top mist is not cut by a white bar', () => {
  const page = read('features', 'landing', 'pages', 'LandingPage.tsx')
  assert.match(page, /function LandingHeader/)
  assert.match(page, /overHero \? 'border-transparent bg-transparent'/)
  assert.match(page, /<LandingHeader>/)
  assert.match(page, /id="gioi-thieu"/)
  assert.match(page, /lg:-mt-16[^"]*" id="gioi-thieu"/)
})
