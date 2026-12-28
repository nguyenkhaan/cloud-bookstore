import { cn } from '@/lib/cn'

/**
 * Section title whose first letter is set large in indigo, sitting on the same baseline as the rest.
 * The heading carries the whole title as its accessible name, so screen readers read it as one phrase.
 */
export function SectionHeading({ id, title, className }: { id: string; title: string; className?: string }) {
  const [initial = '', ...rest] = Array.from(title.normalize('NFC'))

  return (
    <h2
      id={id}
      aria-label={title}
      className={cn('text-[1.875rem] leading-tight font-bold tracking-tight text-balance text-slate-900 sm:text-4xl lg:text-[2.5rem]', className)}
    >
      <span aria-hidden="true">
        <span className="mr-[0.02em] align-baseline text-[2.2em] leading-[1.15] font-extrabold tracking-[-0.04em] text-indigo-600">
          {initial}
        </span>
        {rest.join('')}
      </span>
    </h2>
  )
}
