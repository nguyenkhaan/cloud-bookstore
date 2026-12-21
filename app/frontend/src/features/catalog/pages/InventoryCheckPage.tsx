import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ExternalLink, History, Search } from 'lucide-react'
import { Button, SelectBox, StatCard } from '@/components/common'
import type { SelectOption } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { useApprovalsStatsQuery } from '@/features/approvals/approvals.hook'
import { AdjustmentDetailDrawer } from '@/features/approvals/components/AdjustmentDetailDrawer'
import { CreateAdjustmentModal } from '@/features/approvals/components/CreateAdjustmentModal'
import type { DiscrepancyRow } from '@/features/approvals/components/CreateAdjustmentModal'
import { useAuth } from '@/features/auth/auth.hook'
import { usePermissions } from '@/hooks/usePermissions'
import {
  useBookCopiesPageQuery,
  useCategoriesQuery,
  useSeriesQuery,
} from '../catalog.hook'
import { getCopyByBarcode, listBookCopiesPage } from '../catalog.service'
import type { BookCopyListFilters } from '../catalog.type'
import { BookCopyLifecycleDrawer } from '../components/BookCopyLifecycleDrawer'
import { WarehouseWorkspace } from '../components/WarehouseWorkspace'
import { AdjustmentRequestsModal } from '../components/inventory-check/AdjustmentRequestsModal'
import { InventoryCatalogTable } from '../components/inventory-check/InventoryCatalogTable'
import {
  INVENTORY_AVAILABILITY_OPTIONS,
  INVENTORY_LOOKUP_BATCH_SIZE,
  INVENTORY_LOOKUP_MAX_BATCHES,
  INVENTORY_PAGE_SIZE,
  INVENTORY_STATUS_OPTIONS,
  buildDiscrepancyRowsFromCopies,
  calculatePageForIndex,
  isLikelyBarcodeSearch,
  toSelectedInventoryCopy,
  toggleSelectedCopy,
  toggleVisibleCopiesSelection,
  upsertSelectedCopy,
  type InventoryAvailabilityFilter,
  type InventoryStatusFilter,
  type SelectedInventoryCopy,
} from '../components/inventory-check/inventory-check.utils'

async function locateCopyPageInCatalog(
  baseFilters: Omit<BookCopyListFilters, 'page' | 'pageSize'>,
  targetCopyId: string,
): Promise<number | null> {
  for (let batchPage = 1; batchPage <= INVENTORY_LOOKUP_MAX_BATCHES; batchPage++) {
    const batch = await listBookCopiesPage({
      ...baseFilters,
      page: batchPage,
      pageSize: INVENTORY_LOOKUP_BATCH_SIZE,
    })
    const localIndex = batch.items.findIndex((item) => item.id === targetCopyId)
    if (localIndex >= 0) {
      const globalIndex = (batchPage - 1) * INVENTORY_LOOKUP_BATCH_SIZE + localIndex
      return calculatePageForIndex(globalIndex, INVENTORY_PAGE_SIZE)
    }
    if (!batch.hasNextPage || batch.items.length === 0) {
      return null
    }
  }
  return null
}

