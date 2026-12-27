import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { useApprovalsStatsQuery } from '@/features/approvals/approvals.hook'
import { AdjustmentDetailDrawer } from '@/features/approvals/components/AdjustmentDetailDrawer'
import { CreateAdjustmentModal } from '@/features/approvals/components/CreateAdjustmentModal'
import type { DiscrepancyRow } from '@/features/approvals/components/CreateAdjustmentModal'
import { useAuth } from '@/features/auth/auth.hook'
import { usePermissions } from '@/hooks/usePermissions'
import { BookCopyLifecycleDrawer } from '../components/BookCopyLifecycleDrawer'
import { WarehouseWorkspace } from '../components/WarehouseWorkspace'
import { AdjustmentRequestsModal } from '../components/inventory-check/AdjustmentRequestsModal'
import { InventoryCatalogControls } from '../components/inventory-check/InventoryCatalogControls'
import { InventoryCatalogTable } from '../components/inventory-check/InventoryCatalogTable'
import { InventoryCountPanel } from '../components/inventory-check/InventoryCountPanel'
import { useInventoryCheckCatalog } from '../components/inventory-check/useInventoryCheckCatalog'
import {
  buildDiscrepancyRowsFromCopies,
  toSelectedInventoryCopy,
  type SelectedInventoryCopy,
} from '../components/inventory-check/inventory-check.utils'

