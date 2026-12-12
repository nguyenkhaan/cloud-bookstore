import { type RefObject } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import { useGSAP } from '@gsap/react'

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText)

const EASE_OUT = 'power3.out'
const MOTION_QUERY = '(prefers-reduced-motion: no-preference)'
const BOOK_QUERY = '(min-width: 1024px)'
const DIM = 0.35

/**
 * Page motion for the landing (WEB-001-S03/S04). Every element stays visible by default;
 * the timelines only run when the visitor has not asked for reduced motion.
 *
 * - Scrolling layout (phones): moments start from ScrollTrigger as their section scrolls in.
 * - Book layout (wide screens): moments start when their page is turned to (activeId),
 *   and reset when the page is turned away so they play again next time.
 *
 * Hooks are data-motion attributes: hero-title / hero-lead / hero-actions / hero-meta,
 * counter-step + scan-beam + scan-result, deposit-stamp + slip-stub, closing-photo + closing-card.
 */
export function useLandingMotion(
  root: RefObject<HTMLElement | null>,
  { bookMode, activeId }: { bookMode: boolean; activeId: string },
) {
  // Hero entrance and, on phones, the scroll-driven moments.
  useGSAP(
    (_context, contextSafe) => {
      const mm = gsap.matchMedia()
      const scan = contextSafe!((step: Element) => scanBarcode(step))
      const light = contextSafe!((step: Element, on: boolean) => {
        step.classList.toggle('is-lit', on)
        gsap.to(step, { opacity: on ? 1 : DIM, duration: on ? 0.6 : 0.4, ease: on ? EASE_OUT : 'power2.out' })
      })

      mm.add({ motion: MOTION_QUERY, book: BOOK_QUERY }, (context) => {
        const { motion, book } = context.conditions as { motion: boolean; book: boolean }
        if (!motion) return
        const q = gsap.utils.selector(root)

        const [title] = q('[data-motion="hero-title"]')
        if (title) {
          const split = SplitText.create(title, { type: 'words', mask: 'words' })
          // Room above and below each word's mask so Vietnamese marks (ệ, Ậ…) and descenders are not clipped.
          gsap.set(split.masks, { paddingBlock: '0.14em', marginBlock: '-0.14em' })
          gsap
            .timeline({ defaults: { ease: EASE_OUT } })
            .from(split.words, { yPercent: 110, duration: 0.8, stagger: 0.05 })
            .from(q('[data-motion="hero-lead"]'), { y: 16, opacity: 0, duration: 0.6 }, '-=0.45')
            .from(q('[data-motion="hero-actions"] > *'), { y: 12, opacity: 0, duration: 0.5, stagger: 0.08 }, '-=0.35')
            .from(q('[data-motion="hero-meta"]'), { opacity: 0, duration: 0.5 }, '-=0.2')
        }

        // In the book, each moment waits in its starting pose until its page opens.
        if (book) {
          gsap.set(q('[data-motion="counter-step"]'), { opacity: DIM })
          gsap.set(q('[data-motion="deposit-stamp"]'), { scale: 2.4, rotation: -14, opacity: 0 })
          gsap.set(q('[data-motion="closing-photo"]'), { scale: 1.08 })
          return
        }

        const steps = q('[data-motion="counter-step"]')
        gsap.set(steps, { opacity: DIM })
        steps.forEach((step, index) => {
          ScrollTrigger.create({
            trigger: step,
            start: 'top 72%',
            onEnter: () => {
              light(step, true)
              if (index === 0) scan(step)
            },
            onLeaveBack: () => light(step, false),
          })
        })

        const [stamp] = q('[data-motion="deposit-stamp"]')
        const [stub] = q('[data-motion="slip-stub"]')
        if (stamp && stub) {
          gsap
            .timeline({ scrollTrigger: { trigger: stamp.closest('article') ?? stamp, start: 'top 65%', once: true } })
            .add(stampAndTear(stamp, stub, true))
        }

        // Closing photograph drifts slower than the page as it scrolls past.
        const [closingPhoto] = q('[data-motion="closing-photo"]')
        if (closingPhoto) {
          gsap.fromTo(
            closingPhoto,
            { yPercent: -5 },
            {
              yPercent: 5,
              ease: 'none',
              scrollTrigger: { trigger: closingPhoto.parentElement, start: 'top bottom', end: 'bottom top', scrub: 0.6 },
            },
          )
        }
      })

      return () => mm.revert()
    },
    { scope: root },
  )

  // Book layout: play the moment of the page that was just turned to.
  useGSAP(
    () => {
      if (!bookMode || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const q = gsap.utils.selector(root)
      const timeline = gsap.timeline({ delay: 0.15 })

      if (activeId === 'o-quay') {
        const steps = q('[data-motion="counter-step"]')
        steps.forEach((step, index) => {
          timeline.to(
            step,
            { opacity: 1, duration: 0.6, ease: EASE_OUT, onStart: () => step.classList.add('is-lit') },
            index * 0.45,
          )
        })
        if (steps[0]) timeline.add(scanBarcode(steps[0]), 0.2)
        return () => steps.forEach((step) => step.classList.remove('is-lit'))
      }

      if (activeId === 'bat-dau') {
        const [photo] = q('[data-motion="closing-photo"]')
        const [card] = q('[data-motion="closing-card"]')
        if (!photo || !card) return
        timeline
          .to(photo, { scale: 1, duration: 1.6, ease: 'power2.out' })
          .from(card, { y: 24, opacity: 0, duration: 0.7, ease: EASE_OUT }, 0.2)

        // Pointer parallax: the photograph drifts against the pointer, the card a little with it.
        const photoX = gsap.quickTo(photo, 'x', { duration: 0.9, ease: 'power3.out' })
        const photoY = gsap.quickTo(photo, 'y', { duration: 0.9, ease: 'power3.out' })
        const cardX = gsap.quickTo(card, 'x', { duration: 1.1, ease: 'power3.out' })
        const cardY = gsap.quickTo(card, 'y', { duration: 1.1, ease: 'power3.out' })
        const onPointer = (event: PointerEvent) => {
          const nx = event.clientX / window.innerWidth - 0.5
          const ny = event.clientY / window.innerHeight - 0.5
          photoX(nx * -48)
          photoY(ny * -32)
          cardX(nx * 14)
          cardY(ny * 10)
        }
        window.addEventListener('pointermove', onPointer, { passive: true })
        return () => window.removeEventListener('pointermove', onPointer)
      }

      if (activeId === 'thue-mua') {
        const [stamp] = q('[data-motion="deposit-stamp"]')
        const [stub] = q('[data-motion="slip-stub"]')
        if (stamp && stub) timeline.add(stampAndTear(stamp, stub, false))
      }
    },
    { scope: root, dependencies: [activeId, bookMode], revertOnUpdate: true },
  )
}

/** The deposit stamp lands on the slip, the slip jolts, then the customer's stub tears away. */
function stampAndTear(stamp: Element, stub: Element, fromPose: boolean) {
  const landing = fromPose
    ? gsap.from(stamp, { scale: 2.4, rotation: -14, opacity: 0, duration: 0.32, ease: 'power4.in' })
    : gsap.to(stamp, { scale: 1, rotation: 0, opacity: 1, duration: 0.32, ease: 'power4.in' })
  return gsap
    .timeline()
    .add(landing)
    .to(stamp.closest('article'), { y: 2, duration: 0.06, yoyo: true, repeat: 1, ease: 'power1.inOut' })
    .to(stub, { y: 18, rotation: 1.2, transformOrigin: '0% 0%', duration: 0.9, ease: EASE_OUT }, '+=0.35')
}

/** The scanner beam sweeps across the label a few times, then the result chip appears. */
function scanBarcode(step: Element) {
  const beam = step.querySelector('[data-motion="scan-beam"]')
  const result = step.querySelector('[data-motion="scan-result"]')
  const timeline = gsap.timeline()
  if (!beam) return timeline
  return timeline
    .fromTo(beam, { y: -22, opacity: 0 }, { opacity: 0.9, duration: 0.15 })
    .to(beam, { y: 22, duration: 0.55, ease: 'sine.inOut', repeat: 2, yoyo: true })
    .to(beam, { y: 0, duration: 0.3, ease: EASE_OUT })
    .fromTo(result, { y: 8, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: EASE_OUT }, '-=0.1')
}
