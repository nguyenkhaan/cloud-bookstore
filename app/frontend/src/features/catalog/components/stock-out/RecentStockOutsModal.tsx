import type { ReactNode } from 'react'
import { Button, SearchInput, SelectBox } from '@/components/common'
import type { StockOutDetail, StockReceiptStatus } from '../../catalog.type'
import { CatalogDialog } from '../CatalogDialog'
import { formatDateTimeVi, formatVnd, stockOutStatusBadgeMeta } from './stock-out.utils'

type RecentStockOutsModalProps = {
  activeSlipId: string | null
  isError?: boolean
  isLoading: boolean
  onClose: () => void
  onRetry?: () => void
  onSelectSlip: (slip: StockOutDetail) => void
  slips: readonly StockOutDetail[]
  totalCount: number
  pagination?: ReactNode
  search: string
  onSearchChange: (value: string) => void
  status: StockReceiptStatus | ''
  onStatusChange: (value: StockReceiptStatus | '') => void
}

export function RecentStockOutsModal({
  activeSlipId,
  isError = false,
  isLoading,
  onClose,
  onRetry,
  onSelectSlip,
  slips,
  totalCount,
  pagination,
  search,
  onSearchChange,
  status,
  onStatusChange,
}: RecentStockOutsModalProps) {
  return (
    <CatalogDialog
      onClose={onClose}
      size="lg"
      title={`Phiếu xuất kho (${totalCount})`}
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <SearchInput label="Tìm phiếu (mã, lý do)" value={search} onChange={(event) => onSearchChange(event.target.value)} />
          <SelectBox
            label="Trạng thái"
            searchable={false}
            value={status}
            options={[
              { value: '', label: 'Tất cả trạng thái' },
              { value: 'PENDING_APPROVAL', label: 'Chờ duyệt' },
              { value: 'APPROVED', label: 'Đã duyệt' },
              { value: 'COMPLETED', label: 'Đã xuất kho' },
              { value: 'REJECTED', label: 'Từ chối' },
              { value: 'CANCELLED', label: 'Đã hủy' },
            ]}
            onChange={(value) => onStatusChange(value as StockReceiptStatus | '')}
          />
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full divide-y divide-slate-100 text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold">
              <tr>
                <th className="px-4 py-3 text-left" scope="col">Mã phiếu / Loại xuất</th>
                <th className="px-4 py-3 text-left" scope="col">Ngày lập</th>
                <th className="px-4 py-3 text-right" scope="col">Số lượng</th>
                <th className="px-4 py-3 text-right" scope="col">Tổng giá vốn</th>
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
              ) : isError ? (
                <tr>
                  <td className="px-4 py-8 text-center text-rose-700" colSpan={5}>
                    <div className="space-y-2">
                      <p>Không thể tải danh sách phiếu xuất kho.</p>
                      {onRetry && (
                        <Button onClick={onRetry} size="sm" type="button" variant="outline">
                          Thử lại
                        </Button>
                      )}
                    </div>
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
                        <button className="block rounded text-left font-mono font-bold text-slate-900 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600" onClick={(event) => { event.stopPropagation(); onSelectSlip(slip) }} type="button">{slip.code}</button>
                        <span className="text-slate-600">{slip.stockOutTypeLabel}</span>
                      </td>
                      <td className="px-4 py-3.5 text-slate-500">{formatDateTimeVi(slip.createdAt)}</td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-700">{slip.copyCount} bản sách</td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-medium text-slate-800">{formatVnd(slip.totalCost)}</td>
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
          {pagination}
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
