import type { ReactNode } from 'react'
import { Button, SearchInput, SelectBox } from '@/components/common'
import type { StockReceiptStatus, StockReceiptSummary } from '../../catalog.type'
import { CatalogDialog } from '../CatalogDialog'
import { formatDateVi, formatVnd, receiptStatusBadgeMeta } from './stock-receipts.utils'

export type RecentReceiptsFilterMode = 'supplier' | 'all_suppliers' | 'buyback'

type RecentStockReceiptsModalProps = {
  activeReceiptId: string | null
  activeSupplierLabel: string
  filterMode: RecentReceiptsFilterMode
  isLoading: boolean
  onChangeFilterMode: (mode: RecentReceiptsFilterMode) => void
  onClose: () => void
  onSelectReceipt: (receiptId: string) => void
  receipts: readonly StockReceiptSummary[]
  totalCount: number
  pagination?: ReactNode
  search: string
  onSearchChange: (value: string) => void
  status: StockReceiptStatus | ''
  onStatusChange: (value: StockReceiptStatus | '') => void
}

export function RecentStockReceiptsModal({
  activeReceiptId,
  activeSupplierLabel,
  filterMode,
  isLoading,
  onChangeFilterMode,
  onClose,
  onSelectReceipt,
  receipts,
  totalCount,
  pagination,
  search,
  onSearchChange,
  status,
  onStatusChange,
}: RecentStockReceiptsModalProps) {
  const isFilteringBySupplier = filterMode === 'supplier'
  const isBuybackMode = filterMode === 'buyback'

  return (
    <CatalogDialog
      onClose={onClose}
      size="lg"
      title={`Phiếu nhập (${totalCount})`}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            {isFilteringBySupplier && activeSupplierLabel && (
              <p className="text-xs font-semibold text-indigo-700">
                Đang lọc theo: {activeSupplierLabel}
              </p>
            )}
          </div>

          <div
            aria-label="Phạm vi lọc phiếu nhập"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs"
            role="group"
          >
            <button
              aria-pressed={isFilteringBySupplier}
              className={`rounded-md px-2.5 py-1 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                isFilteringBySupplier
                  ? 'bg-white text-indigo-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              disabled={!activeSupplierLabel}
              onClick={() => onChangeFilterMode('supplier')}
              type="button"
            >
              Chỉ NCC đang chọn
            </button>
            <button
              aria-pressed={filterMode === 'all_suppliers'}
              className={`rounded-md px-2.5 py-1 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                filterMode === 'all_suppliers'
                  ? 'bg-white text-indigo-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              onClick={() => onChangeFilterMode('all_suppliers')}
              type="button"
            >
              Tất cả NCC
            </button>
            <button
              aria-pressed={isBuybackMode}
              className={`rounded-md px-2.5 py-1 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                isBuybackMode
                  ? 'bg-white text-indigo-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              onClick={() => onChangeFilterMode('buyback')}
              type="button"
            >
              Thu mua từ khách
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <SearchInput label="Tìm phiếu (mã, ghi chú)" value={search} onChange={(event) => onSearchChange(event.target.value)} />
          <SelectBox
            label="Trạng thái"
            searchable={false}
            value={status}
            options={[
              { value: '', label: 'Tất cả trạng thái' },
              { value: 'DRAFT', label: 'Bản nháp' },
              { value: 'PENDING_APPROVAL', label: 'Chờ duyệt' },
              { value: 'COMPLETED', label: 'Hoàn tất' },
              { value: 'CANCELLED', label: 'Đã hủy' },
            ]}
            onChange={(value) => onStatusChange(value as StockReceiptStatus | '')}
          />
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full divide-y divide-slate-100 text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold">
              <tr>
                <th className="px-4 py-3 text-left" scope="col">Mã phiếu / NCC</th>
                <th className="px-4 py-3 text-left" scope="col">Ngày nhập</th>
                <th className="px-4 py-3 text-right" scope="col">Số lượng</th>
                <th className="px-4 py-3 text-right" scope="col">Giá trị</th>
                <th className="px-4 py-3 text-left" scope="col">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td className="px-4 py-8 text-center text-slate-400" colSpan={5}>
                    Đang tải danh sách phiếu nhập...
                  </td>
                </tr>
              ) : receipts.length === 0 ? (
                <tr>
                  <td className="px-4 py-8 text-center text-slate-400" colSpan={5}>
                    {isBuybackMode
                      ? 'Chưa có phiếu thu mua từ khách hàng nào.'
                      : isFilteringBySupplier
                        ? 'Nhà cung cấp này chưa có phiếu nhập kho nào.'
                        : 'Chưa có phiếu nhập kho nào.'}
                  </td>
                </tr>
              ) : (
                receipts.map((rec) => {
                  const badge = receiptStatusBadgeMeta(rec.status)
                  return (
                    <tr
                      className={`cursor-pointer transition hover:bg-slate-50/70 ${
                        activeReceiptId === rec.id ? 'bg-indigo-50/60' : ''
                      }`}
                      key={rec.id}
                      onClick={() => onSelectReceipt(rec.id)}
                    >
                      <td className="px-4 py-3.5">
                        <button className="block rounded text-left font-mono font-bold text-slate-900 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600" onClick={(event) => { event.stopPropagation(); onSelectReceipt(rec.id) }} type="button">{rec.code}</button>
                        <span className="text-slate-600">{rec.supplierName ?? 'Nhà cung cấp'}</span>
                      </td>
                      <td className="px-4 py-3.5 text-slate-500">{formatDateVi(rec.createdAt)}</td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-700">
                        {rec.totalCopies} cuốn ({rec.generatedCopyCount} mã vạch)
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-medium text-slate-800">{formatVnd(rec.totalAmount)}</td>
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
