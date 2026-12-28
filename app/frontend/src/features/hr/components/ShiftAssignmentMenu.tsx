import { useLayoutEffect, useRef, useState } from 'react'
import type { components } from '@/contract/api-contract'
import type { HrEmployee } from '../hr-employees.type'

type Props = {
  position: { x: number; y: number }
  label: string
  staff: Pick<HrEmployee, 'id' | 'fullName' | 'code' | 'status'>[]
  records: components['schemas']['ShiftDto'][]
  loading: boolean
  failed: boolean
  pending: ReadonlyMap<string, boolean>
  canAdd: boolean
  canRemove: boolean
  onToggle: (employeeId: string) => void
  onClose: () => void
}

export function ShiftAssignmentMenu({
  position,
  label,
  staff,
  records,
  loading,
  failed,
  pending,
  canAdd,
  canRemove,
  onToggle,
  onClose,
}: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const [search, setSearch] = useState('')
  const assigned = new Map(records.map((record) => [record.employeeId, record]))
  const matches = staff.filter(
    (person) =>
      (person.status === 'active' || assigned.has(person.id)) &&
      `${person.fullName} ${person.code}`
        .toLocaleLowerCase('vi')
        .includes(search.trim().toLocaleLowerCase('vi')),
  )

  useLayoutEffect(() => {
    const el = panel.current!
    el.showPopover()
    const place = () => {
      el.style.left = `${Math.max(8, Math.min(position.x, innerWidth - el.offsetWidth - 8))}px`
      el.style.top = `${Math.max(8, Math.min(position.y, innerHeight - el.offsetHeight - 8))}px`
    }
    place()
    el.querySelector('input')?.focus({ preventScroll: true })
    const observer = new ResizeObserver(place)
    observer.observe(el)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [position])

  return (
    <div
      ref={panel}
      popover="auto"
      role="group"
      aria-label={`Phân công ${label}`}
      onToggle={(event) => {
        if (event.newState === 'closed') onClose()
      }}
      className="fixed inset-auto m-0 flex max-h-[calc(100dvh-1rem)] w-80 max-w-[calc(100vw-1rem)] flex-col rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 shadow-xl not-[:popover-open]:hidden"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <strong>{label}</strong>
        <span className="text-xs text-indigo-700" role="status">
          {pending.size ? `Đang lưu ${pending.size}…` : `${records.length} nhân viên`}
        </span>
      </div>
      <label className="text-xs font-medium text-slate-600">
        Tìm theo tên hoặc mã nhân viên
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="mt-1 mb-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm focus-visible:ring-2 focus-visible:ring-indigo-600"
        />
      </label>
      <div className="max-h-64 overflow-y-auto overscroll-contain">
        {loading ? (
          <p role="status">Đang tải nhân viên…</p>
        ) : failed ? (
          <p role="alert">Không tải được nhân viên.</p>
        ) : !matches.length ? (
          <p role="status">Không có nhân viên phù hợp.</p>
        ) : (
          matches.map((person) => {
            const record = assigned.get(person.id)
            const saving = pending.has(person.id)
            const locked =
              record &&
              (record.attendanceStatus !== 'INCOMPLETE' ||
                record.checkInAt ||
                record.checkOutAt ||
                record.workedMinutes ||
                record.overtimeMinutes)
            return (
              <label
                key={person.id}
                aria-busy={saving}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-indigo-50 focus-within:bg-indigo-50 has-disabled:cursor-default aria-busy:opacity-50"
              >
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-indigo-600"
                  checked={pending.get(person.id) ?? !!record}
                  disabled={saving || (record ? !canRemove || !!locked : !canAdd)}
                  onChange={() => onToggle(person.id)}
                />
                <span className="min-w-0 flex-1 break-words">
                  {person.fullName}
                  {locked ? <small className="block text-slate-600">Đã có dữ liệu công</small> : null}
                </span>
                <span className="text-xs text-slate-600">{person.code}</span>
              </label>
            )
          })
        )}
      </div>
    </div>
  )
}
