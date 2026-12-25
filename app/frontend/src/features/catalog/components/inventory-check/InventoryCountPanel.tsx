import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { CheckCircle2, ClipboardCheck, Lock, Plus, RefreshCw, ScanBarcode, XCircle } from 'lucide-react'
import { Button, SelectBox } from '@/components/common'
import type { SelectOption } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { copyStatusLabel } from '@/features/approvals/approvals.presentation'
import type { BookCopyStatus } from '@/features/approvals/approvals.type'
import {
  useCancelInventoryCountMutation,
  useCloseInventoryCountMutation,
  useCreateInventoryCountMutation,
  useInventoryCountDetailQuery,
  useInventoryCountsQuery,
  useScanInventoryCountCopyMutation,
} from '../../catalog.hook'
import type { InventoryCountLineItem, InventoryCountStatus } from '../../catalog.type'
import type { SelectedInventoryCopy } from './inventory-check.utils'

type ObservedScanOption = '' | 'AVAILABLE' | 'DAMAGED'
type LineFilter = 'all' | 'unscanned' | 'scanned' | 'variance'

const OBSERVED_STATUS_OPTIONS: SelectOption<ObservedScanOption>[] = [
  { value: '', label: 'Khớp trạng thái hệ thống' },
  { value: 'AVAILABLE', label: 'Khả dụng (AVAILABLE)' },
  { value: 'DAMAGED', label: 'Hư hỏng (DAMAGED)' },
]

function countStatusMeta(status: InventoryCountStatus): { label: string; className: string } {
  switch (status) {
    case 'IN_PROGRESS':
      return { label: 'Đang kiểm kê', className: 'border-amber-200 bg-amber-50 text-amber-800' }
    case 'CLOSED':
      return { label: 'Đã đối chiếu', className: 'border-emerald-200 bg-emerald-50 text-emerald-800' }
    case 'CANCELLED':
      return { label: 'Đã hủy', className: 'border-slate-200 bg-slate-100 text-slate-600' }
  }
}

