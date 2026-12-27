import { notify } from '@/components/common/Toast'
import { usePermissions } from '@/hooks/usePermissions'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, Card, SelectBox, TextField } from '@/components/common'
import { catalogPaths } from '../catalog.route'
import {
  useCreateTitleMutation,
  useSeriesDetailQuery,
  useSeriesPageQuery,
  useTitlesPageQuery,
} from '../catalog.hook'
import { ActiveBadge } from '../components/CatalogStatusBadge'
import { CatalogPagination } from '../components/CatalogPagination'
import { CatalogWorkspace } from '../components/CatalogWorkspace'
import { TitleCoverStack } from '../components/TitleCoverStack'
import { TitleEditorDialog } from '../components/TitleEditorDialog'
import { TitleRowDeleteAction } from '../components/TitleRowDeleteAction'
import { EmptyState, ErrorState, LoadingRows } from './SeriesListPage'

export default function TitleListPage() {
  const { can } = usePermissions()
  const canCreate = can('BookTitles.CreateTitle')
  const [searchParams, setSearchParams] = useSearchParams()
  // `?q=` comes from the header search (spec A3.8).
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '')
  const [seriesSearch, setSeriesSearch] = useState('')
  const [page, setPage] = useState(1)
  const [isEditorOpen, setIsEditorOpen] = useState(false)
  const seriesId = searchParams.get('seriesId') ?? ''
  const seriesQuery = useSeriesPageQuery({ search: seriesSearch.trim() || undefined, page: 1, pageSize: 20 })
  const selectedSeriesQuery = useSeriesDetailQuery(seriesId)
  const titlesQuery = useTitlesPageQuery({
    search: search.trim() || undefined,
    seriesId: seriesId || undefined,
    page,
    pageSize: 20,
  })
  const createTitle = useCreateTitleMutation()
  const series = useMemo(() => {
    const items = seriesQuery.data?.items ?? []
    const selected = selectedSeriesQuery.data
    if (selected && !items.some((item) => item.id === selected.id)) {
      return [selected, ...items]
    }
    return items
  }, [selectedSeriesQuery.data, seriesQuery.data?.items])
  const titlesPage = titlesQuery.data
  const titles = titlesPage?.items ?? []
  const totalTitlesCount = titlesPage?.totalCount ?? titles.length
  const totalPages = Math.max(1, titlesPage?.totalPages ?? 1)

  const handleSave = async (request: Parameters<typeof createTitle.mutateAsync>[0]) => {
    if (!canCreate) return
    const created = await createTitle.mutateAsync(request)
    // Say where the new title went when the current filter hides it.
    if (seriesId && (created.seriesId ?? '') !== seriesId) {
      notify.success(`Đã tạo "${created.name}". Đầu sách không thuộc bộ đang lọc nên không hiện ở đây.`)
    } else {
      notify.success(`Đã tạo "${created.name}".`)
    }
  }

  return (
    <CatalogWorkspace
      action={canCreate && <Button onClick={() => setIsEditorOpen(true)}>+ Thêm đầu sách</Button>}
      title="Danh mục đầu sách"
    >
      <Card className="overflow-hidden" padding="none">
        <div className="grid gap-3 border-b border-slate-100 p-4 lg:grid-cols-[minmax(0,1fr)_280px_220px] lg:items-end">
          <TextField
            label="Tìm đầu sách"
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
            placeholder="Tên sách hoặc tác giả…"
            value={search}
          />
          <SelectBox
            isLoading={seriesQuery.isFetching}
            label="Lọc theo bộ sách"
            onChange={(value) => {
              setSearchParams(value ? { seriesId: value } : {})
              setPage(1)
            }}
            onSearchChange={setSeriesSearch}
            options={[{ value: '', label: 'Tất cả đầu sách' }, ...series.map((item) => ({ value: item.id, label: item.name }))]}
            searchPlaceholder="Tìm bộ sách…"
            value={seriesId}
          />
          <p className="px-3 py-3 text-xs leading-5 text-slate-600"><strong className="text-slate-900">{totalTitlesCount}</strong> đầu sách phù hợp</p>
        </div>
        {titlesQuery.isLoading ? <LoadingRows /> : titlesQuery.error ? <ErrorState message="Không thể tải danh mục đầu sách." /> : (
          <div className="divide-y divide-slate-100">
            {titles.map((title) => (
              <article className="group flex gap-4 p-4 transition hover:bg-slate-50/70" key={title.id}>
                <TitleCoverStack imageUrl={title.coverImageUrl} name={title.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link className="block truncate text-sm font-bold text-slate-900 hover:text-indigo-700" to={catalogPaths.titleDetail(title.id)}>{title.name}</Link>
                      <p className="mt-1 text-xs text-slate-500">{title.author || 'Chưa cập nhật tác giả'} {title.volumeLabel ? `• ${title.volumeLabel}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-1">
                      {can("BookTitles.DeleteTitle") && <TitleRowDeleteAction title={title} />}
                      <ActiveBadge active={title.isActive} />
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-500">{title.description || 'Chưa có mô tả.'}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                    <span className="rounded-md bg-indigo-50 px-2 py-1 text-indigo-700">{title.seriesName || 'Sách độc lập'}</span>
                    <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-600">{title.editionCount ?? 0} ấn bản</span>
                    <Link className="text-indigo-600 hover:text-indigo-700" to={catalogPaths.titleDetail(title.id)}>Xem ấn bản →</Link>
                  </div>
                </div>
              </article>
            ))}
            {!titles.length && <EmptyState />}
          </div>
        )}
        {!titlesQuery.isLoading && !titlesQuery.error && (
          <CatalogPagination
            entityLabel="đầu sách"
            isFetching={titlesQuery.isFetching}
            itemCount={titles.length}
            onPageChange={setPage}
            page={page}
            totalCount={totalTitlesCount}
            totalPages={totalPages}
          />
        )}
      </Card>
      {isEditorOpen && <TitleEditorDialog defaultSeriesId={seriesId || undefined} onClose={() => setIsEditorOpen(false)} onSave={handleSave} series={series} />}
    </CatalogWorkspace>
  )
}
