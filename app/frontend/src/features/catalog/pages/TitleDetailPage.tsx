import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button, Card } from '@/components/common'
import { usePermissions } from '@/hooks/usePermissions'
import { catalogPaths } from '../catalog.route'
import { useCreateEditionMutation, useEditionsPageQuery, useSeriesPageQuery, useTitleQuery, useUpdateTitleMutation } from '../catalog.hook'
import { formatVnd } from '../catalog.presentation'
import type { CreateEditionRequest } from '../catalog.type'
import { ActiveBadge } from '../components/CatalogStatusBadge'
import { CatalogPagination } from '../components/CatalogPagination'
import { CatalogWorkspace } from '../components/CatalogWorkspace'
import { ZoomableCover } from '../components/ZoomableCover'
import { EditionEditorDialog } from '../components/EditionEditorDialog'
import { EditionInlineCopies } from '../components/EditionInlineCopies'
import { TitleEditorDialog } from '../components/TitleEditorDialog'
import { ErrorState, LoadingRows } from './SeriesListPage'

export default function TitleDetailPage() {
  const { can } = usePermissions()
  const canUpdateTitle = can('BookTitles.UpdateTitle')
  const canCreateEdition = can('Editions.CreateEdition')
  const { titleId = '' } = useParams()
  const [isTitleEditorOpen, setIsTitleEditorOpen] = useState(false)
  const [expandedEditionId, setExpandedEditionId] = useState<string | null>(null)
  const [isEditionEditorOpen, setIsEditionEditorOpen] = useState(false)
  const [editionsPageNumber, setEditionsPageNumber] = useState(1)
  const titleQuery = useTitleQuery(titleId)
  const editionsQuery = useEditionsPageQuery({ titleId, page: editionsPageNumber, pageSize: 20 }, Boolean(titleId))
  const seriesQuery = useSeriesPageQuery({ page: 1, pageSize: 20 }, isTitleEditorOpen)
  const updateTitle = useUpdateTitleMutation()
  const createEdition = useCreateEditionMutation()
  const title = titleQuery.data
  const editionsPage = editionsQuery.data
  const editions = editionsPage?.items ?? []
  const totalEditionsCount = editionsPage?.totalCount ?? editions.length
  const totalEditionPages = Math.max(1, editionsPage?.totalPages ?? 1)

  if (titleQuery.isLoading) {
    return <CatalogWorkspace title="Chi tiết đầu sách"><LoadingRows /></CatalogWorkspace>
  }
  if (!title || titleQuery.error) {
    return <CatalogWorkspace title="Chi tiết đầu sách"><ErrorState message="Không tìm thấy đầu sách hoặc bạn không có quyền xem." /></CatalogWorkspace>
  }

  return (
    <CatalogWorkspace
      action={<div className="flex flex-wrap gap-2">{canUpdateTitle && <Button onClick={() => setIsTitleEditorOpen(true)} variant="secondary">Chỉnh sửa đầu sách</Button>}{canCreateEdition && <Button onClick={() => setIsEditionEditorOpen(true)}>+ Thêm ấn bản</Button>}</div>}
      title={title.name}
    >
      <Card padding="none">
        <div className="grid gap-5 p-5 sm:grid-cols-[130px_1fr]">
          <ZoomableCover className="aspect-[3/4] w-30 rounded-xl border border-slate-200 shadow-md" imageUrl={title.coverImageUrl} title={title.name} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[11px] font-bold tracking-[0.16em] text-indigo-600">ĐẦU SÁCH / NỘI DUNG CHUNG</p><h2 className="mt-1 text-lg font-bold text-slate-900">{title.name}</h2><p className="mt-1 text-sm text-slate-500">{title.author || 'Chưa cập nhật tác giả'} {title.volumeLabel ? `• ${title.volumeLabel}` : ''}</p></div><ActiveBadge active={title.isActive} /></div>
            <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-3"><Info label="Bộ sách" value={title.seriesName || 'Sách độc lập'} /><Info label="Số ấn bản" value={String(totalEditionsCount)} /><Info label="Ảnh bìa" value={title.coverImageUrl ? 'Đã tải lên Cloudinary' : 'Chưa có'} /></dl>
            <p className="mt-4 max-w-3xl text-sm leading-6 text-slate-600">{title.description || 'Chưa có mô tả cho đầu sách này.'}</p>
          </div>
        </div>
      </Card>

      <section aria-labelledby="editions-heading">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2"><div><h2 className="mt-1 text-base font-bold text-slate-900" id="editions-heading">Các ấn bản đã xác nhận</h2></div></div>
        {editionsQuery.isLoading ? <LoadingRows /> : editionsQuery.error ? <ErrorState message="Không thể tải các ấn bản." /> : (
          <div className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-2">
              {editions.map((edition) => {
                const isExpanded = expandedEditionId === edition.id
                return (
                  <Card className="h-full p-5" key={edition.id} padding="none">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <Link className="text-sm font-bold text-slate-900 hover:text-indigo-700 hover:underline" to={catalogPaths.editionDetail(edition.id)}>{edition.editionStatement || 'Ấn bản chưa đặt tên'}</Link>
                        <p className="mt-1 text-xs text-slate-500">{edition.publisher || 'Chưa có NXB'} {edition.publishYear ? `• ${edition.publishYear}` : ''}</p>
                      </div>
                      <ActiveBadge active={edition.isActive} />
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-3 text-xs"><Info label="ISBN" value={edition.isbn || 'Không ISBN'} /><Info label="Giá bìa" value={formatVnd(edition.coverPrice)} /><Info label="Lần in" value={edition.printingStatement || '—'} /><Info label="Định dạng" value={edition.format || '—'} /></dl>
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={`edition-copies-${edition.id}`}
                      onClick={() => setExpandedEditionId(isExpanded ? null : edition.id)}
                      className="mt-4 inline-flex min-h-11 items-center text-xs font-bold text-indigo-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                    >
                      {isExpanded ? 'Ẩn bản sách' : 'Xem bản sách'}
                    </button>
                    {isExpanded && <div id={`edition-copies-${edition.id}`}><EditionInlineCopies editionId={edition.id} /></div>}
                  </Card>
                )
              })}
              {!editions.length && <Card className="p-8 text-center text-sm text-slate-500" padding="none">Chưa có ấn bản. Hãy tạo ấn bản trước khi thêm bản sách vật lý.</Card>}
            </div>
            {totalEditionPages > 1 && (
              <Card padding="none">
                <CatalogPagination
                  entityLabel="ấn bản"
                  isFetching={editionsQuery.isFetching}
                  itemCount={editions.length}
                  onPageChange={setEditionsPageNumber}
                  page={editionsPageNumber}
                  totalCount={totalEditionsCount}
                  totalPages={totalEditionPages}
                />
              </Card>
            )}
          </div>
        )}
      </section>
      {isTitleEditorOpen && canUpdateTitle && <TitleEditorDialog onClose={() => setIsTitleEditorOpen(false)} onSave={async (request) => { await updateTitle.mutateAsync({ titleId, request: { ...request, categoryId: request.categoryId ?? title.categoryId ?? null, originalPublishYear: request.originalPublishYear ?? title.originalPublishYear ?? null } }) }} series={seriesQuery.data?.items ?? []} title={title} />}
      {isEditionEditorOpen && canCreateEdition && <EditionEditorDialog onClose={() => setIsEditionEditorOpen(false)} onSave={async (request) => { await createEdition.mutateAsync(request as CreateEditionRequest) }} titleId={titleId} />}
    </CatalogWorkspace>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg bg-slate-50 px-3 py-2"><dt className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{label}</dt><dd className="mt-1 truncate font-semibold text-slate-700" title={value}>{value}</dd></div>
}
