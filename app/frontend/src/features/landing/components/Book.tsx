import {
  Children,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import gsap from 'gsap'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/cn'
import { BookContext, useBook, type BookPage, type BookState } from '@/features/landing/book.context'

/**
 * The landing as a book (WEB-001-S04). On wide screens every section is one full-screen page.
 * Turning forward, the page swings over its left edge: the right side lifts, the bottom-right
 * corner leading, and the leaf travels right to left, showing its paper back in the second half.
 * Turning back plays the same path in reverse. Phones keep the ordinary vertical scroll.
 */

const BOOK_QUERY = '(min-width: 1024px)'
const REDUCED_QUERY = '(prefers-reduced-motion: reduce)'
const FLIP_SECONDS = 1.05
const WHEEL_THRESHOLD = 80
const DRAG_COMMIT = 0.35
/** How far the leaf tilts mid-turn so the bottom corner leads (degrees). */
const LEAD_TILT = -7

function useMedia(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', notify)
      return () => list.removeEventListener('change', notify)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

type Flip = { from: number; to: number }

/** Per-page DOM: the leaf that turns, its scroller, and the overlays that light it. */
type Leaves = {
  leaf: (HTMLDivElement | null)[]
  scroller: (HTMLDivElement | null)[]
  shade: (HTMLDivElement | null)[]
  back: (HTMLDivElement | null)[]
}

type Engine = {
  bind: (kind: keyof Leaves, index: number) => (node: HTMLDivElement | null) => void
  flip: Flip | null
  startDrag: () => boolean
  dragTo: (progress: number) => void
  endDrag: (progress: number) => void
}

const EngineContext = createContext<Engine | null>(null)

function initialIndex(pages: BookPage[]) {
  const hash = window.location.hash.slice(1)
  const index = pages.findIndex((page) => page.id === hash)
  return index < 0 ? 0 : index
}

/** A turn in progress: which leaf moves, which one waits underneath. */
type Turn = { moving: number; resting: number }

export function BookProvider({ pages, children }: { pages: BookPage[]; children: ReactNode }) {
  const bookMode = useMedia(BOOK_QUERY)
  const reduced = useMedia(REDUCED_QUERY)
  const [active, setActive] = useState(() => initialIndex(pages))
  const [flip, setFlip] = useState<Flip | null>(null)
  const busy = useRef(false)
  const els = useRef<Leaves>({ leaf: [], scroller: [], shade: [], back: [] })
  const activeRef = useRef(active)
  const drag = useRef<{ turn: Turn; to: number } | null>(null)

  /**
   * Poses a turn at progress p: 0 = the moving leaf lies flat, 1 = it has turned fully to the left.
   * The leaf darkens as it tilts away, shows its paper back past halfway, and the page beneath
   * comes out of its shadow.
   */
  const pose = useCallback((turn: Turn, p: number) => {
    const { leaf, shade, back } = els.current
    const lift = Math.sin(p * Math.PI)
    gsap.set(leaf[turn.moving], { rotationY: -180 * p, rotationZ: LEAD_TILT * lift })
    gsap.set(back[turn.moving], { opacity: p > 0.5 ? 1 : 0 })
    gsap.set(shade[turn.moving], { opacity: p > 0.5 ? 0.12 * lift : 0.3 * lift })
    gsap.set(shade[turn.resting], { opacity: 0.4 * (1 - p) })
  }, [])

  /** Stacks the two leaves of a turn: the moving one on top, hinged on its left edge. */
  const prepare = useCallback(
    (from: number, to: number): Turn => {
      const forward = to > from
      const turn = { moving: forward ? from : to, resting: forward ? to : from }
      gsap.set(els.current.leaf[turn.resting], { zIndex: 10 })
      gsap.set(els.current.leaf[turn.moving], { zIndex: 20, transformOrigin: 'left center' })
      pose(turn, forward ? 0 : 1)
      return turn
    },
    [pose],
  )

  // Only hand the page over to React; transforms are cleared after it has hidden the old leaf (no flash).
  const settle = useCallback(
    (to: number) => {
      activeRef.current = to
      setActive(to)
      setFlip(null)
      window.history.replaceState(null, '', `#${pages[to].id}`)
    },
    [pages],
  )

  useLayoutEffect(() => {
    if (flip !== null) return
    const { leaf, shade, back } = els.current
    for (const el of leaf) if (el) gsap.set(el, { clearProps: 'transform,transformOrigin,opacity,zIndex' })
    for (const el of [...shade, ...back]) if (el) gsap.set(el, { opacity: 0 })
    if (busy.current) {
      busy.current = false
      leaf[active]?.focus({ preventScroll: true })
    }
  }, [active, flip])

  const goTo = useCallback(
    (to: number) => {
      const from = activeRef.current
      if (busy.current || to === from || to < 0 || to >= pages.length) return
      if (!bookMode) {
        document.getElementById(pages[to].id)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' })
        return
      }
      busy.current = true
      setFlip({ from, to })
      requestAnimationFrame(() => {
        if (reduced) {
          gsap.fromTo(
            els.current.leaf[to],
            { zIndex: 20, opacity: 0 },
            { opacity: 1, duration: 0.25, ease: 'power1.out', onComplete: () => settle(to) },
          )
          return
        }
        const forward = to > from
        const turn = prepare(from, to)
        const progress = { p: forward ? 0 : 1 }
        gsap.to(progress, {
          p: forward ? 1 : 0,
          duration: FLIP_SECONDS,
          ease: 'power2.inOut',
          onUpdate: () => pose(turn, progress.p),
          onComplete: () => settle(to),
        })
      })
    },
    [bookMode, pages, pose, prepare, reduced, settle],
  )

  const goToId = useCallback(
    (id: string) => {
      const index = pages.findIndex((page) => page.id === id)
      if (index >= 0) goTo(index)
    },
    [goTo, pages],
  )

  // Dragging the bottom-right corner to the left turns the page by hand.
  const startDrag = useCallback(() => {
    const from = activeRef.current
    const to = from + 1
    if (busy.current || to >= pages.length) return false
    busy.current = true
    setFlip({ from, to })
    drag.current = { turn: prepare(from, to), to }
    return true
  }, [pages.length, prepare])

  const dragTo = useCallback(
    (progress: number) => {
      if (drag.current) pose(drag.current.turn, progress)
    },
    [pose],
  )

  const endDrag = useCallback(
    (progress: number) => {
      const current = drag.current
      drag.current = null
      if (!current) return
      const commit = progress > DRAG_COMMIT
      const from = activeRef.current
      const state = { p: progress }
      gsap.to(state, {
        p: commit ? 1 : 0,
        duration: FLIP_SECONDS * (commit ? 1 - progress : progress) + 0.15,
        ease: 'power2.out',
        onUpdate: () => pose(current.turn, state.p),
        onComplete: () => settle(commit ? current.to : from),
      })
    },
    [pose, settle],
  )

  // Keyboard and mouse wheel turn pages in book mode.
  useEffect(() => {
    if (!bookMode) return
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target as Element | null
      if (target?.closest('[role="tablist"], input, textarea, select, [contenteditable="true"]')) return
      if (event.key === 'ArrowRight' || event.key === 'PageDown') goTo(activeRef.current + 1)
      else if (event.key === 'ArrowLeft' || event.key === 'PageUp') goTo(activeRef.current - 1)
      else return
      event.preventDefault()
    }

    let travel = 0
    let lockedUntil = 0
    const onWheel = (event: WheelEvent) => {
      const now = performance.now()
      if (busy.current || now < lockedUntil) return
      const page = els.current.scroller[activeRef.current]
      const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX
      if (page) {
        const canScrollDown = page.scrollTop + page.clientHeight < page.scrollHeight - 1
        const canScrollUp = page.scrollTop > 0
        if ((delta > 0 && canScrollDown) || (delta < 0 && canScrollUp)) {
          travel = 0
          return
        }
      }
      travel += delta
      if (Math.abs(travel) < WHEEL_THRESHOLD) return
      goTo(activeRef.current + (travel > 0 ? 1 : -1))
      travel = 0
      lockedUntil = now + FLIP_SECONDS * 1000 + 450
    }

    window.addEventListener('keydown', onKey)
    window.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('wheel', onWheel)
    }
  }, [bookMode, goTo])

  const state = useMemo<BookState>(
    () => ({ bookMode, pages, active, activeId: pages[active]?.id ?? '', goTo, goToId }),
    [active, bookMode, goTo, goToId, pages],
  )
  const bind = useCallback(
    (kind: keyof Leaves, index: number) => (node: HTMLDivElement | null) => {
      els.current[kind][index] = node
    },
    [],
  )
  const engine = useMemo<Engine>(() => ({ bind, flip, startDrag, dragTo, endDrag }), [bind, dragTo, endDrag, flip, startDrag])

  return (
    <BookContext.Provider value={state}>
      <EngineContext.Provider value={engine}>{children}</EngineContext.Provider>
    </BookContext.Provider>
  )
}

