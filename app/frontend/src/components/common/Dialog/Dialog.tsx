import { useCallback, useEffect, useId, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/cn'

export type DialogSize = 'sm' | 'md' | 'lg'

export type DialogProps = {
  children: ReactNode
  onClose: () => void
  title: string
  /** One sentence about the object or a decision-changing constraint, never usage instructions. */
  description?: ReactNode
  /** Actions pinned under the body, right-aligned (primary last). */
  footer?: ReactNode
  size?: DialogSize
  triggerRef?: RefObject<HTMLElement | null>
}

const sizeClasses: Record<DialogSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-2xl',
  lg: 'max-w-4xl',
}

export function Dialog({ children, description, footer, onClose, size = 'md', title, triggerRef }: DialogProps) {
  const dialogRef = useRef<HTMLElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  const handleClose = useCallback(() => {
    onClose()
    requestAnimationFrame(() => triggerRef?.current?.focus())
  }, [onClose, triggerRef])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handleClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const firstField = dialog.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled])')
    ;(firstField ?? dialog).focus()
  }, [])

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="presentation">
      <button
        aria-label="Đóng hộp thoại"
        className="absolute inset-0 cursor-default bg-slate-950/40"
        onClick={handleClose}
        tabIndex={-1}
        type="button"
      />
      <section
        aria-describedby={description ? descriptionId : undefined}
        aria-labelledby={titleId}
        aria-modal="true"
        className={cn(
          'relative z-10 flex max-h-[calc(100dvh-2rem)] w-full flex-col rounded-2xl border border-slate-200 bg-white shadow-xl',
          sizeClasses[size],
        )}
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900" id={titleId}>{title}</h2>
            {description && <p className="mt-1 text-xs text-slate-600" id={descriptionId}>{description}</p>}
          </div>
          <button
            aria-label="Đóng"
            className="grid size-11 flex-none place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 motion-reduce:transition-none"
            onClick={handleClose}
            type="button"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        {footer && (
          <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-4">{footer}</footer>
        )}
      </section>
    </div>
  )
}
