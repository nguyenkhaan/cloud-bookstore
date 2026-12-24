import { Button } from '@/components/common'

type CatalogPaginationProps = {
  entityLabel: string
  isFetching?: boolean
  itemCount: number
  onPageChange: (page: number) => void
  page: number
  totalCount: number
  totalPages: number
}

export function CatalogPagination({
  entityLabel,
  isFetching = false,
  itemCount,
  onPageChange,
  page,
  totalCount,
  totalPages,
}: CatalogPaginationProps) {
  if (totalCount <= 0) return null

  const safeTotalPages = Math.max(1, totalPages)
  const currentPage = Math.min(Math.max(1, page), safeTotalPages)

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-600">
      <span>
        Trang <strong className="text-slate-900">{currentPage}</strong> / {safeTotalPages} · Hiển thị{' '}
        <strong className="text-slate-900">{itemCount}</strong> / {totalCount} {entityLabel}
      </span>
      <div className="flex items-center gap-2">
        <Button
          disabled={currentPage <= 1 || isFetching}
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          size="sm"
          type="button"
          variant="outline"
        >
          Trang trước
        </Button>
        <Button
          disabled={currentPage >= safeTotalPages || isFetching}
          onClick={() => onPageChange(Math.min(safeTotalPages, currentPage + 1))}
          size="sm"
          type="button"
          variant="outline"
        >
          Trang sau
        </Button>
      </div>
    </div>
  )
}
