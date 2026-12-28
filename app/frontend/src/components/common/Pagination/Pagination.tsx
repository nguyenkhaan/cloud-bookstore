import { Button } from '../Button'

export type PaginationProps = {
  page: number
  pageSize: number
  totalCount: number
  totalPages: number
  onPageChange: (page: number) => void
  /** Plural noun for the rows, e.g. "khách hàng". */
  entityLabel: string
  isFetching?: boolean
}

const formatCount = (value: number) => value.toLocaleString('vi-VN')

/** Shows the row range ("21–40 / 1.284 khách hàng") and previous/next page controls. */
export function Pagination({ entityLabel, isFetching = false, onPageChange, page, pageSize, totalCount, totalPages }: PaginationProps) {
  if (totalCount <= 0) return null

  const safeTotalPages = Math.max(1, totalPages)
  const currentPage = Math.min(Math.max(1, page), safeTotalPages)
  const from = (currentPage - 1) * pageSize + 1
  const to = Math.min(totalCount, currentPage * pageSize)

  return (
    <nav
      aria-label={`Phân trang ${entityLabel}`}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-xs text-slate-600"
    >
      <span className="tabular-nums" aria-live="polite">
        <strong className="text-slate-900">{formatCount(from)}–{formatCount(to)}</strong> / {formatCount(totalCount)} {entityLabel}
      </span>
      {safeTotalPages > 1 && (
        <div className="flex items-center gap-2">
          <Button
            disabled={currentPage <= 1 || isFetching}
            onClick={() => onPageChange(currentPage - 1)}
            size="sm"
            type="button"
            variant="outline"
          >
            Trang trước
          </Button>
          <span className="tabular-nums text-slate-700">{currentPage} / {safeTotalPages}</span>
          <Button
            disabled={currentPage >= safeTotalPages || isFetching}
            onClick={() => onPageChange(currentPage + 1)}
            size="sm"
            type="button"
            variant="outline"
          >
            Trang sau
          </Button>
        </div>
      )}
    </nav>
  )
}
