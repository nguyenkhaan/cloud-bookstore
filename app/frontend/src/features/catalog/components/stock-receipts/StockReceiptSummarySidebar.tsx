import { Card } from '@/components/common'
import {
  RECEIPT_STAGE_BADGE_MAP,
  formatVnd,
  type ReceiptStage,
} from './stock-receipts.utils'

type StockReceiptSummarySidebarProps = {
  activeReceiptCode: string
  receiptStage: ReceiptStage
  totalAmount: number
  totalCopies: number
  totalTitles: number
}

export function StockReceiptSummarySidebar({
  activeReceiptCode,
  receiptStage,
  totalAmount,
  totalCopies,
  totalTitles,
}: StockReceiptSummarySidebarProps) {
  const stageBadge = RECEIPT_STAGE_BADGE_MAP[receiptStage]

  return (
    <Card bodyClassName="space-y-5" className="lg:sticky lg:top-20" padding="lg">
      <h2 className="text-sm font-bold text-slate-900">Tóm tắt phiếu nhập</h2>

      <div className="space-y-2.5 border-b border-slate-100 pb-4 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Số đầu sách</span>
          <span className="font-bold text-slate-900">{totalTitles}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Tổng số bản sách</span>
          <span className="font-bold text-slate-900">{totalCopies} cuốn</span>
        </div>
        <div className="flex items-baseline justify-between pt-1">
          <span className="text-slate-500">Tổng giá trị nhập</span>
          <span className="text-base font-black text-slate-900">{formatVnd(totalAmount)}</span>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-[11px] font-semibold text-slate-500">Trạng thái phiếu</p>
        <span
          className={`inline-flex items-center rounded-lg border px-3 py-1 text-xs font-bold ${stageBadge.className}`}
        >
          {stageBadge.label}
        </span>
      </div>

      <div className="text-[11px] text-slate-500 space-y-1 border-t border-slate-100 pt-3">
        <p>
          Mã phiếu: <strong className="font-mono text-slate-800">{activeReceiptCode}</strong>
        </p>
      </div>
    </Card>
  )
}
