import { Link } from 'react-router-dom'
import { usePermissions } from '@/hooks/usePermissions'
import { catalogPaths } from '../catalog.route'
import { useBookCopiesPageQuery, useEditionAvailabilityQuery } from '../catalog.hook'
import { formatVnd } from '../catalog.presentation'
import { CopyStatusBadge } from './CatalogStatusBadge'

const PREVIEW_SIZE = 10

/**
 * Copies of an edition shown in place on the title page (spec A3.8), so a copy is two clicks away from the
 * title list: sale/rental counts for the whole edition, then the first copies with links to each one.
 */
export function EditionInlineCopies({ editionId }: { editionId: string }) {
  const { can } = usePermissions()
  const availability = useEditionAvailabilityQuery(editionId, undefined, can('Editions.GetEditionAvailability'))
  const copiesQuery = useBookCopiesPageQuery({ editionId, page: 1, pageSize: PREVIEW_SIZE })
  const copies = copiesQuery.data?.items ?? []
  const total = copiesQuery.data?.totalCount ?? copies.length

  return (
    <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs">
      {availability.data && (
        <p className="text-slate-700">
          Bán được <strong className="tabular-nums text-slate-900">{availability.data.availableForSale}</strong>, thuê được{' '}
          <strong className="tabular-nums text-slate-900">{availability.data.availableForRental}</strong> trên {total} bản.
        </p>
      )}
      {copiesQuery.isPending && <p className="text-slate-600" role="status">Đang tải bản sách…</p>}
      {copiesQuery.isError && (
        <p className="text-rose-700" role="alert">
          Không tải được bản sách. <button type="button" className="underline" onClick={() => void copiesQuery.refetch()}>Thử lại</button>
        </p>
      )}
      {copiesQuery.isSuccess && copies.length === 0 && <p className="text-slate-600">Chưa có bản vật lý.</p>}
      {copies.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {copies.map((copy) => (
            <li key={copy.id}>
              <Link
                to={catalogPaths.copyDetail(copy.id)}
                className="flex min-h-11 flex-wrap items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              >
                <span className="break-all font-mono font-semibold text-slate-900">{copy.copyBarcode}</span>
                <span className="flex items-center gap-2 text-slate-600">
                  Kệ {copy.shelfCode || '—'}, {formatVnd(copy.sellingPrice)}
                  <CopyStatusBadge status={copy.status} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link className="inline-flex min-h-9 items-center font-semibold text-indigo-700 hover:underline" to={catalogPaths.editionDetail(editionId)}>
        {total > PREVIEW_SIZE ? `Xem đủ ${total} bản trên trang ấn bản →` : 'Mở trang ấn bản →'}
      </Link>
    </div>
  )
}
