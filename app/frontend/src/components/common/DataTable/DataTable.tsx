import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { Button } from '../Button'

export type DataTableColumn<Row> = {
  key: string
  header: ReactNode
  render: (row: Row) => ReactNode
  /** Numbers and money are right-aligned with tabular figures. */
  align?: 'left' | 'right' | 'center'
  className?: string
  headerClassName?: string
}

export type DataTableProps<Row> = {
  columns: readonly DataTableColumn<Row>[]
  rows: readonly Row[]
  getRowKey: (row: Row) => string
  /** Accessible name of the table, e.g. "Danh sách khách hàng". */
  caption: string
  isLoading?: boolean
  error?: string | null
  onRetry?: () => void
  emptyMessage?: ReactNode
  /** Recovery for an empty result, e.g. a "Xóa bộ lọc" button. */
  emptyAction?: ReactNode
  /** Search and filters, rendered above the rows inside the same frame. */
  toolbar?: ReactNode
  /** Rendered under the rows, usually a `<Pagination />`. */
  footer?: ReactNode
  className?: string
}

const alignClass = { left: 'text-left', right: 'text-right tabular-nums', center: 'text-center' } as const

/**
 * The app's list table: one bordered frame, a quiet unfilled header, 12px body text like every
 * other table in the portal, and loading / error / empty states inside the frame so the page
 * layout never jumps. Wide tables scroll horizontally inside the frame, never the page.
 */
export function DataTable<Row>({
  caption,
  className,
  columns,
  emptyAction,
  emptyMessage = 'Chưa có dữ liệu.',
  error,
  footer,
  getRowKey,
  isLoading = false,
  onRetry,
  rows,
  toolbar,
}: DataTableProps<Row>) {
  const message = (content: ReactNode) => (
    <tr>
      <td className="px-4 py-12 text-center" colSpan={columns.length}>{content}</td>
    </tr>
  )

  const body = isLoading
    ? Array.from({ length: 6 }, (_, index) => (
        <tr aria-hidden="true" key={`loading-${index}`}>
          {columns.map((column) => (
            <td className="px-4 py-3.5" key={column.key}>
              <span className="block h-3.5 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
            </td>
          ))}
        </tr>
      ))
    : error
      ? message(
          <>
            <p className="text-sm text-rose-700" role="alert">{error}</p>
            {onRetry && <Button className="mt-3" onClick={onRetry} size="sm" type="button" variant="outline">Thử lại</Button>}
          </>,
        )
      : rows.length === 0
        ? message(
            <>
              <p className="text-sm text-slate-600">{emptyMessage}</p>
              {emptyAction && <div className="mt-3">{emptyAction}</div>}
            </>,
          )
        : rows.map((row) => (
            <tr className="transition-colors hover:bg-slate-50 motion-reduce:transition-none" key={getRowKey(row)}>
              {columns.map((column) => (
                <td className={cn('px-4 py-3 align-middle text-slate-700', alignClass[column.align ?? 'left'], column.className)} key={column.key}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))

  return (
    <section aria-label={caption} className={cn('min-w-0 rounded-2xl border border-slate-200 bg-white', className)}>
      {toolbar && <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">{toolbar}</div>}
      <div className="overflow-x-auto">
        <table aria-busy={isLoading} className="min-w-full text-xs">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-slate-200">
              {columns.map((column) => (
                <th
                  className={cn(
                    'whitespace-nowrap px-4 py-2.5 text-[11px] font-semibold text-slate-500',
                    alignClass[column.align ?? 'left'],
                    column.headerClassName,
                  )}
                  key={column.key}
                  scope="col"
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">{body}</tbody>
        </table>
      </div>
      {footer}
    </section>
  )
}
