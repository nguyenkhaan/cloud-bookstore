import { cn } from '@/lib/cn'

const widths = [640, 960, 1280, 1920]

const urlFor = (id: string, width: number) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&q=70&w=${width}`

/**
 * A stock photograph (Unsplash) standing in until the store has its own pictures.
 * The frame owns the shape; the image fills it and zooms slightly on hover.
 */
export function Photo({
  id,
  alt,
  sizes,
  className,
  eager = false,
}: {
  id: string
  alt: string
  sizes: string
  className?: string
  eager?: boolean
}) {
  return (
    <div className={cn('group overflow-hidden rounded-2xl bg-slate-100', className)}>
      <img
        src={urlFor(id, 960)}
        srcSet={widths.map((width) => `${urlFor(id, width)} ${width}w`).join(', ')}
        sizes={sizes}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.02] motion-reduce:transition-none"
      />
    </div>
  )
}