export default function InventoryCheckPage() {
  const navigate = useNavigate()
  const { session } = useAuth()
  const { can } = usePermissions()
  const canCreateRequest = can('InventoryAdjustmentRequests.CreateRequest')
  const canDecideRequest = can('InventoryAdjustmentRequests.UpdateRequestStatus')

  const [scanInput, setScanInput] = useState('')
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState('')
  const [lastScannedCopyId, setLastScannedCopyId] = useState<string | null>(null)

  const [searchTerm, setSearchTerm] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [seriesFilter, setSeriesFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<InventoryStatusFilter>('')
  const [availabilityFilter, setAvailabilityFilter] = useState<InventoryAvailabilityFilter>('')
  const [page, setPage] = useState(1)
  const [showSelectedOnly, setShowSelectedOnly] = useState(false)
  const [selectedMap, setSelectedMap] = useState<Record<string, SelectedInventoryCopy>>({})

  const [isRequestsModalOpen, setIsRequestsModalOpen] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [modalSeed, setModalSeed] = useState(0)
  const [modalRows, setModalRows] = useState<DiscrepancyRow[] | undefined>(undefined)
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null)
  const [lifecycleCopyId, setLifecycleCopyId] = useState<string | null>(null)

  const [seriesSearch, setSeriesSearch] = useState('')
  const categoriesQuery = useCategoriesQuery()
  const seriesQuery = useSeriesQuery(seriesSearch.trim())

  const trimmedSearch = searchTerm.trim()
  const catalogFilterBase = useMemo<Omit<BookCopyListFilters, 'page' | 'pageSize'>>(() => ({
    copyBarcode: trimmedSearch && isLikelyBarcodeSearch(trimmedSearch) ? trimmedSearch : undefined,
    name: trimmedSearch && !isLikelyBarcodeSearch(trimmedSearch) ? trimmedSearch : undefined,
    categoryId: categoryFilter || undefined,
    seriesId: seriesFilter || undefined,
    status: statusFilter || undefined,
    availability: availabilityFilter || undefined,
  }), [availabilityFilter, categoryFilter, seriesFilter, statusFilter, trimmedSearch])

  const copiesQuery = useBookCopiesPageQuery(
    {
      ...catalogFilterBase,
      page,
      pageSize: INVENTORY_PAGE_SIZE,
    },
    !showSelectedOnly,
  )

  const {
    data: stats,
    isError: isStatsError,
    refetch: refetchStats,
  } = useApprovalsStatsQuery()

  const currentUserId = session?.user?.id
  const currentUserName = session?.user?.name ?? 'Thủ kho'
  const isAdmin = canDecideRequest

  const categoryOptions = useMemo<SelectOption<string>[]>(() => {
    const list = categoriesQuery.data ?? []
    return [{ value: '', label: 'Thể loại: Tất cả' }, ...list.map((c) => ({ value: c.id, label: c.name }))]
  }, [categoriesQuery.data])

  const seriesOptions = useMemo<SelectOption<string>[]>(() => {
    const list = seriesQuery.data ?? []
    return [{ value: '', label: 'Bộ sách: Tất cả' }, ...list.map((s) => ({ value: s.id, label: s.name }))]
  }, [seriesQuery.data])

  const selectedCopies = useMemo(() => Object.values(selectedMap), [selectedMap])

  const selectedModePaging = useMemo(() => {
    const totalCount = selectedCopies.length
    const totalPages = Math.max(1, Math.ceil(totalCount / INVENTORY_PAGE_SIZE))
    const currentPage = Math.min(page, totalPages)
    const start = (currentPage - 1) * INVENTORY_PAGE_SIZE
    return {
      items: selectedCopies.slice(start, start + INVENTORY_PAGE_SIZE),
      currentPage,
      totalPages,
      totalCount,
    }
  }, [page, selectedCopies])

  const catalogPage = copiesQuery.data
  const visibleCopies = showSelectedOnly ? selectedModePaging.items : (catalogPage?.items ?? [])
  const visibleTotalCount = showSelectedOnly
    ? selectedModePaging.totalCount
    : (catalogPage?.totalCount ?? visibleCopies.length)
  const visibleTotalPages = showSelectedOnly
    ? selectedModePaging.totalPages
    : Math.max(1, catalogPage?.totalPages ?? 1)
  const visibleCurrentPage = showSelectedOnly
    ? selectedModePaging.currentPage
    : Math.min(page, visibleTotalPages)

  const hasActiveFilters = Boolean(
    trimmedSearch || categoryFilter || seriesFilter || statusFilter || availabilityFilter,
  )

  const openModal = (rows?: DiscrepancyRow[]) => {
    if (!canCreateRequest) return
    setModalRows(rows)
    setModalSeed((seed) => seed + 1)
    setIsModalOpen(true)
  }

  const handleScanSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const barcode = scanInput.trim()
    if (!barcode || scanning) return

    setScanning(true)
    setScanError('')
    try {
      const copy = await getCopyByBarcode(barcode)
      const { alreadySelected, next } = upsertSelectedCopy(selectedMap, copy)
      setSelectedMap(next)
      setLastScannedCopyId(copy.id)
      setScanInput('')

      if (showSelectedOnly) {
        const nextValues = Object.values(next)
        const idx = nextValues.findIndex((item) => item.id === copy.id)
        if (idx >= 0) {
          setPage(calculatePageForIndex(idx, INVENTORY_PAGE_SIZE))
        }
        notify.success(
          alreadySelected
            ? `Bản sách ${copy.copyBarcode} đã được tick chọn từ trước.`
            : `Đã tự động tick chọn ${copy.copyBarcode}.`,
        )
        return
      }

      const alreadyOnCurrentPage = (catalogPage?.items ?? []).some((item) => item.id === copy.id)
      if (alreadyOnCurrentPage) {
        notify.success(
          alreadySelected
            ? `Bản sách ${copy.copyBarcode} đã được tick chọn từ trước.`
            : `Đã tự động tick chọn ${copy.copyBarcode}.`,
        )
        return
      }

      const pageInCurrentFilter = await locateCopyPageInCatalog(catalogFilterBase, copy.id)
      if (pageInCurrentFilter !== null) {
        setPage(pageInCurrentFilter)
        notify.success(
          `Đã tick chọn ${copy.copyBarcode} và tự chuyển tới trang ${pageInCurrentFilter}.`,
        )
        return
      }

      const archivedStatus: InventoryStatusFilter =
        copy.status === 'SOLD' || copy.status === 'DISPOSED' ? copy.status : ''
      const fallbackFilter: Omit<BookCopyListFilters, 'page' | 'pageSize'> = {
        status: archivedStatus || undefined,
      }
      const fallbackPage = await locateCopyPageInCatalog(fallbackFilter, copy.id)

      setSearchTerm('')
      setCategoryFilter('')
      setSeriesFilter('')
      setAvailabilityFilter('')
      setStatusFilter(archivedStatus)
      setPage(fallbackPage ?? 1)
      notify.success(
        `Đã tick chọn ${copy.copyBarcode} và tự điều chỉnh bộ lọc${
          fallbackPage ? ` (trang ${fallbackPage})` : ''
        } để hiển thị.`,
      )
    } catch (cause) {
      setScanError(cause instanceof Error ? cause.message : 'Không tìm thấy bản sách với mã vạch này.')
    } finally {
      setScanning(false)
    }
  }

  const handleResetFilters = () => {
    setSearchTerm('')
    setCategoryFilter('')
    setSeriesFilter('')
    setStatusFilter('')
    setAvailabilityFilter('')
    setPage(1)
  }

  const handleCreateFromCopies = (copies: readonly SelectedInventoryCopy[]) => {
    if (!canCreateRequest || copies.length === 0) return
    openModal(buildDiscrepancyRowsFromCopies(copies))
  }

  const activeLifecycleCopy = useMemo(
    () => (catalogPage?.items ?? []).find((c) => c.id === lifecycleCopyId) ?? null,
    [catalogPage?.items, lifecycleCopyId],
  )

  return (
    <WarehouseWorkspace
      action={
        canCreateRequest ? (
          <Button onClick={() => openModal()} type="button" variant="primary">
            + Lập đề nghị điều chỉnh kho
          </Button>
        ) : undefined
      }
      title="Kiểm kê kho định kỳ & Đối soát sai lệch"
    >
      <div className="space-y-6">
        {isStatsError ? (
          <div
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center justify-between gap-3"
            role="alert"
          >
            <span>Không tải được số liệu tổng quan đề nghị điều chỉnh kho.</span>
            <button
              className="font-bold text-rose-700 underline hover:text-rose-900"
              onClick={() => void refetchStats()}
              type="button"
            >
              Thử lại
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              description="Tất cả đề nghị điều chỉnh"
              label="Tổng đề nghị"
              value={stats?.total ?? 0}
            />
            <StatCard
              description="Đang chờ quản lý duyệt"
              label="Chờ duyệt"
              value={stats?.pendingApproval ?? 0}
              valueColor="amber"
            />
            <StatCard
              description="Đã duyệt hoặc đã áp dụng vào kho"
              label="Đã duyệt & Áp dụng"
              value={(stats?.approved ?? 0) + (stats?.applied ?? 0)}
              valueColor="emerald"
            />
            <StatCard
              description="Từ chối hoặc người tạo hủy"
              label="Từ chối / Đã hủy"
              value={(stats?.rejected ?? 0) + (stats?.cancelled ?? 0)}
              valueColor="rose"
            />
          </div>
        )}

        <section
          aria-label="Danh mục kiểm kê toàn bộ kho sách"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Danh mục kiểm kê toàn bộ kho sách</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Người kiểm: <strong className="text-slate-800">{currentUserName}</strong> · Quét mã vạch để tự động tick chọn & nhảy đến đúng bản sách trên bảng; tồn kho chỉ thay đổi sau khi Quản lý duyệt đề nghị.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                icon={<History className="h-4 w-4" />}
                onClick={() => setIsRequestsModalOpen(true)}
                type="button"
                variant="outline"
              >
                Đề nghị đã lập ({stats?.total ?? 0})
              </Button>
              <Button
                icon={<ExternalLink className="h-4 w-4" />}
                onClick={() => navigate('/approvals')}
                type="button"
                variant="ghost"
              >
                Trung tâm Phê duyệt
              </Button>
            </div>
          </div>

          <form className="flex flex-wrap gap-2" onSubmit={(e) => void handleScanSubmit(e)}>
            <input
              aria-label="Quét hoặc nhập CopyBarcode để tự động tick chọn"
              className="flex-1 min-w-60 rounded-xl border-2 border-indigo-200 bg-indigo-50/20 py-3 px-4 font-mono text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:bg-white focus:outline-hidden"
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Quét hoặc nhập CopyBarcode để tự động tick chọn & nhảy tới đúng dòng..."
              type="text"
              value={scanInput}
            />
            <Button disabled={scanning} type="submit" variant="primary">
              {scanning ? 'Đang định vị...' : 'Quét & Chọn'}
            </Button>
          </form>

          {scanError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800" role="alert">
              {scanError}
            </div>
          )}

          <div className="space-y-3 border-t border-slate-100 pt-4">
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_180px_180px_185px_150px]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  aria-label="Tìm theo tên đầu sách hoặc CopyBarcode"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-4 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-hidden disabled:opacity-60"
                  disabled={showSelectedOnly}
                  onChange={(e) => {
                    setSearchTerm(e.target.value)
                    setPage(1)
                  }}
                  placeholder="Tìm tên đầu sách hoặc CopyBarcode..."
                  type="search"
                  value={searchTerm}
                />
              </div>

              <SelectBox
                disabled={showSelectedOnly}
                hideLabel
                label="Lọc theo thể loại"
                onChange={(val) => {
                  setCategoryFilter(val)
                  setPage(1)
                }}
                options={categoryOptions}
                searchPlaceholder="Tìm thể loại..."
                value={categoryFilter}
              />

              <SelectBox
                disabled={showSelectedOnly}
                hideLabel
                isLoading={seriesQuery.isFetching}
                label="Lọc theo bộ sách"
                onChange={(val) => {
                  setSeriesFilter(val)
                  setPage(1)
                }}
                onSearchChange={setSeriesSearch}
                options={seriesOptions}
                searchPlaceholder="Tìm bộ sách..."
                value={seriesFilter}
              />

              <SelectBox
                disabled={showSelectedOnly}
                hideLabel
                label="Lọc theo trạng thái"
                onChange={(val) => {
                  setStatusFilter(val)
                  setPage(1)
                }}
                options={INVENTORY_STATUS_OPTIONS}
                searchable={false}
                value={statusFilter}
              />

              <SelectBox
                disabled={showSelectedOnly}
                hideLabel
                label="Lọc theo kênh sử dụng"
                onChange={(val) => {
                  setAvailabilityFilter(val)
                  setPage(1)
                }}
                options={INVENTORY_AVAILABILITY_OPTIONS}
                searchable={false}
                value={availabilityFilter}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  aria-label="Chế độ hiển thị kho kiểm kê"
                  className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs"
                  role="group"
                >
                  <button
                    aria-pressed={!showSelectedOnly}
                    className={`rounded-md px-3 py-1.5 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                      !showSelectedOnly
                        ? 'bg-white text-indigo-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    onClick={() => {
                      setShowSelectedOnly(false)
                      setPage(1)
                    }}
                    type="button"
                  >
                    Toàn bộ kho ({catalogPage?.totalCount ?? 0})
                  </button>
                  <button
                    aria-pressed={showSelectedOnly}
                    className={`rounded-md px-3 py-1.5 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                      showSelectedOnly
                        ? 'bg-white text-indigo-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    onClick={() => {
                      setShowSelectedOnly(true)
                      setPage(1)
                    }}
                    type="button"
                  >
                    Đã chọn ({selectedCopies.length})
                  </button>
                </div>

                {hasActiveFilters && !showSelectedOnly && (
                  <Button onClick={handleResetFilters} size="sm" type="button" variant="ghost">
                    Xóa bộ lọc
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedCopies.length > 0 && (
                  <>
                    <span className="text-xs text-slate-600">
                      Đã chọn <strong className="text-indigo-700">{selectedCopies.length}</strong> bản sách
                    </span>
                    {canCreateRequest && (
                      <Button
                        onClick={() => handleCreateFromCopies(selectedCopies)}
                        size="sm"
                        type="button"
                        variant="primary"
                      >
                        Lập đề nghị cho {selectedCopies.length} cuốn đã chọn
                      </Button>
                    )}
                    <Button
                      onClick={() => {
                        setSelectedMap({})
                        setLastScannedCopyId(null)
                      }}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Bỏ chọn tất cả
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>

          <InventoryCatalogTable
            canCreateRequest={canCreateRequest}
            copies={visibleCopies}
            currentPage={visibleCurrentPage}
            isError={!showSelectedOnly && copiesQuery.isError}
            isFetching={!showSelectedOnly && copiesQuery.isFetching}
            isLoading={!showSelectedOnly && copiesQuery.isLoading}
            lastScannedCopyId={lastScannedCopyId}
            onChangePage={setPage}
            onCreateRequestForCopy={(copy) => handleCreateFromCopies([toSelectedInventoryCopy(copy)])}
            onOpenLifecycle={(copyId) => setLifecycleCopyId(copyId)}
            onRetry={() => void copiesQuery.refetch()}
            onToggleAllVisible={(shouldSelect) =>
              setSelectedMap((prev) => toggleVisibleCopiesSelection(prev, visibleCopies, shouldSelect))
            }
            onToggleCopy={(copy) => setSelectedMap((prev) => toggleSelectedCopy(prev, copy))}
            selectedMap={selectedMap}
            showSelectedOnly={showSelectedOnly}
            totalCount={visibleTotalCount}
            totalPages={visibleTotalPages}
          />
        </section>
      </div>

      {isRequestsModalOpen && (
        <AdjustmentRequestsModal
          onClose={() => setIsRequestsModalOpen(false)}
          onNavigateApprovals={() => {
            setIsRequestsModalOpen(false)
            navigate('/approvals')
          }}
          onSelectRequest={(requestId) => {
            setIsRequestsModalOpen(false)
            setSelectedRequestId(requestId)
          }}
        />
      )}

      <AdjustmentDetailDrawer
        currentUserId={currentUserId}
        isAdmin={isAdmin}
        onClose={() => setSelectedRequestId(null)}
        requestId={selectedRequestId}
      />

      <BookCopyLifecycleDrawer
        copyId={lifecycleCopyId}
        initialCopy={activeLifecycleCopy}
        onClose={() => setLifecycleCopyId(null)}
      />

      {canCreateRequest && (
        <CreateAdjustmentModal
          initialRows={modalRows}
          isOpen={isModalOpen}
          key={modalSeed}
          onClose={() => setIsModalOpen(false)}
          onSuccess={() => {
            notify.success(
              'Đã gửi đề nghị điều chỉnh kho thành công! Bạn có thể tiếp tục kiểm kê hoặc xem trong "Đề nghị đã lập".',
            )
            setSelectedMap({})
            setLastScannedCopyId(null)
            setIsModalOpen(false)
          }}
        />
      )}
    </WarehouseWorkspace>
  )
}
