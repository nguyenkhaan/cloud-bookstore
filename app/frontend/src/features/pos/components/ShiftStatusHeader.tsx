import { Badge, Button } from '@/components/common'
import type { PosShiftUiState } from '../pos-shift.type'

type ShiftStatusHeaderProps = {
  state: PosShiftUiState
  openedBy: string
  openedAt: string
  sessionCode?: string
  canClose: boolean
  onPrimaryAction: () => void
}

const stateLabels: Record<PosShiftUiState, string> = {
  'not-opened': 'Chưa mở',
  open: 'Đang mở',
  closed: 'Đã đóng',
  variance: 'Chờ duyệt chênh lệch',
}

const stateVariants = {
  'not-opened': 'neutral',
  open: 'success',
  closed: 'info',
  variance: 'danger',
} as const

export function ShiftStatusHeader({
  state,
  openedBy,
  openedAt,
  sessionCode,
  canClose,
  onPrimaryAction,
}: ShiftStatusHeaderProps) {

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-slate-900">{sessionCode || 'Trạng thái ca'}</span>
          <Badge dot variant={stateVariants[state]}>{stateLabels[state]}</Badge>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {state === 'not-opened' ? 'Nhập tiền đầu ca để bắt đầu giao dịch.' : `${openedBy} · Mở lúc ${openedAt}`}
        </p>
      </div>

      {state === 'open' && <Button variant="primary" disabled={!canClose} onClick={onPrimaryAction}>Đóng ca</Button>}
    </div>
  )
}
