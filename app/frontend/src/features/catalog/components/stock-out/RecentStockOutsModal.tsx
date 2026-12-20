import { Button } from '@/components/common'
import type { StockOutDetail } from '../../catalog.type'
import { CatalogDialog } from '../CatalogDialog'
import { formatDateTimeVi, formatVnd, stockOutStatusBadgeMeta } from './stock-out.utils'

type RecentStockOutsModalProps = {
  activeSlipId: string | null
  isLoading: boolean
  onClose: () => void
  onSelectSlip: (slip: StockOutDetail) => void
  slips: readonly StockOutDetail[]
}

export function RecentStockOutsModal({
  activeSlipId,
  isLoading,
  onClose,
  onSelectSlip,
  slips,
}: RecentStockOutsModalProps) {
  return (
    <CatalogDialog
      onClose={onClose}
      size="lg"
      title={`Phiếu xuất kho gần đây (${slips.length})`}
    >
      <div className="space-y-4">
        <p className="text-xs text-slate-500">
          Nhấn vào một phiếu bất kỳ để xem chi tiết, bằng chứng hiện trạng và lịch sử xử lý.
        </p>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full divide-y divide-slate-100 text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold">
              <tr>
                <th className="px-4 py-3 text-left" scope="col">Mã phiếu / Loại xuất</th>
                <th className="px-4 py-3 text-left" scope="col">Ngày lập</th>
                <th className="px-4 py-3 text-left" scope="col">Số lượng</th>
                <th className="px-4 py-3 text-left" scope="col">Tổng giá vốn</th>
                <th className="px-4 py-3 text-left" scope="col">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td className="px-4 py-8 text-center text-slate-400" colSpan={5}>
                    Đang tải danh sách phiếu xuất kho...
                  </td>
                </tr>
              ) : slips.length === 0 ? (
                <tr>
                  <td className="px-4 py-8 text-center text-slate-400" colSpan={5}>
                    Chưa có phiếu xuất kho nào.
                  </td>
                </tr>
              ) : (
                slips.map((slip) => {
                  const badge = stockOutStatusBadgeMeta(slip.status)
                  return (
                    <tr
                      className={`cursor-pointer transition hover:bg-slate-50/70 ${
                        activeSlipId === slip.id ? 'bg-indigo-50/60' : ''
                      }`}
                      key={slip.id}
                      onClick={() => onSelectSlip(slip)}
                    >
                      <td className="px-4 py-3.5">
                        <span className="font-mono font-bold text-slate-900 block">{slip.code}</span>
                        <span className="text-slate-600">{slip.stockOutTypeLabel}</span>
                      </td>
                      <td className="px-4 py-3.5 text-slate-500">{formatDateTimeVi(slip.createdAt)}</td>
                      <td className="px-4 py-3.5 text-slate-700">{slip.copyCount} bản sách</td>
                      <td className="px-4 py-3.5 font-medium text-slate-800">{formatVnd(slip.totalCost)}</td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end border-t border-slate-100 pt-3">
          <Button onClick={onClose} type="button" variant="ghost">
            Đóng
          </Button>
        </div>
      </div>
    </CatalogDialog>
  )
}
