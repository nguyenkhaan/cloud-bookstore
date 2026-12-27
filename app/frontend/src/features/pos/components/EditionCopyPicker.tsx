import { useEffect, useId, useRef, useState } from 'react'
import { ScanLine } from 'lucide-react'
import { Button, TextField } from '@/components/common'
import { useEditionAvailabilityQuery } from '@/features/catalog/catalog.hook'
import type { TransactionChannel } from '@/features/catalog/catalog.type'
import { formatVnd } from '../pos-transaction.utils'

interface EditionCopyPickerProps {
  editionId: string
  channel: TransactionChannel
  titleLabel: string
  onPick: (copyBarcode: string) => void
  onClose: () => void
}

/**
 * "Thêm cuốn" for an edition group (spec A3.2): scan the copy in hand or pick one of this edition's copies
 * that can be sold/rented now. The system never chooses a copy on its own (PDR-012 §3).
 */
export function EditionCopyPicker({ editionId, channel, titleLabel, onPick, onClose }: EditionCopyPickerProps) {
  const query = useEditionAvailabilityQuery(editionId, channel)
  const copies = query.data?.copies ?? []
  const channelWord = channel === 'SALE' ? 'bán' : 'thuê'
  const ref = useRef<HTMLDivElement>(null)
  const scanId = useId()
  const [scanValue, setScanValue] = useState('')
  const soldOut = query.isSuccess && copies.length === 0

  // Bring the picker into view with the cursor in the scan field, so a scanner works at once.
  useEffect(() => {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ref.current?.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' })
    document.getElementById(scanId)?.focus()
  }, [scanId, soldOut])

  return (
    <div
      ref={ref}
      role="group"
      aria-label={`Thêm cuốn ${titleLabel}`}
      className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 text-xs"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
    >
      <div className="flex items-center justify-between gap-2">
        {query.isPending && <p role="status">Đang tải…</p>}
        {query.isError && (
          <p className="text-rose-700" role="alert">
            Không tải được danh sách. <button type="button" className="underline" onClick={() => void query.refetch()}>Thử lại</button>
          </p>
        )}
        {soldOut && <p className="font-semibold text-slate-800">Hết bản để {channelWord}.</p>}
        {query.isSuccess && !soldOut && <p className="font-semibold text-slate-800">Thêm cuốn</p>}
        <Button type="button" size="xs" variant="secondary" onClick={onClose}>Đóng</Button>
      </div>

      {!soldOut && (
        <form onSubmit={(event) => {
          event.preventDefault()
          const value = scanValue.trim()
          if (!value) return
          setScanValue('')
          onPick(value)
        }}>
          <TextField
            id={scanId}
            label="Quét cuốn đang cầm"
            variant="outlined"
            autoComplete="off"
            placeholder="Quét hoặc gõ CopyBarcode rồi Enter"
            value={scanValue}
            onChange={(event) => setScanValue(event.target.value)}
            suffix={<ScanLine aria-hidden="true" className="size-5 text-indigo-500" />}
          />
        </form>
      )}

      {copies.length > 0 && (
        <ul aria-label={`Bản còn ${channelWord} được`} className="flex flex-wrap gap-2">
          {copies.map((copy) => (
            <li key={copy.copyId}>
              <button
                type="button"
                onClick={() => onPick(copy.copyBarcode)}
                className="inline-flex min-h-11 flex-col items-start rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-left hover:border-indigo-300 hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              >
                <span className="break-all font-mono font-semibold text-slate-900">{copy.copyBarcode}</span>
                <span className="text-slate-600">
                  Kệ {copy.shelfCode || '—'}, Grade {copy.conditionGrade}, {formatVnd(copy.sellingPrice ?? 0)}
                  {channel === 'RENTAL' && `, thuê ${formatVnd(copy.rentalRate ?? 0)}/ngày`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
