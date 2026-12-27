import { useRef, useState } from 'react'
import { Dialog } from '@/components/common'
import { cn } from '@/lib/cn'
import { CoverTile } from './CoverTile'

type ZoomableCoverProps = {
  imageUrl?: string | null
  title: string
  className?: string
}

/** A cover that opens full size in a dialog. The magnifier cursor shows only when there is an image to enlarge. */
export function ZoomableCover({ imageUrl, title, className }: ZoomableCoverProps) {
  const [isOpen, setIsOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  if (!imageUrl) return <CoverTile className={className} imageUrl={null} title={title} />

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Phóng to ảnh bìa ${title}`}
        onClick={() => setIsOpen(true)}
        className={cn('block shrink-0 cursor-zoom-in overflow-hidden transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2', className)}
      >
        <CoverTile className="size-full" imageUrl={imageUrl} title={title} />
      </button>
      {isOpen && (
        <Dialog title={`Ảnh bìa ${title}`} size="lg" onClose={() => setIsOpen(false)} triggerRef={triggerRef}>
          <img alt={`Bìa ${title}`} className="mx-auto max-h-[75dvh] w-auto rounded-lg object-contain" src={imageUrl} />
        </Dialog>
      )}
    </>
  )
}
