import { History } from 'lucide-react'
import { Button, Card, SelectBox, TextField } from '@/components/common'
import type { SelectOption } from '@/components/common'

type StockReceiptSupplierCardProps = {
  activeSupplierLabel: string
  canCreateSupplier?: boolean
  canEditDraft: boolean
  effectiveSupplierId: string
  onChangeNote: (note: string) => void
  onChangeSupplier: (supplierId: string) => void
  onClearSupplierFilter: () => void
  onOpenQuickSupplier: () => void
  onOpenRecentReceipts: () => void
  receiptNote: string
  recentReceiptCount: number
  supplierFilterId: string
  supplierOptions: SelectOption<string>[]
}

export function StockReceiptSupplierCard({
  activeSupplierLabel,
  canCreateSupplier = true,
  canEditDraft,
  effectiveSupplierId,
  onChangeNote,
  onChangeSupplier,
  onClearSupplierFilter,
  onOpenQuickSupplier,
  onOpenRecentReceipts,
  receiptNote,
  recentReceiptCount,
  supplierFilterId,
  supplierOptions,
}: StockReceiptSupplierCardProps) {
  return (
    <Card bodyClassName="space-y-5" padding="lg">
      <h2 className="text-sm font-bold text-slate-900">Thông tin nhà cung cấp</h2>

      <div className="grid gap-4 sm:grid-cols-2">
        <SelectBox
          disabled={!canEditDraft}
          label="Nhà cung cấp *"
          onChange={onChangeSupplier}
          options={supplierOptions}
          placeholder="Chọn nhà cung cấp..."
          searchPlaceholder="Tìm mã hoặc tên NCC..."
          value={effectiveSupplierId}
        />
        <TextField
          disabled={!canEditDraft}
          label="Ghi chú / Số hóa đơn NCC"
          onChange={(e) => onChangeNote(e.target.value)}
          placeholder="VD: Hóa đơn #HD-2026-01, giao tại kho chính..."
          value={receiptNote}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {canEditDraft && canCreateSupplier && (
          <Button onClick={onOpenQuickSupplier} type="button" variant="outline">
            + Tạo nhanh nhà cung cấp
          </Button>
        )}
        <Button
          icon={<History className="h-4 w-4" />}
          onClick={onOpenRecentReceipts}
          type="button"
          variant="outline"
        >
          Phiếu nhập ({recentReceiptCount})
        </Button>
        {supplierFilterId && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700">
            Đang lọc: {activeSupplierLabel}
            <button
              className="font-bold text-indigo-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              onClick={onClearSupplierFilter}
              type="button"
            >
              Bỏ lọc
            </button>
          </span>
        )}
      </div>
    </Card>
  )
}
