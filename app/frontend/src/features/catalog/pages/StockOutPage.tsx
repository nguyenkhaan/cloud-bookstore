import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { Button, ConfirmationDialog, Pagination } from '@/components/common'
import { useAuth } from '@/features/auth/auth.hook'
import { usePermissions } from '@/hooks/usePermissions'
import { WarehouseWorkspace } from '../components/WarehouseWorkspace'
import { RecentStockOutsModal } from '../components/stock-out/RecentStockOutsModal'
import { StockOutApprovalSidebar } from '../components/stock-out/StockOutApprovalSidebar'
import { StockOutBookLinesCard } from '../components/stock-out/StockOutBookLinesCard'
import { StockOutHistoryTableCard } from '../components/stock-out/StockOutHistoryTableCard'
import { StockOutInfoCard } from '../components/stock-out/StockOutInfoCard'
import { StockOutReasonDialog } from '../components/stock-out/StockOutReasonDialog'
import {
  RECENT_SLIPS_PAGE_SIZE,
  useStockOutWorkflow,
} from '../components/stock-out/useStockOutWorkflow'

export default function StockOutPage() {
  const navigate = useNavigate()
  const { session } = useAuth()
  const { can } = usePermissions()
  const canCreateStockOut = can('StockOut.CreateStockOut')
  const canConfirmPermission = can('StockOut.ConfirmStockOut')
  const canApproveStockOut = can('StockOut.ApproveStockOut')
  const canCancelStockOut = can('StockOut.CancelStockOut')
  const canReadCopies = can('BookCopies.GetBookCopies')
  const canUploadEvidence = can('Uploads.CreateSignature')
  const actorName = session?.user?.name ?? 'Nhân viên kho'
  const currentUserId = session?.user?.id
  const isAdmin = session?.user?.role === 'ADMIN'

  const [isRecentSlipsOpen, setIsRecentSlipsOpen] = useState(false)
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false)
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')

  const workflow = useStockOutWorkflow({
    canApproveStockOut,
    canCancelStockOut,
    canConfirmPermission,
    canCreateStockOut,
    canReadCopies,
    currentUserId,
    isAdmin,
  })

  return (
    <WarehouseWorkspace
      action={
        workflow.activeSlip ? (
          <Button
            icon={<Plus className="h-4 w-4" />}
            onClick={workflow.handleResetNewDraft}
            type="button"
            variant="outline"
          >
            Tạo phiếu mới
          </Button>
        ) : undefined
      }
      title="Lập Phiếu xuất kho ngoài bán hàng"
    >
      <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900 flex items-center gap-2.5">
        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-amber-600 text-[10px] font-bold text-amber-700">
          !
        </span>
        <span>
          Phiếu xuất ngoài bán hàng chỉ cập nhật tồn và giá vốn xuất. Cần Quản lý phê duyệt trước khi chuyển trạng thái bản sách.
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] items-start">
        <div className="space-y-6">
          <StockOutInfoCard
            activeSlip={workflow.activeSlip}
            actorName={actorName}
            businessReason={workflow.businessReason}
            canEditDraft={workflow.canEditDraft}
            onChangeBusinessReason={workflow.setBusinessReason}
            onChangeStockOutType={workflow.setStockOutType}
            onOpenRecentSlips={() => setIsRecentSlipsOpen(true)}
            recentSlipsCount={workflow.recentSlipsTotal}
            stockOutType={workflow.stockOutType}
          />

          <StockOutBookLinesCard
            canEditDraft={workflow.canEditDraft}
            isLookingUpBarcode={workflow.isLookingUpBarcode}
            lines={workflow.lines}
            onAddBarcode={(barcode) => void workflow.addBarcodeToSlip(barcode)}
            onChangeLineReason={workflow.handleChangeLineReason}
            onChangeScanInput={workflow.setScanBarcodeInput}
            onChangeSelectedDropdownBarcode={workflow.setSelectedDropdownBarcode}
            onRemoveLine={workflow.handleRemoveLine}
            onScanSubmit={workflow.handleScanSubmit}
            scanBarcodeInput={workflow.scanBarcodeInput}
            selectableCopyOptions={workflow.selectableCopyOptions}
            selectedDropdownBarcode={workflow.selectedDropdownBarcode}
            totalCost={workflow.totalCost}
          />

          <StockOutHistoryTableCard historyLogs={workflow.historyLogs} />
        </div>

        <StockOutApprovalSidebar
          approvalStage={workflow.approvalStage}
          canApprove={workflow.canApprove}
          canCancel={workflow.canCancel}
          canConfirm={workflow.canConfirm}
          canEditDraft={workflow.canEditDraft}
          canSubmit={workflow.canSubmit}
          canUploadEvidence={canUploadEvidence}
          evidenceLabel={workflow.evidenceLabel}
          evidencePreviewUrl={workflow.evidencePreviewUrl}
          isApproving={workflow.isApproving}
          isCancelling={workflow.isCancelling}
          isConfirming={workflow.isConfirming}
          isRejecting={workflow.isRejecting}
          isSubmittingApproval={workflow.isSubmittingApproval}
          isUploadingEvidence={workflow.isUploadingEvidence}
          onApproveStockOut={() => void workflow.handleApproveStockOut()}
          onCancelStockOut={() => setIsCancelModalOpen(true)}
          onClearEvidence={workflow.handleClearEvidence}
          onConfirmStockOut={() => setIsConfirmModalOpen(true)}
          onFileSelected={(file) => void workflow.handleFileSelected(file)}
          onNavigateApprovals={() => navigate('/approvals')}
          onRejectStockOut={() => setIsRejectModalOpen(true)}
          onSendForApproval={() => void workflow.handleSendForApproval()}
        />
      </div>

      {isRecentSlipsOpen && (
        <RecentStockOutsModal
          activeSlipId={workflow.activeSlip?.id ?? null}
          isError={workflow.isErrorSlips}
          isLoading={workflow.isLoadingSlips}
          onClose={() => setIsRecentSlipsOpen(false)}
          onRetry={workflow.refetchSlips}
          onSelectSlip={(slip) => {
            workflow.applySlipDetail(slip)
            setIsRecentSlipsOpen(false)
          }}
          pagination={workflow.hasSlipsData && (
            <Pagination
              entityLabel="phiếu xuất"
              isFetching={workflow.isFetchingSlips}
              onPageChange={workflow.setRecentSlipsPage}
              page={workflow.recentSlipsPage}
              pageSize={RECENT_SLIPS_PAGE_SIZE}
              totalCount={workflow.recentSlipsTotal}
              totalPages={workflow.recentSlipsTotalPages}
            />
          )}
          slips={workflow.recentSlips}
          totalCount={workflow.recentSlipsTotal}
        />
      )}

      {isConfirmModalOpen && workflow.activeSlip && (
        <ConfirmationDialog
          actions={
            <>
              <Button onClick={() => setIsConfirmModalOpen(false)} type="button" variant="ghost">
                Quay lại
              </Button>
              <Button
                loading={workflow.isConfirming}
                onClick={async () => {
                  const confirmed = await workflow.handleConfirmStockOut()
                  if (confirmed) setIsConfirmModalOpen(false)
                }}
                type="button"
                variant="danger"
              >
                {workflow.isConfirming ? 'Đang xác nhận...' : 'Xác nhận xuất kho'}
              </Button>
            </>
          }
          message={`Bạn có chắc muốn xác nhận xuất kho phiếu ${workflow.activeSlip.code} (${workflow.activeSlip.copyCount} bản sách)? Trạng thái các bản sách sẽ được chuyển sang xuất hủy / rời kho và không thể hoàn tác.`}
          onClose={() => setIsConfirmModalOpen(false)}
          title="Xác nhận hoàn tất xuất kho"
        />
      )}

      {isRejectModalOpen && workflow.activeSlip && (
        <StockOutReasonDialog
          confirmLabel="Xác nhận từ chối"
          isPending={workflow.isRejecting}
          label="Lý do từ chối *"
          message={`Từ chối phiếu xuất ${workflow.activeSlip.code}? Toàn bộ bản sách đang khóa sẽ được mở khóa về trạng thái trước đó.`}
          onChangeReason={setRejectReason}
          onClose={() => setIsRejectModalOpen(false)}
          onConfirm={() => {
            void workflow.handleRejectStockOut(rejectReason).then((ok) => {
              if (ok) {
                setRejectReason('')
                setIsRejectModalOpen(false)
              }
            })
          }}
          placeholder="Nhập lý do từ chối phiếu xuất kho..."
          reason={rejectReason}
          requireReason
          title="Từ chối phiếu xuất kho"
        />
      )}

      {isCancelModalOpen && workflow.activeSlip && (
        <StockOutReasonDialog
          confirmLabel="Xác nhận hủy phiếu"
          isPending={workflow.isCancelling}
          label="Lý do hủy (tùy chọn)"
          message={`Hủy phiếu xuất ${workflow.activeSlip.code}? Toàn bộ bản sách đang khóa sẽ được trả về trạng thái trước đó.`}
          onChangeReason={setCancelReason}
          onClose={() => setIsCancelModalOpen(false)}
          onConfirm={() => {
            void workflow.handleCancelStockOut(cancelReason).then((ok) => {
              if (ok) {
                setCancelReason('')
                setIsCancelModalOpen(false)
              }
            })
          }}
          placeholder="VD: Lập nhầm mã sách, cần lập lại phiếu mới..."
          reason={cancelReason}
          title="Hủy phiếu xuất kho"
        />
      )}
    </WarehouseWorkspace>
  )
}
