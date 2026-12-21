import { useState } from 'react'
import { Printer } from 'lucide-react'
import { Button, Card, SelectBox } from '@/components/common'
import {
  AVAILABILITY_OPTIONS,
  type DraftReceiptLine,
  type PricingSuggestionOptions,
  type ReceiptStage,
} from './stock-receipts.utils'

type StockReceiptPricingCardProps = {
  activeReceiptCode: string
  canEditDraft: boolean
  canEditPricing: boolean
  canPrintBarcodes: boolean
  canActivate: boolean
  isActivating: boolean
  isBusy: boolean
  isCompleting: boolean
  lines: readonly DraftReceiptLine[]
  onActivateAvailable: () => void
  onApplyPricingSuggestion?: (options: PricingSuggestionOptions) => void
  onConfirmGenerateBarcodes: () => void
  onOpenPrintModal: () => void
  onUpdateLine: (lineId: string, patch: Partial<DraftReceiptLine>) => void
  receiptStage: ReceiptStage
  totalCopies: number
}

export function StockReceiptPricingCard({
  activeReceiptCode,
  canEditDraft,
  canEditPricing,
  canPrintBarcodes,
  canActivate,
  isActivating,
  isBusy,
  isCompleting,
  lines,
  onActivateAvailable,
  onApplyPricingSuggestion,
  onConfirmGenerateBarcodes,
  onOpenPrintModal,
  onUpdateLine,
  receiptStage,
  totalCopies,
}: StockReceiptPricingCardProps) {
  const [sellingPctInput, setSellingPctInput] = useState('')
  const [rentalPctInput, setRentalPctInput] = useState('')

  const handleApplySuggestion = () => {
    if (!onApplyPricingSuggestion) return
    const sellingPct = Number(sellingPctInput)
    const rentalPct = Number(rentalPctInput)
    onApplyPricingSuggestion({
      sellingPctOfCover: Number.isFinite(sellingPct) && sellingPct > 0 ? sellingPct : null,
      rentalPctOfSelling: Number.isFinite(rentalPct) && rentalPct > 0 ? rentalPct : null,
    })
  }

  return (
    <>
      <Card bodyClassName="space-y-5" padding="lg">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Bước 2 - Thiết lập giá bán & Sinh Barcode</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Giá bán thực tế là căn cứ thu cọc 100% trong giao dịch thuê; bản sách cho phép thuê bắt buộc có đơn giá thuê/ngày lớn hơn 0 (PDR-010).
          </p>
        </div>

        {canEditPricing && lines.length > 0 && onApplyPricingSuggestion && (
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
            <label className="space-y-1">
              <span className="block font-medium text-slate-700">Gợi ý giá bán (% giá bìa)</span>
              <input
                aria-label="Tỷ lệ phần trăm giá bìa để gợi ý giá bán"
                className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-hidden"
                min={1}
                onChange={(e) => setSellingPctInput(e.target.value)}
                placeholder="VD: 100"
                type="number"
                value={sellingPctInput}
              />
            </label>
            <label className="space-y-1">
              <span className="block font-medium text-slate-700">Gợi ý thuê/ngày (% giá bán)</span>
              <input
                aria-label="Tỷ lệ phần trăm giá bán để gợi ý đơn giá thuê mỗi ngày"
                className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-hidden"
                min={1}
                onChange={(e) => setRentalPctInput(e.target.value)}
                placeholder="VD: 5"
                step="0.5"
                type="number"
                value={rentalPctInput}
              />
            </label>
            <Button
              disabled={(!sellingPctInput.trim() && !rentalPctInput.trim()) || isBusy}
              onClick={handleApplySuggestion}
              type="button"
              variant="outline"
            >
              Áp dụng gợi ý cho dòng trống
            </Button>
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold">
              <tr>
                <th className="px-4 py-3 text-left" scope="col">Đầu sách</th>
                <th className="px-3 py-3 text-left" scope="col">Giá bán niêm yết *</th>
                <th className="px-3 py-3 text-left" scope="col">Thuê/ngày *</th>
                <th className="px-3 py-3 text-left" scope="col">Kênh sử dụng</th>
                <th className="px-3 py-3 text-left" scope="col">Dải Barcode</th>
                <th className="px-4 py-3 text-left" scope="col">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lines.length === 0 ? (
                <tr>
                  <td className="px-4 py-8 text-center text-slate-400" colSpan={6}>
                    Thêm sách ở Bước 1 để thiết lập giá bán, đơn giá thuê và sinh CopyBarcode.
                  </td>
                </tr>
              ) : (
                lines.map((line) => {
                  const barcodeRangeText =
                    line.firstBarcode && line.lastBarcode
                      ? `${line.firstBarcode} → ${line.lastBarcode}`
                      : `Chưa sinh (${line.quantity} mã)`
                  return (
                    <tr className="hover:bg-slate-50/60" key={line.id}>
                      <td className="px-4 py-3.5 font-bold text-slate-900">{line.titleName}</td>
                      <td className="px-3 py-3.5">
                        <input
                          aria-label={`Giá bán niêm yết ${line.titleName}`}
                          className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-indigo-700 focus:border-indigo-500 focus:outline-hidden disabled:bg-slate-100 disabled:text-slate-500"
                          disabled={!canEditPricing}
                          min={1000}
                          onChange={(e) =>
                            onUpdateLine(line.id, { sellingPrice: Math.max(0, Number(e.target.value) || 0) })
                          }
                          placeholder="Nhập giá bán"
                          step={1000}
                          type="number"
                          value={line.sellingPrice > 0 ? line.sellingPrice : ''}
                        />
                      </td>
                      <td className="px-3 py-3.5">
                        <input
                          aria-label={`Đơn giá thuê mỗi ngày ${line.titleName}`}
                          className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-indigo-500 focus:outline-hidden disabled:bg-slate-100 disabled:text-slate-500"
                          disabled={!canEditPricing || line.availability === 'SALE_ONLY'}
                          min={0}
                          onChange={(e) =>
                            onUpdateLine(line.id, { rentalRate: Math.max(0, Number(e.target.value) || 0) })
                          }
                          placeholder={line.availability === 'SALE_ONLY' ? 'Không áp dụng' : 'Nhập giá thuê'}
                          step={500}
                          type="number"
                          value={line.availability === 'SALE_ONLY' ? '' : line.rentalRate > 0 ? line.rentalRate : ''}
                        />
                      </td>
                      <td className="px-3 py-3.5 min-w-38">
                        <SelectBox
                          disabled={!canEditPricing}
                          hideLabel
                          label={`Kênh sử dụng ${line.titleName}`}
                          onChange={(val) => onUpdateLine(line.id, { availability: val })}
                          options={AVAILABILITY_OPTIONS}
                          searchable={false}
                          value={line.availability}
                        />
                      </td>
                      <td className="px-3 py-3.5 font-mono text-slate-600">{barcodeRangeText}</td>
                      <td className="px-4 py-3.5">
                        {line.status === 'AVAILABLE' ? (
                          <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                            Khả dụng (AVAILABLE)
                          </span>
                        ) : line.status === 'BARCODE_GENERATED' ? (
                          <span className="inline-flex rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 border border-indigo-200">
                            Đã sinh Barcode
                          </span>
                        ) : receiptStage === 'CANCELLED' ? (
                          <span className="text-slate-500">Đã hủy</span>
                        ) : (
                          <span className="text-slate-500">Chờ hoàn tất nhập</span>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-xs text-indigo-950">
          Bản sách tiếp tục ở trạng thái Chờ hoàn tất nhập cho đến khi xác nhận đầy đủ Giá bán niêm yết. Chưa được bán hoặc cho thuê tại POS.
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            disabled={!canEditDraft || isBusy || lines.length === 0}
            onClick={onConfirmGenerateBarcodes}
            type="button"
            variant="primary"
          >
            {isCompleting ? 'Đang sinh Barcode...' : 'Xác nhận nhập kho & Sinh Barcode'}
          </Button>
          <Button
            disabled={!canPrintBarcodes}
            onClick={onOpenPrintModal}
            type="button"
            variant="outline"
          >
            In toàn bộ mã vạch của đợt nhập
          </Button>
        </div>
      </Card>

      <Card bodyClassName="space-y-3.5" padding="lg">
        <h2 className="text-sm font-bold text-slate-900">Hoàn tất giá bán niêm yết</h2>
        <div className="flex flex-wrap items-center gap-4">
          <Button
            disabled={!canActivate || isBusy || receiptStage !== 'BARCODE_READY'}
            onClick={onActivateAvailable}
            type="button"
            variant="secondary"
          >
            {isActivating ? 'Đang kích hoạt...' : 'Xác nhận giá bán → Chuyển Khả dụng'}
          </Button>
          <p className="text-xs text-slate-500 flex-1">
            Chỉ bật sau khi phiếu đã sinh Barcode. Xác nhận giá bán cho đủ {totalCopies} bản để mở bán / cho thuê.
          </p>
        </div>
      </Card>

      {canPrintBarcodes && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 p-4 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold text-emerald-800">Trạng thái phiếu nhập ({activeReceiptCode})</p>
            <p className="mt-1">
              Phiếu nhập đã xác nhận thành công. Đã sinh <strong>{totalCopies} mã CopyBarcode</strong> trong cơ sở dữ liệu.
            </p>
          </div>
          <button
            className="font-bold text-emerald-700 hover:underline inline-flex items-center gap-1"
            onClick={onOpenPrintModal}
            type="button"
          >
            <Printer className="h-4 w-4" />
            Chuyển sang In nhãn Barcode ngay →
          </button>
        </div>
      )}
    </>
  )
}
