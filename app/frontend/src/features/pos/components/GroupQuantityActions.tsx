import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/common'
import { useEditionAvailabilityQuery } from '@/features/catalog/catalog.hook'
import type { TransactionChannel } from '@/features/catalog/catalog.type'

interface GroupQuantityActionsProps {
  label: string
  editionId: string | null
  channel: TransactionChannel
  count: number
  isPickerOpen: boolean
  disabled?: boolean
  isRemovingLast?: boolean
  onTogglePicker: () => void
  onRemoveLast: () => void
}

/**
 * Quantity for an edition group (PDR-012 §3, spec A3.2–A3.3). There is no typed number: each extra copy is the
 * physical book the cashier picks, so the action reads "+ Thêm cuốn" and says "Hết bản" when none is left.
 */
export function GroupQuantityActions({
  label,
  editionId,
  channel,
  count,
  isPickerOpen,
  disabled = false,
  isRemovingLast = false,
  onTogglePicker,
  onRemoveLast,
}: GroupQuantityActionsProps) {
  const availability = useEditionAvailabilityQuery(editionId, channel, Boolean(editionId))
  const remaining = channel === 'SALE' ? availability.data?.availableForSale : availability.data?.availableForRental
  const soldOut = remaining === 0 && !isPickerOpen

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {count > 1 && (
        <button
          type="button"
          aria-label={`Bớt 1 cuốn ${label} (bỏ cuốn thêm gần nhất)`}
          title="Bỏ cuốn thêm gần nhất"
          disabled={disabled || isRemovingLast}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:opacity-50"
          onClick={onRemoveLast}
        >
          <Minus aria-hidden="true" className="size-4" />
        </button>
      )}
      {editionId && (
        <Button
          type="button"
          size="sm"
          variant={isPickerOpen ? 'secondary' : 'outline'}
          className="min-h-11 whitespace-nowrap"
          aria-expanded={isPickerOpen}
          aria-label={soldOut ? `${label}: hết bản để ${channel === 'SALE' ? 'bán' : 'thuê'}` : `Thêm cuốn ${label}`}
          disabled={disabled || soldOut}
          icon={isPickerOpen || soldOut ? undefined : <Plus aria-hidden="true" className="size-4" />}
          onClick={onTogglePicker}
        >
          {isPickerOpen ? 'Đóng' : soldOut ? 'Hết bản' : 'Thêm cuốn'}
        </Button>
      )}
    </div>
  )
}