function lineResultMeta(line: InventoryCountLineItem, sessionStatus: InventoryCountStatus): { label: string; className: string } {
  if (line.varianceType === 'MISSING') {
    return { label: 'Thiếu / Thất lạc', className: 'border-rose-200 bg-rose-50 text-rose-800' }
  }
  if (line.varianceType === 'DAMAGED') {
    return { label: 'Chênh lệch: Hư hỏng', className: 'border-amber-200 bg-amber-50 text-amber-800' }
  }
  if (line.varianceType === 'UNEXPECTED_STATUS') {
    return { label: 'Sai trạng thái', className: 'border-amber-200 bg-amber-50 text-amber-800' }
  }
  if (line.isScanned) {
    return { label: 'Đã quét · Khớp', className: 'border-emerald-200 bg-emerald-50 text-emerald-800' }
  }
  if (sessionStatus === 'CANCELLED') {
    return { label: 'Đã mở khóa', className: 'border-slate-200 bg-slate-100 text-slate-600' }
  }
  return { label: 'Chưa quét', className: 'border-slate-200 bg-slate-50 text-slate-700' }
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export type InventoryCountPanelProps = {
  canReadCounts: boolean
  canReadCountDetails: boolean
  canCreateCount: boolean
  canScanCount: boolean
  canCloseCount: boolean
  canCancelCount: boolean
  categoryOptions: SelectOption<string>[]
  seriesOptions: SelectOption<string>[]
  seriesFetching: boolean
  onSeriesSearchChange: (value: string) => void
  selectedCopies: readonly SelectedInventoryCopy[]
  onClearSelectedCopies: () => void
  onOpenRequestsModal: () => void
}

export function InventoryCountPanel({
  canReadCounts,
  canReadCountDetails,
  canCreateCount,
  canScanCount,
  canCloseCount,
  canCancelCount,
  categoryOptions,
  seriesOptions,
  seriesFetching,
  onSeriesSearchChange,
  selectedCopies,
  onClearSelectedCopies,
  onOpenRequestsModal,
}: InventoryCountPanelProps) {
  const [countsPage, setCountsPage] = useState(1)
  const [selectedCountId, setSelectedCountId] = useState<string | null>(null)
  const [showCreateForm, setShowCreateForm] = useState(false)

  // Create form state
  const [scopeLabel, setScopeLabel] = useState('')
  const [shelfCode, setShelfCode] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [seriesId, setSeriesId] = useState('')
  const [useSelectedCopies, setUseSelectedCopies] = useState(false)
  const [createNote, setCreateNote] = useState('')
  const [createError, setCreateError] = useState('')

  // Active scan form state
  const [scanBarcode, setScanBarcode] = useState('')
  const [observedStatus, setObservedStatus] = useState<ObservedScanOption>('')
  const [scanError, setScanError] = useState('')
  const [actionError, setActionError] = useState('')
  const [lineFilter, setLineFilter] = useState<LineFilter>('all')

  const countsQuery = useInventoryCountsQuery({ page: countsPage, pageSize: 10 }, canReadCounts)
  const sessions = useMemo(() => countsQuery.data?.items ?? [], [countsQuery.data?.items])

  const effectiveCountId = useMemo(() => {
    if (selectedCountId) return selectedCountId
    const inProgress = sessions.find((s) => s.status === 'IN_PROGRESS')
    return inProgress?.id ?? sessions[0]?.id ?? null
  }, [selectedCountId, sessions])

  const detailQuery = useInventoryCountDetailQuery(canReadCounts && canReadCountDetails ? effectiveCountId : null)
  const activeDetail = detailQuery.data ?? null

  const createMutation = useCreateInventoryCountMutation()
  const scanMutation = useScanInventoryCountCopyMutation()
  const closeMutation = useCloseInventoryCountMutation()
  const cancelMutation = useCancelInventoryCountMutation()

  const filteredLines = useMemo(() => {
    const lines = activeDetail?.lines ?? []
    switch (lineFilter) {
      case 'unscanned':
        return lines.filter((line) => !line.isScanned)
      case 'scanned':
        return lines.filter((line) => line.isScanned)
      case 'variance':
        return lines.filter((line) => Boolean(line.varianceType))
      default:
        return lines
    }
  }, [activeDetail?.lines, lineFilter])

  const selectCount = (countId: string | null) => {
    setSelectedCountId(countId)
    setScanBarcode('')
    setObservedStatus('')
    setScanError('')
    setActionError('')
    setLineFilter('all')
  }

  if (!canReadCounts) {
    return null
  }

  const handleOpenFromSelected = async () => {
    if (!canCreateCount || selectedCopies.length === 0 || createMutation.isPending) return
    setCreateError('')
    try {
      const created = await createMutation.mutateAsync({
        scopeLabel: `Kiểm kê ${selectedCopies.length} bản sách đã chọn`,
        copyBarcodes: selectedCopies.map((copy) => copy.copyBarcode),
      })
      setCountsPage(1)
      selectCount(created.id)
      setShowCreateForm(false)
      onClearSelectedCopies()
      notify.success(`Đã mở phiên ${created.countCode} và khóa ${created.expectedCount} bản sách.`)
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Không thể mở phiên kiểm kê.'
      setCreateError(msg)
      notify.error(msg)
    }
  }

  const handleCreateSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!canCreateCount || createMutation.isPending) return
    setCreateError('')

    const copyBarcodes = useSelectedCopies && selectedCopies.length > 0
      ? selectedCopies.map((copy) => copy.copyBarcode)
      : undefined
    const trimmedShelf = shelfCode.trim() || undefined

    if (!trimmedShelf && !categoryId && !seriesId && (!copyBarcodes || copyBarcodes.length === 0)) {
      setCreateError('Vui lòng chọn ít nhất một phạm vi (mã kệ, thể loại, bộ sách hoặc bản sách đã chọn).')
      return
    }

    try {
      const created = await createMutation.mutateAsync({
        scopeLabel: scopeLabel.trim() || undefined,
        shelfCode: trimmedShelf,
        categoryId: categoryId || undefined,
        seriesId: seriesId || undefined,
        copyBarcodes,
        note: createNote.trim() || undefined,
      })
      setCountsPage(1)
      selectCount(created.id)
      setShowCreateForm(false)
      setScopeLabel('')
      setShelfCode('')
      setCategoryId('')
      setSeriesId('')
      setCreateNote('')
      setUseSelectedCopies(false)
      if (copyBarcodes?.length) {
        onClearSelectedCopies()
      }
      notify.success(`Đã mở phiên ${created.countCode} và khóa ${created.expectedCount} bản sách.`)
    } catch (cause) {
      setCreateError(cause instanceof Error ? cause.message : 'Không thể mở phiên kiểm kê.')
    }
  }

  const handleScanSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!activeDetail || activeDetail.status !== 'IN_PROGRESS' || !canScanCount || scanMutation.isPending) return
    const barcode = scanBarcode.trim()
    if (!barcode) {
      setScanError('Vui lòng nhập hoặc quét CopyBarcode.')
      return
    }

    setScanError('')
    try {
      const updated = await scanMutation.mutateAsync({
        countId: activeDetail.id,
        request: {
          copyBarcode: barcode,
          observedStatus: observedStatus || undefined,
        },
      })
      setScanBarcode('')
      setObservedStatus('')
      notify.success(
        `Đã quét ${barcode.toUpperCase()} (${updated.scannedCount}/${updated.expectedCount}).`,
      )
    } catch (cause) {
      setScanError(cause instanceof Error ? cause.message : 'Không thể ghi nhận bản sách vừa quét.')
    }
  }

  const handleCloseSession = async () => {
    if (!activeDetail || activeDetail.status !== 'IN_PROGRESS' || !canCloseCount || closeMutation.isPending) return
    const unscannedCount = activeDetail.expectedCount - activeDetail.scannedCount
    const confirmed = window.confirm(
      unscannedCount > 0
        ? `Còn ${unscannedCount} bản sách chưa quét (sẽ đề nghị đánh dấu Thất lạc và giữ khóa chờ Admin duyệt). Bạn có chắc muốn hoàn tất đối chiếu phiên ${activeDetail.countCode}?`
        : `Xác nhận hoàn tất đối chiếu phiên ${activeDetail.countCode}? Các bản khớp sẽ được mở khóa ngay, bản chênh lệch sẽ tạo đề nghị điều chỉnh và giữ khóa chờ Admin duyệt.`,
    )
    if (!confirmed) return

    setActionError('')
    try {
      const closed = await closeMutation.mutateAsync({
        countId: activeDetail.id,
        request: { createAdjustmentRequestsForVariances: true },
      })
      notify.success(
        closed.createdAdjustmentRequestCount > 0
          ? `Đã đối chiếu ${closed.countCode}: tạo ${closed.createdAdjustmentRequestCount} đề nghị điều chỉnh chờ Admin duyệt.`
          : `Đã đối chiếu ${closed.countCode}: toàn bộ bản sách khớp và đã được mở khóa.`,
      )
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể hoàn tất phiên kiểm kê.')
    }
  }

  const handleCancelSession = async () => {
    if (!activeDetail || activeDetail.status !== 'IN_PROGRESS' || !canCancelCount || cancelMutation.isPending) return
    const confirmed = window.confirm(
      `Hủy phiên kiểm kê ${activeDetail.countCode} và giải phóng khóa cho toàn bộ ${activeDetail.expectedCount} bản sách về trạng thái ban đầu?`,
    )
    if (!confirmed) return

    setActionError('')
    try {
      const cancelled = await cancelMutation.mutateAsync(activeDetail.id)
      notify.success(`Đã hủy phiên ${cancelled.countCode} và mở khóa toàn bộ bản sách.`)
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể hủy phiên kiểm kê.')
    }
  }

  const progressPercent = activeDetail && activeDetail.expectedCount > 0
    ? Math.min(100, Math.round((activeDetail.scannedCount / activeDetail.expectedCount) * 100))
    : 0

  return (
    <section
      aria-label="Phiên kiểm kê theo phạm vi"
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ClipboardCheck aria-hidden="true" className="h-4 w-4 text-indigo-600 shrink-0" />
            <h2 className="text-sm font-bold text-slate-900">Phiên kiểm kê theo phạm vi &amp; khóa bản sách</h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Mở đợt để khóa bản sách (`INVENTORY_LOCKED`), quét `CopyBarcode` đối chiếu và tự tạo đề nghị chênh lệch chờ Admin duyệt.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreateCount && selectedCopies.length > 0 && (
            <Button
              disabled={createMutation.isPending}
              icon={<Lock aria-hidden="true" className="h-4 w-4" />}
              onClick={() => void handleOpenFromSelected()}
              size="sm"
              type="button"
              variant="primary"
            >
              {createMutation.isPending
                ? 'Đang mở phiên...'
                : `Mở phiên cho ${selectedCopies.length} bản đã chọn`}
            </Button>
          )}
          {canCreateCount && (
            <Button
              icon={<Plus aria-hidden="true" className="h-4 w-4" />}
              onClick={() => {
                setShowCreateForm((prev) => !prev)
                setCreateError('')
              }}
              size="sm"
              type="button"
              variant={showCreateForm ? 'ghost' : 'outline'}
            >
              {showCreateForm ? 'Đóng form mở phiên' : 'Mở phiên theo phạm vi'}
            </Button>
          )}
          <Button
            disabled={countsQuery.isFetching}
            icon={<RefreshCw aria-hidden="true" className={`h-4 w-4 ${countsQuery.isFetching ? 'animate-spin' : ''}`} />}
            onClick={() => {
              void countsQuery.refetch()
              if (canReadCountDetails && effectiveCountId) void detailQuery.refetch()
            }}
            size="sm"
            type="button"
            variant="ghost"
          >
            Làm mới
          </Button>
        </div>
      </div>

      {showCreateForm && canCreateCount && (
        <form
          className="rounded-xl border border-indigo-100 bg-indigo-50/30 p-4 space-y-4"
          onSubmit={(e) => void handleCreateSubmit(e)}
        >
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700" htmlFor="inv-count-label">
                Tên đợt kiểm kê
              </label>
              <input
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-hidden"
                id="inv-count-label"
                onChange={(e) => setScopeLabel(e.target.value)}
                placeholder="VD: Kiểm kê kệ A1 tháng 12"
                type="text"
                value={scopeLabel}
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700" htmlFor="inv-count-shelf">
                Mã kệ (ShelfCode)
              </label>
              <input
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-hidden"
                id="inv-count-shelf"
                onChange={(e) => setShelfCode(e.target.value)}
                placeholder="VD: A1"
                type="text"
                value={shelfCode}
              />
            </div>

            <SelectBox
              label="Thể loại"
              onChange={setCategoryId}
              options={categoryOptions}
              searchPlaceholder="Tìm thể loại..."
              value={categoryId}
            />

            <SelectBox
              isLoading={seriesFetching}
              label="Bộ sách"
              onChange={setSeriesId}
              onSearchChange={onSeriesSearchChange}
              options={seriesOptions}
              searchPlaceholder="Tìm bộ sách..."
              value={seriesId}
            />
          </div>

          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700" htmlFor="inv-count-note">
                Ghi chú
              </label>
              <input
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-hidden"
                id="inv-count-note"
                onChange={(e) => setCreateNote(e.target.value)}
                placeholder="Ghi chú phạm vi hoặc ca kiểm kê (không bắt buộc)"
                type="text"
                value={createNote}
              />
            </div>

            {selectedCopies.length > 0 && (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 pb-2">
                <input
                  checked={useSelectedCopies}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
                  onChange={(e) => setUseSelectedCopies(e.target.checked)}
                  type="checkbox"
                />
                Giới hạn theo {selectedCopies.length} bản sách đang chọn
              </label>
            )}
          </div>

          {createError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800" role="alert">
              {createError}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              onClick={() => setShowCreateForm(false)}
              size="sm"
              type="button"
              variant="ghost"
            >
              Hủy
            </Button>
            <Button
              disabled={createMutation.isPending}
              icon={<Lock aria-hidden="true" className="h-4 w-4" />}
              size="sm"
              type="submit"
              variant="primary"
            >
              {createMutation.isPending ? 'Đang khóa & mở phiên...' : 'Mở đợt & Khóa bản sách'}
            </Button>
          </div>
        </form>
      )}

      {countsQuery.isError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 flex items-center justify-between gap-2" role="alert">
          <span>{countsQuery.error instanceof Error ? countsQuery.error.message : 'Không tải được danh sách phiên kiểm kê.'}</span>
          <Button onClick={() => void countsQuery.refetch()} size="sm" type="button" variant="outline">
            Thử lại
          </Button>
        </div>
      )}

      {countsQuery.isLoading ? (
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 text-xs text-slate-500">
          Đang tải danh sách phiên kiểm kê...
        </div>
      ) : sessions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-5 text-center text-xs text-slate-500">
          Chưa có phiên kiểm kê nào. Chọn phạm vi ở nút <strong>Mở phiên theo phạm vi</strong> hoặc tick chọn các bản sách bên dưới để bắt đầu.
        </div>
      ) : (
        <div className="space-y-4">
          <div aria-label="Danh sách phiên kiểm kê gần đây" className="flex gap-2 overflow-x-auto pb-1">
            {sessions.map((session) => {
              const meta = countStatusMeta(session.status)
              const isSelected = session.id === effectiveCountId
              return (
                <button
                  aria-pressed={isSelected}
                  className={`shrink-0 rounded-xl border px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-50/60 shadow-2xs'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                  key={session.id}
                  onClick={() => {
                    selectCount(session.id)
                  }}
                  type="button"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900">{session.countCode}</span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.className}`}>
                      {meta.label}
                    </span>
                  </div>
                  <p className="mt-1 max-w-52 truncate text-xs font-medium text-slate-700">{session.scopeLabel}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Quét {session.scannedCount}/{session.expectedCount}
                    {session.varianceCount > 0 ? ` · ${session.varianceCount} lệch` : ''}
                  </p>
                </button>
              )
            })}
          </div>

          <nav aria-label="Phân trang phiên kiểm kê" className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>Trang {countsPage}/{countsQuery.data?.totalPages || 1}</span>
            <div className="flex gap-2">
              <Button disabled={countsPage <= 1 || countsQuery.isFetching} onClick={() => { setCountsPage(countsPage - 1); selectCount(null) }} size="sm" type="button" variant="outline">Trang phiên trước</Button>
              <Button disabled={!countsQuery.data?.hasNextPage || countsQuery.isFetching} onClick={() => { setCountsPage(countsPage + 1); selectCount(null) }} size="sm" type="button" variant="outline">Trang phiên sau</Button>
            </div>
          </nav>

          {detailQuery.isLoading ? (
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 text-xs text-slate-500">
              Đang tải chi tiết phiên kiểm kê...
            </div>
          ) : detailQuery.isError ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 flex items-center justify-between gap-2" role="alert">
              <span>{detailQuery.error instanceof Error ? detailQuery.error.message : 'Không tải được chi tiết phiên kiểm kê.'}</span>
              <Button onClick={() => void detailQuery.refetch()} size="sm" type="button" variant="outline">
                Thử lại
              </Button>
            </div>
          ) : activeDetail ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-slate-900">{activeDetail.countCode}</span>
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${countStatusMeta(activeDetail.status).className}`}>
                      {countStatusMeta(activeDetail.status).label}
                    </span>
                    {activeDetail.shelfCode && (
                      <span className="rounded-md bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        Kệ {activeDetail.shelfCode}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-semibold text-slate-800">{activeDetail.scopeLabel}</p>
                  <p className="text-[11px] text-slate-500">
                    Mở bởi <strong>{activeDetail.createdByName}</strong> lúc {formatDateTime(activeDetail.createdAt)}
                    {activeDetail.closedAt ? ` · Kết thúc lúc ${formatDateTime(activeDetail.closedAt)}` : ''}
                  </p>
                </div>

                {activeDetail.status === 'IN_PROGRESS' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {canCloseCount && (
                      <Button
                        disabled={closeMutation.isPending || cancelMutation.isPending}
                        icon={<CheckCircle2 aria-hidden="true" className="h-4 w-4" />}
                        onClick={() => void handleCloseSession()}
                        size="sm"
                        type="button"
                        variant="primary"
                      >
                        {closeMutation.isPending ? 'Đang đối chiếu...' : 'Hoàn tất & Đối chiếu'}
                      </Button>
                    )}
                    {canCancelCount && (
                      <Button
                        disabled={cancelMutation.isPending || closeMutation.isPending}
                        icon={<XCircle aria-hidden="true" className="h-4 w-4" />}
                        onClick={() => void handleCancelSession()}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {cancelMutation.isPending ? 'Đang hủy...' : 'Hủy đợt & Mở khóa'}
                      </Button>
                    )}
                  </div>
                ) : activeDetail.status === 'CLOSED' && activeDetail.varianceCount > 0 ? (
                  <Button
                    onClick={onOpenRequestsModal}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Xem {activeDetail.varianceCount} chênh lệch chờ duyệt
                  </Button>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-700">
                    Tiến độ quét: <strong className="text-indigo-700">{activeDetail.scannedCount}</strong> / {activeDetail.expectedCount} bản sách ({progressPercent}%)
                  </span>
                  <span className="text-slate-600">
                    Chênh lệch: <strong className={activeDetail.varianceCount > 0 ? 'text-rose-700' : 'text-slate-800'}>{activeDetail.varianceCount}</strong>
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              {actionError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800" role="alert">
                  {actionError}
                </div>
              )}

              {activeDetail.status === 'IN_PROGRESS' && canScanCount && (
                <form
                  className="grid gap-2 md:grid-cols-[minmax(0,1fr)_220px_auto] md:items-end"
                  onSubmit={(e) => void handleScanSubmit(e)}
                >
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-700" htmlFor="inv-count-scan-barcode">
                      Quét CopyBarcode trong phiên {activeDetail.countCode}
                    </label>
                    <input
                      className="w-full rounded-xl border-2 border-indigo-200 bg-white px-3.5 py-2.5 font-mono text-xs font-bold text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-hidden"
                      id="inv-count-scan-barcode"
                      onChange={(e) => setScanBarcode(e.target.value)}
                      placeholder="Nhập hoặc quét CopyBarcode thuộc phạm vi..."
                      type="text"
                      value={scanBarcode}
                    />
                  </div>

                  <SelectBox
                    label="Trạng thái thực tế"
                    onChange={setObservedStatus}
                    options={OBSERVED_STATUS_OPTIONS}
                    searchable={false}
                    value={observedStatus}
                  />

                  <Button
                    disabled={scanMutation.isPending}
                    icon={<ScanBarcode aria-hidden="true" className="h-4 w-4" />}
                    type="submit"
                    variant="primary"
                  >
                    {scanMutation.isPending ? 'Đang ghi nhận...' : 'Ghi nhận quét'}
                  </Button>
                </form>
              )}

              {scanError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800" role="alert">
                  {scanError}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc danh sách bản sách trong phiên">
                {(
                  [
                    { id: 'all', label: `Tất cả (${activeDetail.lines.length})` },
                    { id: 'unscanned', label: `Chưa quét (${activeDetail.lines.filter((l) => !l.isScanned).length})` },
                    { id: 'scanned', label: `Đã quét (${activeDetail.lines.filter((l) => l.isScanned).length})` },
                    { id: 'variance', label: `Chênh lệch (${activeDetail.lines.filter((l) => Boolean(l.varianceType)).length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    aria-pressed={lineFilter === tab.id}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                      lineFilter === tab.id
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                    }`}
                    key={tab.id}
                    onClick={() => setLineFilter(tab.id)}
                    type="button"
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="max-h-72 overflow-auto rounded-xl border border-slate-200 bg-white">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">CopyBarcode</th>
                      <th className="px-3 py-2.5">Đầu sách</th>
                      <th className="px-3 py-2.5">Kỳ vọng</th>
                      <th className="px-3 py-2.5">Kết quả</th>
                      <th className="px-3 py-2.5">Thời gian quét</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLines.length === 0 ? (
                      <tr>
                        <td className="px-3 py-4 text-center text-slate-500" colSpan={5}>
                          Không có bản sách nào khớp bộ lọc hiện tại.
                        </td>
                      </tr>
                    ) : (
                      filteredLines.map((line) => {
                        const result = lineResultMeta(line, activeDetail.status)
                        return (
                          <tr className="hover:bg-slate-50/70" key={line.id}>
                            <td className="px-3 py-2 font-mono font-semibold text-slate-900 whitespace-nowrap">
                              {line.copyBarcode}
                            </td>
                            <td className="px-3 py-2 text-slate-700 max-w-64 truncate">{line.titleName}</td>
                            <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                              {copyStatusLabel(line.expectedStatus as BookCopyStatus)}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${result.className}`}>
                                {result.label}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                              {formatDateTime(line.scannedAt)}
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}