/** Renders the pages: stacked full-screen leaves in book mode, plain sections otherwise. */
export function BookPages({ children }: { children: ReactNode }) {
  const { bookMode, pages, active, goTo } = useBook()
  const engine = useContext(EngineContext)
  const contents = Children.toArray(children)

  if (!bookMode || !engine) return <main id="lp-main">{contents}</main>

  const { bind, flip } = engine
  const inTurn = (index: number) => flip !== null && (index === flip.from || index === flip.to)
  const shown = (index: number) => index === active || inTurn(index)
  const next = pages[active + 1]
  const previous = pages[active - 1]
  const control =
    'fixed top-1/2 z-40 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/70 text-slate-400 shadow-2xs transition-colors hover:border-indigo-200 hover:bg-white hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 motion-reduce:transition-none'

  return (
    <>
      <main id="lp-main" className="fixed inset-0 overflow-hidden bg-slate-100 [perspective:1500px]">
        {contents.map((content, index) => (
          <div
            key={pages[index]?.id ?? index}
            ref={bind('leaf', index)}
            tabIndex={-1}
            role="group"
            aria-roledescription="trang"
            aria-label={`Trang ${index + 1} trên ${pages.length}: ${pages[index]?.title ?? ''}`}
            inert={flip !== null || index !== active}
            className={cn(
              'absolute inset-0 overflow-hidden outline-none will-change-transform',
              pages[index]?.tone ?? 'bg-white',
              shown(index) ? 'visible' : 'invisible',
            )}
          >
            <div
              ref={bind('scroller', index)}
              className="absolute inset-0 overflow-y-auto overscroll-contain"
            >
              <div className="flex min-h-full flex-col justify-center pt-16 [&>*]:w-full">{content}</div>
            </div>
            <div
              ref={bind('shade', index)}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 bg-slate-900 opacity-0"
            />
            <div
              ref={bind('back', index)}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-20 border-l border-slate-200 bg-slate-50 opacity-0"
            />
          </div>
        ))}
      </main>

      {previous && (
        <button type="button" className={cn(control, 'left-5')} aria-label={`Trang trước: ${previous.title}`} onClick={() => goTo(active - 1)}>
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
      )}
      {next && (
        <button type="button" className={cn(control, 'right-5')} aria-label={`Trang sau: ${next.title}`} onClick={() => goTo(active + 1)}>
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      )}
      {next && <PageCorner />}

      <p className="fixed bottom-5 left-1/2 z-40 -translate-x-1/2 rounded-full bg-white/80 px-3 py-1 text-sm font-medium text-slate-500 tabular-nums">
        {active + 1} / {pages.length}
      </p>
      <p className="sr-only" aria-live="polite">
        {`Trang ${active + 1} trên ${pages.length}: ${pages[active]?.title ?? ''}`}
      </p>
    </>
  )
}

