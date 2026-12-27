import { Fragment, type ReactNode } from 'react'
import { Loader2, X } from 'lucide-react'
import { Badge } from '@/components/common'
import type { TransactionChannel } from '@/features/catalog/catalog.type'
import { EditionCopyPicker } from '../EditionCopyPicker'
import { GroupQuantityActions } from '../GroupQuantityActions'

interface CartLine {
  id: string
  copyBarcode: string
  conditionGrade: string
}

interface CartLineGroupProps {
  /** Row number shown in the first column; leave out when the table has no STT column. */
  index?: number
  label: string
  lines: readonly CartLine[]
  editionId?: string | null
  channel: TransactionChannel
  columnCount: number
  editable: boolean
  disabled: boolean
  removingIds?: ReadonlySet<string>
  isPickerOpen: boolean
  onTogglePicker: () => void
  onClosePicker: () => void
  onRemove: (lineId: string) => void
  onPick: (copyBarcode: string) => void
  /** The money columns, which differ between sale and rental. */
  children: ReactNode
}

/**
 * One edition in the cart (spec A3.1–A3.3, A4.6): the title × N, one chip per physical copy with its own
 * remove button, the grades, then the channel's money cells and "Thêm cuốn". Sale and rental share it.
 */
export function CartLineGroup({
  index, label, lines, editionId, channel, columnCount, editable, disabled, removingIds,
  isPickerOpen, onTogglePicker, onClosePicker, onRemove, onPick, children,
}: CartLineGroupProps) {
  const lastLine = lines[lines.length - 1]
  const grades = [...new Set(lines.map((line) => line.conditionGrade))]
  return (
    <Fragment>
      <tr className="text-slate-600">
        {index !== undefined && <td className="px-3 py-3 align-top text-slate-400">{String(index + 1).padStart(2, '0')}</td>}
        <td className="px-3 py-3 align-top">
          <div className="font-semibold text-slate-800">
            {label}
            <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-700" aria-label={`Số lượng ${lines.length} cuốn`}>× {lines.length}</span>
          </div>
          <ul className="mt-1 flex flex-wrap gap-1.5" aria-label={`Các bản ${label}`}>
            {lines.map((line) => (
              <li key={line.id} className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white pl-2 font-mono text-[11px] text-slate-600">
                {line.copyBarcode}
                {editable && (
                  <button
                    type="button"
                    disabled={disabled || removingIds?.has(line.id)}
                    aria-label={`Bỏ ${line.copyBarcode}`}
                    className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:opacity-50"
                    onClick={() => onRemove(line.id)}
                  >
                    {removingIds?.has(line.id)
                      ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />
                      : <X aria-hidden="true" className="size-3.5" />}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </td>
        <td className="px-3 py-3 align-top">
          <div className="flex flex-wrap gap-1">
            {grades.map((grade) => <Badge key={grade} variant={grade === 'A' ? 'success' : 'warning'} size="xs">{grade}</Badge>)}
          </div>
        </td>
        {children}
        <td className="px-2 py-3 text-right align-top">
          {editable && (
            <GroupQuantityActions
              label={label}
              editionId={editionId ?? null}
              channel={channel}
              count={lines.length}
              isPickerOpen={isPickerOpen}
              disabled={disabled}
              isRemovingLast={removingIds?.has(lastLine.id)}
              onTogglePicker={onTogglePicker}
              onRemoveLast={() => onRemove(lastLine.id)}
            />
          )}
        </td>
      </tr>
      {isPickerOpen && editionId && (
        <tr>
          <td colSpan={columnCount} className="px-3 pb-3">
            <EditionCopyPicker editionId={editionId} channel={channel} titleLabel={label} onClose={onClosePicker} onPick={onPick} />
          </td>
        </tr>
      )}
    </Fragment>
  )
}
