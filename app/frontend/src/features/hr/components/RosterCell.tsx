import { useId, useRef } from 'react'
import { cn } from '@/lib/cn'

type Props = {
  label: string
  time?: string
  names: string[]
  store: boolean
  assigned: boolean
  onOpen?: (x: number, y: number) => void
}

export function RosterCell({ label, time, names, store, assigned, onOpen }: Props) {
  const tip = useRef<HTMLDivElement>(null)
  const id = useId()
  const base =
    'h-28 border-l border-slate-100 transition duration-150 hover:brightness-95 hover:shadow-inner hover:ring-1 hover:ring-inset hover:ring-indigo-300 focus-within:ring-2 focus-within:ring-inset focus-within:ring-indigo-500 motion-reduce:transition-none'

  if (store) {
    return (
      <div
        role={onOpen ? 'button' : 'group'}
        aria-label={label}
        tabIndex={onOpen ? 0 : undefined}
        aria-keyshortcuts={onOpen ? 'Shift+F10' : undefined}
        onClick={onOpen && ((event) => onOpen(event.clientX, event.clientY))}
        onKeyDown={
          onOpen &&
          ((event) => {
            if (event.key !== 'Enter' && event.key !== ' ' && !(event.shiftKey && event.key === 'F10')) return
            event.preventDefault()
            const rect = event.currentTarget.getBoundingClientRect()
            onOpen(rect.left, rect.bottom)
          })
        }
        className={cn(
          base,
          'overflow-y-auto overscroll-contain',
          onOpen && 'cursor-pointer',
          assigned ? 'bg-white p-2' : 'bg-rose-50/70',
        )}
      >
        {names.map((name, index) => (
          <span
            key={index}
            className="mb-1 block break-words rounded-lg bg-indigo-50 px-2 py-1 text-[11px] font-medium text-indigo-800"
          >
            {name}
          </span>
        ))}
      </div>
    )
  }

  function show(x: number, y: number) {
    const el = tip.current
    if (!el) return
    if (!el.matches(':popover-open')) el.showPopover()
    const left = x + 14 + el.offsetWidth > window.innerWidth ? x - el.offsetWidth - 14 : x + 14
    const top = y + 14 + el.offsetHeight > window.innerHeight ? y - el.offsetHeight - 14 : y + 14
    el.style.left = `${Math.max(6, left)}px`
    el.style.top = `${Math.max(6, top)}px`
  }

  const hide = () => tip.current?.hidePopover()
  return (
    <div
      className={cn(base, assigned ? 'bg-indigo-100 ring-1 ring-inset ring-indigo-400' : 'bg-white')}
      role="group"
      tabIndex={0}
      aria-label={label}
      aria-describedby={id}
      onPointerMove={(event) => {
        if (event.pointerType === 'mouse') show(event.clientX, event.clientY)
      }}
      onPointerLeave={hide}
      onPointerDown={hide}
      onBlur={hide}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible') && event.currentTarget.contains(event.target)) {
          const rect = event.currentTarget.getBoundingClientRect()
          show(rect.right, rect.top)
        }
      }}
      onKeyDown={hide}
    >
      <div
        ref={tip}
        id={id}
        popover="manual"
        role="tooltip"
        className="pointer-events-none fixed inset-auto m-0 w-56 max-w-[94vw] rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-lg"
      >
        <strong className="block text-sm text-slate-950">{label}</strong>
        {time && <p className="mt-1 font-medium text-indigo-700">{time}</p>}
        <p className="mt-2 break-words border-t border-slate-100 pt-2">
          {assigned ? 'Có ca làm việc' : 'Không có ca'}
        </p>
      </div>
    </div>
  )
}
