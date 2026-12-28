import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { cn } from '@/lib/cn'
import { useBook } from '@/features/landing/book.context'

gsap.registerPlugin(useGSAP)

const RobotScene = lazy(() => import('@/features/landing/components/robot/RobotScene'))

const HEARTS = [
  { x: -46, rise: 150, delay: 0, size: 'h-5 w-5' },
  { x: 18, rise: 175, delay: 0.14, size: 'h-6 w-6' },
  { x: -10, rise: 195, delay: 0.28, size: 'h-4 w-4' },
  { x: 52, rise: 160, delay: 0.42, size: 'h-5 w-5' },
  { x: -30, rise: 210, delay: 0.56, size: 'h-6 w-6' },
  { x: 30, rise: 140, delay: 0.7, size: 'h-4 w-4' },
]

function HeartIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path d="M12 21s-7.5-4.6-9.6-9.2C1 8.7 2.8 5 6.4 5c2.1 0 3.6 1.2 4.6 2.6.3.4.9.4 1.2 0C13.2 6.2 14.7 5 16.8 5c3.6 0 5.4 3.7 4 6.8C18.7 16.4 12 21 12 21Z" />
    </svg>
  )
}

function supportsWebGL() {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))
  } catch {
    return false
  }
}

/**
 * Hero stage: the librarian robot behind the counter.
 * The SVG is the poster while the 3D scene loads, and the fallback without WebGL.
 */
