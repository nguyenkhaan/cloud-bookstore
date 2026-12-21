import { useEffect, useRef } from 'react'
import { Button } from '@/components/common'
import { formatVnd } from '@/features/approvals/approvals.presentation'
import { availabilityLabel } from '../../catalog.presentation'
import type { CopyAvailability, CopyStatus } from '../../catalog.type'
import { CopyStatusBadge } from '../CatalogStatusBadge'
import {
  formatScannedTitle,
  type InventoryCopyInput,
  type SelectedInventoryCopy,
} from './inventory-check.utils'

type InventoryCatalogTableProps = {
  canCreateRequest: boolean
  copies: readonly InventoryCopyInput[]
  currentPage: number
  isError: boolean
  isFetching: boolean
  isLoading: boolean
  lastScannedCopyId: string | null
  onChangePage: (nextPage: number) => void
  onCreateRequestForCopy: (copy: InventoryCopyInput) => void
  onOpenLifecycle: (copyId: string) => void
  onRetry: () => void
  onToggleAllVisible: (shouldSelect: boolean) => void
  onToggleCopy: (copy: InventoryCopyInput) => void
  selectedMap: Record<string, SelectedInventoryCopy>
  showSelectedOnly: boolean
  totalCount: number
  totalPages: number
}

export function InventoryCatalogTable({
  canCreateRequest,
  copies,
  currentPage,
  isError,
  isFetching,
  isLoading,
  lastScannedCopyId,
  onChangePage,
  onCreateRequestForCopy,
  onOpenLifecycle,
  onRetry,
  onToggleAllVisible,
  onToggleCopy,
  selectedMap,
  showSelectedOnly,
  totalCount,
  totalPages,
}: InventoryCatalogTableProps) {
  const highlightedRowRef = useRef<HTMLTableRowElement | null>(null)

  useEffect(() => {
    if (!lastScannedCopyId) return
    highlightedRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [lastScannedCopyId, currentPage, copies])

  const allVisibleSelected =
    copies.length > 0 && copies.every((copy) => Boolean(selectedMap[copy.id]))

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 text-slate-600 font-semibold">
            <tr>
              <th className="w-10 px-3 py-3 text-center" scope="col">
                <input
                  aria-label="Chọn tất cả bản sách trên trang này"
                  checked={allVisibleSelected}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
                  disabled={copies.length === 0}
                  onChange={(e) => onToggleAllVisible(e.target.checked)}
                  type="checkbox"
                />
              </th>
              <th className="px-4 py-3 text-left" scope="col">CopyBarcode / Đầu sách</th>
              <th className="px-3 py-3 text-left" scope="col">Thể loại / Bộ sách</th>
              <th className="px-3 py-3 text-left" scope="col">Kệ</th>
              <th className="px-3 py-3 text-left" scope="col">Trạng thái & Kênh</th>
              <th className="px-3 py-3 text-left" scope="col">Giá bán / Thuê</th>
              <th className="px-4 py-3 text-right" scope="col">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoading ? (
              <tr>
                <td className="px-4 py-10 text-center text-slate-400" colSpan={7}>
                  Đang tải toàn bộ danh mục kho sách...
                </td>
              </tr>
            ) : isError ? (
              <tr>
                <td className="px-4 py-10 text-center text-rose-700" colSpan={7}>
                  Không tải được danh sách bản sách trong kho.{' '}
                  <button
                    className="font-bold underline hover:text-rose-900"
                    onClick={onRetry}
                    type="button"
                  >
                    Thử lại
                  </button>
                </td>
              </tr>
            ) : copies.length === 0 ? (
              <tr>
                <td className="px-4 py-10 text-center text-slate-500" colSpan={7}>
                  {showSelectedOnly
                    ? 'Chưa có bản sách nào được tick chọn. Quét CopyBarcode hoặc đánh dấu ở bảng toàn kho.'
                    : 'Không tìm thấy bản sách nào phù hợp bộ lọc hiện tại.'}
                </td>
              </tr>
            ) : (
              copies.map((copy) => {
                const isSelected = Boolean(selectedMap[copy.id])
                const isJustScanned = copy.id === lastScannedCopyId
                const titleDisplay = formatScannedTitle(copy.titleName, copy.volumeLabel)

                return (
                  <tr
                    className={
                      isJustScanned
                        ? 'bg-emerald-50/80 ring-2 ring-inset ring-emerald-400/70 transition-colors'
                        : isSelected
                          ? 'bg-indigo-50/50 transition-colors'
                          : 'hover:bg-slate-50/70 transition-colors'
                    }
                    data-copy-id={copy.id}
                    key={copy.id}
                    ref={isJustScanned ? highlightedRowRef : undefined}
                  >
                    <td className="px-3 py-3 text-center align-top">
                      <input
                        aria-label={`Chọn bản sách ${copy.copyBarcode}`}
                        checked={isSelected}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
                        onChange={() => onToggleCopy(copy)}
                        type="checkbox"
                      />
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-indigo-700">{copy.copyBarcode}</span>
                      </div>
                      <span className="mt-0.5 block font-semibold text-slate-900">{titleDisplay}</span>
                    </td>
                    <td className="px-3 py-3 align-top space-y-0.5 text-slate-600">
                      <span className="block font-medium text-slate-700">
                        {copy.categoryName || 'Chưa phân loại'}
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        {copy.seriesName || 'Sách độc lập'}
                      </span>
                    </td>
                    <td className="px-3 py-3 align-top font-mono text-slate-600">
                      {copy.shelfCode || '—'}
                    </td>
                    <td className="px-3 py-3 align-top space-y-1">
                      <div>
                        <CopyStatusBadge status={copy.status as CopyStatus} />
                      </div>
                      {copy.availability && (
                        <span className="block text-[11px] text-slate-500">
                          {availabilityLabel(copy.availability as CopyAvailability)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top whitespace-nowrap space-y-0.5">
                      <span className="block font-semibold text-slate-800">
                        {formatVnd(copy.sellingPrice)}
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        Thuê: {copy.rentalRate != null ? `${formatVnd(copy.rentalRate)}/ngày` : '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {canCreateRequest && (
                          <Button
                            onClick={() => onCreateRequestForCopy(copy)}
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            Lập đề nghị
                          </Button>
                        )}
                        <button
                          className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                          onClick={() => onOpenLifecycle(copy.id)}
                          type="button"
                        >
                          Lịch sử 360°
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {!isLoading && !isError && totalCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span>
            Trang <strong className="text-slate-900">{currentPage}</strong> / {totalPages} · Hiển thị{' '}
            <strong className="text-slate-900">{copies.length}</strong> /{' '}
            <strong className="text-slate-900">{totalCount}</strong> bản sách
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
    </div>
  )
}
