import { useState } from 'react'
import { Button } from '@/components/common'
import { useApprovalsQuery } from '@/features/approvals/approvals.hook'
import {
  approvalStatusMeta,
  copyStatusLabel,
  formatDateTime,
  varianceMeta,
} from '@/features/approvals/approvals.presentation'
import type { InventoryVarianceType } from '@/features/approvals/approvals.type'
import { CatalogDialog } from '../CatalogDialog'

type VarianceFilter = InventoryVarianceType | ''

const VARIANCE_FILTERS: { value: VarianceFilter; label: string }[] = [
  { value: '', label: 'Tất cả' },
  { value: 'MISSING', label: 'Thiếu sách' },
  { value: 'DAMAGED', label: 'Hư hỏng' },
  { value: 'UNEXPECTED_STATUS', label: 'Sai trạng thái' },
]

const PAGE_SIZE = 10

type AdjustmentRequestsModalProps = {
  onClose: () => void
  onNavigateApprovals: () => void
  onSelectRequest: (requestId: string) => void
}

export function AdjustmentRequestsModal({
  onClose,
  onNavigateApprovals,
  onSelectRequest,
}: AdjustmentRequestsModalProps) {
  const [varianceFilter, setVarianceFilter] = useState<VarianceFilter>('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const {
    data: pageResult,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useApprovalsQuery({
    page,
    pageSize: PAGE_SIZE,
    search: search.trim() || undefined,
    varianceType: varianceFilter || undefined,
  })

  const items = pageResult?.items ?? []
  const totalCount = pageResult?.totalCount ?? 0
  const totalPages = Math.max(1, pageResult?.totalPages ?? 1)
  const currentPage = Math.min(page, totalPages)

  return (
    <CatalogDialog
      onClose={onClose}
      size="lg"
      title={`Đề nghị điều chỉnh kho đã lập (${totalCount})`}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {VARIANCE_FILTERS.map((filter) => (
              <button
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  varianceFilter === filter.value
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
                key={filter.value || 'ALL'}
                onClick={() => {
                  setVarianceFilter(filter.value)
                  setPage(1)
                }}
                type="button"
              >
                {filter.label}
              </button>
            ))}
          </div>

          <input
            aria-label="Tìm mã yêu cầu, barcode hoặc tên sách"
            className="w-64 rounded-lg border border-slate-300 py-1.5 px-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-hidden"
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
            placeholder="Tìm mã yêu cầu, barcode, tên sách..."
            type="search"
            value={search}
          />
        </div>

        {isError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center justify-between gap-3" role="alert">
            <span>Không tải được danh sách đề nghị điều chỉnh kho.</span>
            <button
              className="font-bold text-rose-700 underline hover:text-rose-900"
              onClick={() => void refetch()}
              type="button"
            >
              Thử lại
            </button>
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold">
              <tr>
                <th className="px-4 py-2.5 text-left" scope="col">Mã yêu cầu</th>
                <th className="px-4 py-2.5 text-left" scope="col">Barcode / Đầu sách</th>
                <th className="px-4 py-2.5 text-left" scope="col">Sai lệch</th>
                <th className="px-4 py-2.5 text-left" scope="col">Trạng thái đề xuất</th>
                <th className="px-4 py-2.5 text-left" scope="col">Giải trình</th>
                <th className="px-4 py-2.5 text-left" scope="col">Ngày gửi</th>
                <th className="px-4 py-2.5 text-left" scope="col">Xử lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td className="px-4 py-10 text-center text-slate-400" colSpan={7}>
                    Đang tải dữ liệu...
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td className="px-4 py-10 text-center text-rose-600" colSpan={7}>
                    Vui lòng nhấn &ldquo;Thử lại&rdquo; để tải danh sách.
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td className="px-4 py-10 text-center text-slate-500" colSpan={7}>
                    Chưa có đề nghị điều chỉnh nào phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr
                    className="cursor-pointer hover:bg-indigo-50/40"
                    key={item.id}
                    onClick={() => onSelectRequest(item.id)}
                  >
                    <td className="px-4 py-3 font-mono font-bold text-indigo-700 whitespace-nowrap">
                      {item.requestCode}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono font-semibold text-slate-900 block">{item.copyBarcode}</span>
                      <span className="text-slate-600 text-[11px] block">{item.titleName}</span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] ${varianceMeta(item.varianceType).className}`}>
                        {varianceMeta(item.varianceType).label}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                      {copyStatusLabel(item.originalStatus)} →{' '}
                      <strong className="text-indigo-700">{copyStatusLabel(item.requestedStatus)}</strong>
                    </td>
                    <td className="px-4 py-3 max-w-xs truncate text-slate-600" title={item.reason}>
                      {item.reason}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                      {formatDateTime(item.requestedAt)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${approvalStatusMeta(item.status).className}`}>
                        {approvalStatusMeta(item.status).label}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {!isLoading && !isError && totalCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Trang <strong className="text-slate-900">{currentPage}</strong> / {totalPages} · Tổng{' '}
              <strong className="text-slate-900">{totalCount}</strong> đề nghị
            </span>
            <div className="flex gap-1.5">
              <Button
                disabled={currentPage <= 1 || isFetching}
                onClick={() => setPage(Math.max(1, currentPage - 1))}
                size="sm"
                type="button"
                variant="outline"
              >
                Trang trước
              </Button>
              <Button
                disabled={currentPage >= totalPages || isFetching}
                onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
                size="sm"
                type="button"
                variant="outline"
              >
                Trang sau
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <Button onClick={onNavigateApprovals} type="button" variant="outline">
            Mở Trung tâm Phê duyệt →
          </Button>
          <Button onClick={onClose} type="button" variant="ghost">
            Đóng
          </Button>
        </div>
      </div>
    </CatalogDialog>
  )
}