export function CounterStage() {
  const stage = useRef<HTMLDivElement>(null)
  const [canRender3d] = useState(supportsWebGL)
  const [visible, setVisible] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [ready, setReady] = useState(false)
  const [pets, setPets] = useState(0)
  // In the book, Mira only renders while her page is the one open.
  const { bookMode, activeId } = useBook()
  const onStage = !bookMode || activeId === 'gioi-thieu'

  // Greeting bubble when Mira first appears; a shy bubble and a stream of hearts when her head is petted.
  useGSAP(
    () => {
      if (!ready) return
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const bubble = stage.current?.querySelector('[data-motion="greeting"]')
      if (!bubble) return
      if (reduced) {
        gsap.set(bubble, { autoAlpha: 1 })
        gsap.set(bubble, { autoAlpha: 0, delay: 4 })
        return
      }
      gsap
        .timeline({ delay: 0.75 })
        .fromTo(bubble, { autoAlpha: 0, y: 10, scale: 0.9 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.45, ease: 'power3.out' })
        .to(bubble, { autoAlpha: 0, y: -6, duration: 0.35, ease: 'power2.in' }, '+=2.4')
    },
    { scope: stage, dependencies: [ready] },
  )

  useGSAP(
    () => {
      if (pets === 0) return
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const hearts = gsap.utils.toArray<HTMLElement>('[data-motion="heart"]', stage.current)
      const shy = stage.current?.querySelector('[data-motion="shy"]')
      if (reduced) {
        gsap.set([...hearts, shy], { autoAlpha: 1 })
        gsap.set([...hearts, shy], { autoAlpha: 0, delay: 2.4 })
        return
      }
      if (shy) {
        gsap
          .timeline()
          .fromTo(shy, { autoAlpha: 0, y: 8, scale: 0.9 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.35, ease: 'power3.out' })
          .to(shy, { autoAlpha: 0, duration: 0.3, ease: 'power2.in' }, '+=1.9')
      }
      hearts.forEach((heart, index) => {
        const config = HEARTS[index]
        gsap
          .timeline({ delay: config.delay })
          .fromTo(heart, { autoAlpha: 0, x: 0, y: 0, scale: 0.4 }, { autoAlpha: 1, scale: 1, duration: 0.25, ease: 'power2.out' })
          .to(heart, { x: config.x, y: -config.rise, duration: 1.5, ease: 'power2.out' }, 0)
          .to(heart, { autoAlpha: 0, duration: 0.5, ease: 'power1.in' }, 1)
      })
    },
    { scope: stage, dependencies: [pets], revertOnUpdate: true },
  )

  useEffect(() => {
    const node = stage.current
    if (!node || !canRender3d) return
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting)
      if (entry.isIntersecting) setMounted(true)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [canRender3d])

  return (
    <div
      ref={stage}
      role="img"
      aria-label="Mira, cô robot thủ thư thắt nơ, đứng sau quầy sách"
      className="lp-enter relative aspect-[9/8] w-full lg:col-span-6 lg:col-start-7 lg:aspect-auto lg:h-[clamp(440px,calc(100svh-180px),640px)]"
      data-scene-slot="counter-robot"
      style={{ '--i': 2 } as CSSProperties}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 720 640"
        preserveAspectRatio="xMidYMid slice"
        className={cn('block h-full w-full transition-opacity duration-500 motion-reduce:transition-none', ready && 'opacity-0')}
      >
        {/* robot */}
        <g className="stroke-slate-300" strokeWidth="2">
          <path d="M366 352 C 322 380, 306 420, 314 468" className="fill-none stroke-slate-300" strokeWidth="30" strokeLinecap="round" />
          <path d="M366 352 C 322 380, 306 420, 314 468" className="fill-none stroke-white" strokeWidth="26" strokeLinecap="round" />
          <rect x="356" y="316" width="190" height="200" rx="32" className="fill-white" />
          <rect x="394" y="360" width="114" height="56" rx="12" className="fill-slate-100" />
          <rect x="410" y="378" width="82" height="6" rx="3" className="fill-slate-300 stroke-none" />
          <rect x="410" y="392" width="52" height="6" rx="3" className="fill-indigo-300 stroke-none" />
          <rect x="434" y="288" width="36" height="32" className="fill-slate-100" />
          <rect x="374" y="176" width="156" height="124" rx="38" className="fill-white" />
          <rect x="365" y="218" width="12" height="40" rx="6" className="fill-slate-100" />
          <rect x="527" y="218" width="12" height="40" rx="6" className="fill-slate-100" />
        </g>
        <path d="M392 176 L 356 158 L 360 196 Z" className="fill-indigo-500" />
        <path d="M392 176 L 426 150 L 432 190 Z" className="fill-indigo-500" />
        <circle cx="393" cy="176" r="9" className="fill-indigo-600" />
        <rect x="392" y="200" width="120" height="78" rx="26" className="fill-slate-800" />
        <circle cx="424" cy="239" r="24" className="fill-indigo-400" opacity="0.25" />
        <circle cx="480" cy="239" r="24" className="fill-indigo-400" opacity="0.25" />
        <circle cx="424" cy="239" r="13" className="fill-indigo-400" />
        <circle cx="480" cy="239" r="13" className="fill-indigo-400" />
        <circle cx="421" cy="236" r="4" className="fill-white" />
        <circle cx="477" cy="236" r="4" className="fill-white" />
        <ellipse cx="406" cy="266" rx="9" ry="5" className="fill-indigo-300" opacity="0.6" />
        <ellipse cx="498" cy="266" rx="9" ry="5" className="fill-indigo-300" opacity="0.6" />
        <path d="M444 264 Q 452 271 460 264" className="fill-none stroke-white" strokeWidth="3" strokeLinecap="round" />

        {/* scanner in the robot's hand */}
        <rect x="262" y="444" width="64" height="26" rx="8" className="fill-slate-700" />
        <rect x="252" y="452" width="14" height="10" rx="3" className="fill-indigo-400" />

        {/* counter */}
        <rect x="110" y="470" width="500" height="150" rx="12" className="fill-slate-100" />
        <rect x="96" y="458" width="528" height="16" rx="8" className="fill-white stroke-slate-200" strokeWidth="2" />
        <rect x="290" y="530" width="140" height="42" rx="8" className="fill-indigo-600" />
        <text x="360" y="559" textAnchor="middle" className="fill-white" fontWeight="700" fontSize="22" letterSpacing="4">
          MIRA
        </text>

        {/* books waiting on the counter */}
        <rect x="480" y="432" width="128" height="24" rx="3" className="fill-slate-300" />
        <rect x="486" y="408" width="116" height="24" rx="3" className="fill-indigo-200" />
        <rect x="476" y="386" width="122" height="22" rx="3" className="fill-slate-200 stroke-slate-300" strokeWidth="2" />
      </svg>
      {canRender3d && mounted && (
        <div className={cn('absolute inset-0 opacity-0 transition-opacity duration-500 motion-reduce:transition-none', ready && 'opacity-100')}>
          <Suspense fallback={null}>
            <RobotScene active={visible && onStage} onReady={() => setReady(true)} onPet={() => setPets((count) => count + 1)} />
          </Suspense>
        </div>
      )}

      {canRender3d && ready && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <p
            data-motion="greeting"
            className="invisible absolute top-[9%] left-[58%] rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-2 text-sm font-semibold whitespace-nowrap text-slate-900 shadow-xs"
          >
            Xin chào quý khách!
          </p>
          <p
            data-motion="shy"
            className="invisible absolute top-[9%] left-[58%] rounded-2xl rounded-bl-sm border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold whitespace-nowrap text-indigo-700 shadow-xs"
          >
            Ngại quá à…
          </p>
          <div className="absolute top-[24%] left-1/2">
            {HEARTS.map((heart, index) => (
              <span key={`${pets}-${index}`} data-motion="heart" className="invisible absolute -translate-x-1/2">
                <HeartIcon className={cn('fill-indigo-500', heart.size)} />
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