export default function InventoryCheckPage() {
  const navigate = useNavigate()
  const { session } = useAuth()
  const { can } = usePermissions()
  const canCreateRequest = can('InventoryAdjustmentRequests.CreateRequest')
  const canDecideRequest = can('InventoryAdjustmentRequests.UpdateRequestStatus')
  const canReadStats = can('InventoryAdjustmentRequests.GetStats')
  const canReadCounts = can('InventoryCounts.GetCounts')
  const canReadCountDetails = can('InventoryCounts.GetCountById')
  const canCreateCount = can('InventoryCounts.CreateCount')
  const canScanCount = can('InventoryCounts.ScanCopy')
  const canCloseCount = can('InventoryCounts.CloseCount')
  const canCancelCount = can('InventoryCounts.CancelCount')

  const currentUserId = session?.user?.id
  const currentUserName = session?.user?.name ?? 'Thủ kho'

  const catalog = useInventoryCheckCatalog()
  const { data: stats } = useApprovalsStatsQuery(canReadStats)

  const [isRequestsModalOpen, setIsRequestsModalOpen] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [modalSeed, setModalSeed] = useState(0)
  const [modalRows, setModalRows] = useState<DiscrepancyRow[] | undefined>(undefined)
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null)
  const [lifecycleCopyId, setLifecycleCopyId] = useState<string | null>(null)

  const openModal = (rows?: DiscrepancyRow[]) => {
    if (!canCreateRequest) return
    setModalRows(rows)
    setModalSeed((seed) => seed + 1)
    setIsModalOpen(true)
  }

  const handleCreateFromCopies = (copies: readonly SelectedInventoryCopy[]) => {
    if (!canCreateRequest || copies.length === 0) return
    const rows = buildDiscrepancyRowsFromCopies(copies)
    if (rows.length === 0) {
      notify.error('Các bản sách đã chọn đang ở trạng thái Đã bán / Đang cho thuê / Đã thanh lý nên không thể lập đề nghị điều chỉnh.')
      return
    }
    if (rows.length < copies.length) {
      notify.error(`Đã bỏ qua ${copies.length - rows.length} bản sách không thể điều chỉnh thủ công (Đã bán / Đang cho thuê / Đã thanh lý).`)
    }
    openModal(rows)
  }

  const activeLifecycleCopy = useMemo(
    () => catalog.catalogItems.find((c) => c.id === lifecycleCopyId) ?? null,
    [catalog.catalogItems, lifecycleCopyId],
  )

  return (
    <WarehouseWorkspace
      action={
        canCreateRequest ? (
          <Button onClick={() => openModal()} type="button" variant="primary">
            Lập đề nghị điều chỉnh
          </Button>
        ) : undefined
      }
      title="Kiểm kê"
    >
      <div className="space-y-6">
        <InventoryCountPanel
          canCancelCount={canCancelCount}
          canCloseCount={canCloseCount}
          canCreateCount={canCreateCount}
          canReadCounts={canReadCounts}
          canReadCountDetails={canReadCountDetails}
          canScanCount={canScanCount}
          categoryOptions={catalog.categoryOptions}
          onClearSelectedCopies={catalog.clearSelection}
          onOpenRequestsModal={() => setIsRequestsModalOpen(true)}
          onSeriesSearchChange={catalog.setSeriesSearch}
          selectedCopies={catalog.selectedCopies}
          seriesFetching={catalog.isFetchingSeries}
          seriesOptions={catalog.seriesOptions}
        />

        <section
          aria-label="Danh mục kiểm kê toàn bộ kho sách"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs space-y-5"
        >
          <InventoryCatalogControls
            availabilityFilter={catalog.availabilityFilter}
            canCreateRequest={canCreateRequest}
            catalogTotalCount={catalog.catalogTotalCount}
            categoryFilter={catalog.categoryFilter}
            categoryOptions={catalog.categoryOptions}
            currentUserName={currentUserName}
            hasActiveFilters={catalog.hasActiveFilters}
            isFetchingSeries={catalog.isFetchingSeries}
            onChangeAvailabilityFilter={catalog.setAvailabilityFilter}
            onChangeCategoryFilter={catalog.setCategoryFilter}
            onChangeScanInput={catalog.setScanInput}
            onChangeSearchTerm={catalog.setSearchTerm}
            onChangeSeriesFilter={catalog.setSeriesFilter}
            onChangeSeriesSearch={catalog.setSeriesSearch}
            onChangeShowSelectedOnly={catalog.setShowSelectedOnly}
            onChangeStatusFilter={catalog.setStatusFilter}
            onClearSelection={catalog.clearSelection}
            onCreateFromSelected={() => handleCreateFromCopies(catalog.selectedCopies)}
            onNavigateApprovals={() => navigate('/approvals')}
            onOpenRequestsModal={() => setIsRequestsModalOpen(true)}
            onResetFilters={catalog.handleResetFilters}
            onScanSubmit={(e) => void catalog.handleScanSubmit(e)}
            pendingRequestsCount={stats?.pendingApproval ?? 0}
            scanError={catalog.scanError}
            scanInput={catalog.scanInput}
            scanning={catalog.scanning}
            searchTerm={catalog.searchTerm}
            selectedCount={catalog.selectedCopies.length}
            seriesFilter={catalog.seriesFilter}
            seriesOptions={catalog.seriesOptions}
            showSelectedOnly={catalog.showSelectedOnly}
            statusFilter={catalog.statusFilter}
          />

          <InventoryCatalogTable
            canCreateRequest={canCreateRequest}
            copies={catalog.visibleCopies}
            currentPage={catalog.visibleCurrentPage}
            isError={catalog.isError}
            isFetching={catalog.isFetching}
            isLoading={catalog.isLoading}
            lastScannedCopyId={catalog.lastScannedCopyId}
            onChangePage={catalog.setPage}
            onCreateRequestForCopy={(copy) => handleCreateFromCopies([toSelectedInventoryCopy(copy)])}
            onOpenLifecycle={(copyId) => setLifecycleCopyId(copyId)}
            onRetry={catalog.refetchCopies}
            onToggleAllVisible={catalog.handleToggleAllVisible}
            onToggleCopy={catalog.handleToggleCopy}
            selectedMap={catalog.selectedMap}
            showSelectedOnly={catalog.showSelectedOnly}
            totalCount={catalog.visibleTotalCount}
            totalPages={catalog.visibleTotalPages}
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
        isAdmin={canDecideRequest}
        key={selectedRequestId ?? 'closed'}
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
            catalog.clearSelection()
            setIsModalOpen(false)
          }}
        />
      )}
    </WarehouseWorkspace>
  )
}
