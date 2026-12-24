import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { Button, ConfirmationDialog } from '@/components/common'
import { useAuth } from '@/features/auth/auth.hook'
import { useScreenAccess } from '@/hooks/useScreenAccess'
import { WarehouseWorkspace } from '../components/WarehouseWorkspace'
import { RecentStockOutsModal } from '../components/stock-out/RecentStockOutsModal'
import { StockOutApprovalSidebar } from '../components/stock-out/StockOutApprovalSidebar'
import { StockOutBookLinesCard } from '../components/stock-out/StockOutBookLinesCard'
import { StockOutHistoryTableCard } from '../components/stock-out/StockOutHistoryTableCard'
import { StockOutInfoCard } from '../components/stock-out/StockOutInfoCard'
import { useStockOutWorkflow } from '../components/stock-out/useStockOutWorkflow'

export default function StockOutPage() {
  const navigate = useNavigate()
  const { session } = useAuth()
  const { canUpdate } = useScreenAccess('stockOut')
  const actorName = session?.user?.name ?? 'Nhân viên kho'

  const [isRecentSlipsOpen, setIsRecentSlipsOpen] = useState(false)
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false)

  const workflow = useStockOutWorkflow(canUpdate)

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
            recentSlipsCount={workflow.recentSlips.length}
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
          canConfirm={workflow.canConfirm}
          canEditDraft={workflow.canEditDraft}
          canSubmit={workflow.canSubmit}
          evidenceLabel={workflow.evidenceLabel}
          evidencePreviewUrl={workflow.evidencePreviewUrl}
          isConfirming={workflow.isConfirming}
          isSubmittingApproval={workflow.isSubmittingApproval}
          isUploadingEvidence={workflow.isUploadingEvidence}
          onClearEvidence={workflow.handleClearEvidence}
          onConfirmStockOut={() => setIsConfirmModalOpen(true)}
          onFileSelected={(file) => void workflow.handleFileSelected(file)}
          onNavigateApprovals={() => navigate('/approvals')}
          onSendForApproval={() => void workflow.handleSendForApproval()}
        />
      </div>

      {isRecentSlipsOpen && (
        <RecentStockOutsModal
          activeSlipId={workflow.activeSlip?.id ?? null}
          isLoading={workflow.isLoadingSlips}
          onClose={() => setIsRecentSlipsOpen(false)}
          onSelectSlip={(slip) => {
            workflow.applySlipDetail(slip)
            setIsRecentSlipsOpen(false)
          }}
          slips={workflow.recentSlips}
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
    </WarehouseWorkspace>
  )
}
