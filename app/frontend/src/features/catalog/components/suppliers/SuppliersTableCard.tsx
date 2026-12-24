import { Search } from 'lucide-react'
import { Button, Card, SelectBox } from '@/components/common'
import type { SupplierItem } from '../../catalog.type'
import {
  DEBT_FILTER_OPTIONS,
  STATUS_FILTER_OPTIONS,
  formatSupplierVnd,
  type SupplierDebtFilter,
  type SupplierStatusFilter,
} from './suppliers.utils'

type SuppliersTableCardProps = {
  currentPage: number
  debtFilter: SupplierDebtFilter
  error: unknown
  isFetching: boolean
  isLoading: boolean
  onChangeDebtFilter: (value: SupplierDebtFilter) => void
  onChangePage: (page: number) => void
  onChangeSearch: (value: string) => void
  onChangeStatusFilter: (value: SupplierStatusFilter) => void
  onSelectSupplier: (supplier: SupplierItem) => void
  search: string
  selectedSupplierId?: string
  statusFilter: SupplierStatusFilter
  suppliers: readonly SupplierItem[]
  totalPages: number
  totalSuppliers: number
}

export function SuppliersTableCard({
  currentPage,
  debtFilter,
  error,
  isFetching,
  isLoading,
  onChangeDebtFilter,
  onChangePage,
  onChangeSearch,
  onChangeStatusFilter,
  onSelectSupplier,
  search,
  selectedSupplierId,
  statusFilter,
  suppliers,
  totalPages,
  totalSuppliers,
}: SuppliersTableCardProps) {
  return (
    <Card className="overflow-hidden" padding="none">
      <div className="space-y-4 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Danh sách nhà cung cấp</h2>
          <span className="text-xs text-slate-500">{totalSuppliers} đối tác</span>
        </div>

        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_190px_190px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
            <input
              aria-label="Tìm nhà cung cấp"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-4 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-hidden"
              onChange={(e) => onChangeSearch(e.target.value)}
              placeholder="Tên NCC, mã số thuế, số điện thoại..."
              type="search"
              value={search}
            />
          </div>

          <SelectBox
            hideLabel
            label="Lọc trạng thái hợp tác"
            onChange={onChangeStatusFilter}
            options={STATUS_FILTER_OPTIONS}
            searchable={false}
            value={statusFilter}
          />

          <SelectBox
            hideLabel
            label="Lọc công nợ"
            onChange={onChangeDebtFilter}
            options={DEBT_FILTER_OPTIONS}
            searchable={false}
            value={debtFilter}
          />
        </div>
      </div>

      <div className="overflow-x-auto border-t border-slate-100">
        <table className="min-w-full divide-y divide-slate-100 text-xs">
          <thead className="bg-slate-50/90 text-slate-600 font-semibold">
            <tr>
              <th className="px-5 py-3 text-left" scope="col">Đối tác / Mã</th>
              <th className="px-4 py-3 text-left" scope="col">Số điện thoại & Địa chỉ</th>
              <th className="px-4 py-3 text-left" scope="col">Mã số thuế</th>
              <th className="px-4 py-3 text-left" scope="col">Tổng giá trị nhập</th>
              <th className="px-4 py-3 text-left" scope="col">Đang xử lý</th>
              <th className="px-5 py-3 text-left" scope="col">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoading ? (
              <tr>
                <td className="px-5 py-10 text-center text-slate-400" colSpan={6}>
                  Đang tải danh sách nhà cung cấp...
                </td>
              </tr>
            ) : error ? (
              <tr>
                <td className="px-5 py-10 text-center text-rose-700" colSpan={6}>
                  {error instanceof Error ? error.message : 'Không thể tải danh sách nhà cung cấp.'}
                </td>
              </tr>
            ) : suppliers.length === 0 ? (
              <tr>
                <td className="px-5 py-10 text-center text-slate-500" colSpan={6}>
                  Không có nhà cung cấp khớp bộ lọc.
                </td>
              </tr>
            ) : (
              suppliers.map((supplier) => {
                const isSelected = selectedSupplierId === supplier.id
                return (
                  <tr
                    className={`cursor-pointer transition ${
                      isSelected ? 'bg-indigo-50/60' : 'hover:bg-slate-50/80'
                    }`}
                    key={supplier.id}
                    onClick={() => onSelectSupplier(supplier)}
                  >
                    <td className="px-5 py-4 font-bold text-slate-900">
                      {supplier.name} - <span className="font-mono text-indigo-700">{supplier.code}</span>
                    </td>
                    <td className="px-4 py-4 text-slate-600">
                      {[supplier.phone, supplier.address].filter(Boolean).join(' - ') || '—'}
                    </td>
                    <td className="px-4 py-4 font-mono text-slate-600">{supplier.taxCode || '—'}</td>
                    <td className="px-4 py-4 text-slate-700 font-medium">
                      {formatSupplierVnd(supplier.totalImportAmount)}
                    </td>
                    <td className="px-4 py-4 font-semibold text-slate-700">
                      {formatSupplierVnd(supplier.pendingAmount)}
                      {supplier.pendingReceiptCount > 0 ? ` (${supplier.pendingReceiptCount} phiếu)` : ''}
                    </td>
                    <td className="px-5 py-4">
                      {supplier.isActive ? (
                        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                          Đang hợp tác
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 border border-slate-200">
                          Ngừng hợp tác
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {!isLoading && !error && totalSuppliers > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-600">
          <span>
            Trang <strong className="text-slate-900">{currentPage}</strong> / {totalPages} · Hiển thị{' '}
            <strong className="text-slate-900">{suppliers.length}</strong> / {totalSuppliers} đối tác
          </span>
          <div className="flex items-center gap-2">
            <Button
              disabled={currentPage <= 1 || isFetching}
              onClick={() => onChangePage(Math.max(1, currentPage - 1))}
              size="sm"
              type="button"
              variant="outline"
            >
              Trang trước
            </Button>
            <Button
              disabled={currentPage >= totalPages || isFetching}
              onClick={() => onChangePage(Math.min(totalPages, currentPage + 1))}
              size="sm"
              type="button"
              variant="outline"
            >
              Trang sau
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}
