import { cn } from '@/lib/cn'

const guard = [1, 1, 1, 1]

/** Bar and gap widths derived from the code itself, so each code draws its own pattern. */
function barWidths(code: string) {
  const body = [...code].flatMap((char) => {
    const n = char.charCodeAt(0)
    return [1 + (n % 3), 1 + ((n >> 2) % 2), 1 + ((n >> 1) % 3), 1 + ((n >> 3) % 2)]
  })
  return [...guard, ...body, ...guard]
}

function layoutBars(code: string) {
  const widths = barWidths(code)
  const bars = widths
    .map((w, index) => ({ x: widths.slice(0, index).reduce((sum, width) => sum + width, 0), w, ink: index % 2 === 0 }))
    .filter((bar) => bar.ink)
  return { bars, total: widths.reduce((sum, width) => sum + width, 0) }
}

/** A printed CopyBarcode label: bars plus the human-readable code underneath. */
export function Barcode({ code, className }: { code: string; className?: string }) {
  const { bars, total } = layoutBars(code)

  return (
    <div className={cn('inline-flex flex-col items-center', className)}>
      <svg aria-hidden="true" viewBox={`0 0 ${total} 40`} preserveAspectRatio="none" className="h-12 w-full">
        {bars.map((bar) => (
          <rect key={bar.x} x={bar.x} y="0" width={bar.w} height="40" className="fill-slate-900" />
        ))}
      </svg>
      <span className="mt-1.5 font-mono text-xs tracking-[0.2em] text-slate-700">{code}</span>
    </div>
  )
}
