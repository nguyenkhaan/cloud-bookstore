import type { FormEvent } from 'react'
import { Button, Card, TextField } from '@/components/common'
import type { EditionStockAlertItem } from '../../catalog.type'
import {
  blockNonDigitKeys,
  formatEditionDisplay,
  formatPreferredSupplierDisplay,
  sanitizeDigitsOnly,
} from './stock-alerts.utils'

type StockAlertThresholdFormCardProps = {
  displayMinRental: string
  displayMinSale: string
  isPending: boolean
  onChangeMinRental: (value: string) => void
  onChangeMinSale: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  selectedEdition: EditionStockAlertItem
}

export function StockAlertThresholdFormCard({
  displayMinRental,
  displayMinSale,
  isPending,
  onChangeMinRental,
  onChangeMinSale,
  onSubmit,
  selectedEdition,
}: StockAlertThresholdFormCardProps) {
  const preferredSupplierDisplay = formatPreferredSupplierDisplay(
    selectedEdition.preferredSupplierCode,
    selectedEdition.preferredSupplierName,
  )

  return (
    <Card bodyClassName="space-y-5" padding="lg">
      <div>
        <h2 className="text-sm font-bold text-slate-900">Cấu hình ngưỡng tồn cho ấn bản</h2>
        <p className="mt-1 text-xs font-bold text-slate-900">
          Đang chọn: {formatEditionDisplay(selectedEdition)}
        </p>
        <p className="mt-0.5 font-mono text-xs font-bold text-slate-700">
          ISBN {selectedEdition.isbn ?? 'Chưa cập nhật'}
        </p>
      </div>

      <form className="space-y-4" onSubmit={onSubmit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            inputMode="numeric"
            label="Tồn an toàn kênh Bán *"
            onChange={(e) => onChangeMinSale(sanitizeDigitsOnly(e.target.value))}
            onKeyDown={blockNonDigitKeys}
            pattern="[0-9]*"
            placeholder="Nhập số nguyên >= 0"
            required
            type="text"
            value={displayMinSale}
          />
          <TextField
            inputMode="numeric"
            label="Tồn an toàn kênh Thuê *"
            onChange={(e) => onChangeMinRental(sanitizeDigitsOnly(e.target.value))}
            onKeyDown={blockNonDigitKeys}
            pattern="[0-9]*"
            placeholder="Nhập số nguyên >= 0"
            required
            type="text"
            value={displayMinRental}
          />
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
          <span className="block text-[11px] font-semibold text-slate-500">Nhà cung cấp nhập gần nhất</span>
          <span className="mt-0.5 block font-semibold text-slate-800">{preferredSupplierDisplay}</span>
        </div>

        <div className="pt-1">
          <Button disabled={isPending} type="submit" variant="primary">
            {isPending ? 'Đang lưu...' : 'Lưu ngưỡng tồn'}
          </Button>
        </div>
      </form>
    </Card>
  )
}