/** A turned-up corner at the bottom right: drag it to the left to turn the page by hand. */
function PageCorner() {
  const engine = useContext(EngineContext)
  const start = useRef<{ x: number; y: number } | null>(null)
  if (!engine) return null

  // Leftward travel drives the turn; a little upward travel helps too, as when peeling a real corner.
  const progressAt = (x: number, y: number) => {
    const origin = start.current
    if (!origin) return 0
    const travel = origin.x - x + Math.max(0, origin.y - y) * 0.5
    return gsap.utils.clamp(0, 1, travel / (window.innerWidth * 0.6))
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!engine.startDrag()) return
    event.currentTarget.setPointerCapture(event.pointerId)
    start.current = { x: event.clientX, y: event.clientY }
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (start.current) engine.dragTo(progressAt(event.clientX, event.clientY))
  }
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    engine.endDrag(progressAt(event.clientX, event.clientY))
    start.current = null
  }

  return (
    <div
      aria-hidden="true"
      title="Kéo sang trái để lật trang"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className="group fixed right-0 bottom-0 z-40 h-16 w-16 cursor-grab touch-none active:cursor-grabbing"
    >
      <span className="absolute right-0 bottom-0 h-0 w-0 border-t-[40px] border-l-[40px] border-t-transparent border-l-slate-200 transition-all duration-300 group-hover:border-t-[52px] group-hover:border-l-[52px] motion-reduce:transition-none" />
      <span className="absolute right-0 bottom-0 h-0 w-0 border-r-[38px] border-b-[38px] border-r-transparent border-b-white drop-shadow-xs transition-all duration-300 group-hover:border-r-[50px] group-hover:border-b-[50px] motion-reduce:transition-none" />
    </div>
  )
}

/** In book mode, section links turn to their page instead of jumping. */
export function BookLink({ to, onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  const { bookMode, goToId } = useBook()
  return (
    <a
      {...props}
      href={`#${to}`}
      onClick={(event) => {
        onClick?.(event)
        if (!bookMode || event.defaultPrevented) return
        event.preventDefault()
        goToId(to)
      }}
    />
  )
}
