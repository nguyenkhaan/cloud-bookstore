import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { Button, ConfirmationDialog } from '@/components/common'
import {
  BarcodeLabelsPrintModal,
  type PrintableBarcodeLabelItem,
} from '@/components/common/BarcodeLabel/BarcodeLabelsPrintModal'
import { useScreenAccess } from '@/hooks/useScreenAccess'
import { WarehouseWorkspace } from '../components/WarehouseWorkspace'
import { BatchSeriesImportModal } from '../components/stock-receipts/BatchSeriesImportModal'
import { QuickSupplierModal } from '../components/stock-receipts/QuickSupplierModal'
import { RecentStockReceiptsModal } from '../components/stock-receipts/RecentStockReceiptsModal'
import { StockReceiptCatalogCard } from '../components/stock-receipts/StockReceiptCatalogCard'
import { StockReceiptPricingCard } from '../components/stock-receipts/StockReceiptPricingCard'
import { StockReceiptSummarySidebar } from '../components/stock-receipts/StockReceiptSummarySidebar'
import { StockReceiptSupplierCard } from '../components/stock-receipts/StockReceiptSupplierCard'
import { useStockReceiptWorkflow } from '../components/stock-receipts/useStockReceiptWorkflow'

export default function StockReceiptsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const supplierFilterId = searchParams.get('supplierId')?.trim() || ''
  const restockEditionId = searchParams.get('editionId')?.trim() || ''
  const restockQuantity = Math.max(1, Number.parseInt(searchParams.get('quantity') ?? '1', 10) || 1)
  const { canUpdate } = useScreenAccess('stockReceipts')

  const [isSeriesModalOpen, setIsSeriesModalOpen] = useState(false)
  const [isQuickSupplierOpen, setIsQuickSupplierOpen] = useState(false)
  const [isRecentReceiptsOpen, setIsRecentReceiptsOpen] = useState(
    () => Boolean(supplierFilterId && !restockEditionId),
  )
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false)
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false)

  const workflow = useStockReceiptWorkflow({
    canUpdate,
    restockEditionId,
    restockQuantity,
    searchParams,
    setSearchParams,
    supplierFilterId,
  })

  return (
    <WarehouseWorkspace
      action={
        <div className="flex flex-wrap items-center gap-2">
          {workflow.activeReceiptId && (
            <Button
              icon={<Plus className="h-4 w-4" />}
              onClick={workflow.handleResetNewDraft}
              type="button"
              variant="ghost"
            >
              Tạo phiếu mới
            </Button>
          )}
          {workflow.canCancelDraft && (
            <Button
              disabled={workflow.isBusy}
              onClick={() => setIsCancelConfirmOpen(true)}
              type="button"
              variant="ghost"
            >
              Hủy phiếu nháp
            </Button>
          )}
          <Button
            disabled={!workflow.canEditDraft || workflow.isBusy || workflow.lines.length === 0}
            onClick={() => void workflow.handleSaveDraft()}
            variant="outline"
          >
            {workflow.isSavingDraft ? 'Đang lưu...' : 'Lưu bản nháp'}
          </Button>
        </div>
      }
      title="Lập & Quản lý Phiếu nhập kho từ NCC"
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_310px] items-start">
        <div className="space-y-6">
          <StockReceiptSupplierCard
            activeSupplierLabel={workflow.activeSupplierLabel}
            canEditDraft={workflow.canEditDraft}
            effectiveSupplierId={workflow.effectiveSupplierId}
            onChangeNote={workflow.setReceiptNote}
            onChangeSupplier={workflow.handleSelectSupplier}
            onClearSupplierFilter={() => workflow.handleToggleShowAllReceipts(true)}
            onOpenQuickSupplier={() => setIsQuickSupplierOpen(true)}
            onOpenRecentReceipts={() => setIsRecentReceiptsOpen(true)}
            receiptNote={workflow.receiptNote}
            recentReceiptCount={workflow.recentReceipts.length}
            supplierFilterId={supplierFilterId}
            supplierOptions={workflow.supplierOptions}
          />

          <StockReceiptCatalogCard
            canEditDraft={workflow.canEditDraft}
            editionOptions={workflow.editionOptions}
            effectiveSelectedEditionId={workflow.effectiveSelectedEditionId}
            lines={workflow.lines}
            onAddSelectedEdition={workflow.handleAddSelectedEdition}
            onChangeQuickSearch={workflow.setQuickSearch}
            onChangeSelectedEdition={workflow.setSelectedEditionId}
            onOpenSeriesModal={() => setIsSeriesModalOpen(true)}
            onQuickAddSubmit={workflow.handleQuickAddTitle}
            onRemoveLine={workflow.handleRemoveLine}
            onUpdateLine={workflow.handleUpdateLine}
            quickSearch={workflow.quickSearch}
            totalCopies={workflow.totals.totalCopies}
            totalTitles={workflow.totals.totalTitles}
          />

          <StockReceiptPricingCard
            activeReceiptCode={workflow.activeReceiptCode}
            canEditDraft={workflow.canEditDraft}
            canEditPricing={workflow.canEditPricing}
            canPrintBarcodes={workflow.canPrintBarcodes}
            canUpdate={canUpdate}
            isActivating={workflow.isActivating}
            isBusy={workflow.isBusy}
            isCompleting={workflow.isCompleting}
            lines={workflow.lines}
            onActivateAvailable={() => void workflow.handleActivateAvailable()}
            onConfirmGenerateBarcodes={() => void workflow.handleConfirmGenerateBarcodes()}
            onOpenPrintModal={() => setIsPrintModalOpen(true)}
            onUpdateLine={workflow.handleUpdateLine}
            receiptStage={workflow.receiptStage}
            totalCopies={workflow.totals.totalCopies}
          />
        </div>

        <StockReceiptSummarySidebar
          activeReceiptCode={workflow.activeReceiptCode}
          receiptStage={workflow.receiptStage}
          totalAmount={workflow.totals.totalAmount}
          totalCopies={workflow.totals.totalCopies}
          totalTitles={workflow.totals.totalTitles}
        />
      </div>

      {isQuickSupplierOpen && (
        <QuickSupplierModal
          onClose={() => setIsQuickSupplierOpen(false)}
          onCreated={(created) => workflow.setSupplierId(created.id)}
        />
      )}

      {isRecentReceiptsOpen && (
        <RecentStockReceiptsModal
          activeReceiptId={workflow.activeReceiptId}
          activeSupplierLabel={workflow.activeSupplierLabel}
          isFilteringBySupplier={workflow.isFilteringBySupplier}
          isLoading={workflow.isLoadingReceipts}
          onClose={() => setIsRecentReceiptsOpen(false)}
          onSelectReceipt={async (receiptId) => {
            const loaded = await workflow.handleLoadReceipt(receiptId)
            if (loaded) setIsRecentReceiptsOpen(false)
          }}
          onToggleShowAll={workflow.handleToggleShowAllReceipts}
          receipts={workflow.recentReceipts}
        />
      )}

      {isSeriesModalOpen && (
        <BatchSeriesImportModal
          onClose={() => setIsSeriesModalOpen(false)}
          onSubmit={workflow.handleBatchSeriesImport}
          seriesOptions={workflow.seriesOptions}
        />
      )}

      {isCancelConfirmOpen && (
        <ConfirmationDialog
          actions={
            <>
              <Button onClick={() => setIsCancelConfirmOpen(false)} type="button" variant="ghost">
                Quay lại
              </Button>
              <Button
                loading={workflow.isCancelling}
                onClick={async () => {
                  const cancelled = await workflow.handleCancelDraft()
                  if (cancelled) setIsCancelConfirmOpen(false)
                }}
                type="button"
                variant="danger"
              >
                {workflow.isCancelling ? 'Đang hủy...' : 'Hủy phiếu nháp'}
              </Button>
            </>
          }
          message={`Bạn có chắc muốn hủy phiếu nhập nháp ${workflow.activeReceiptCode}? Phiếu đã hủy sẽ không thể chỉnh sửa hoặc sinh mã vạch.`}
          onClose={() => setIsCancelConfirmOpen(false)}
          title="Xác nhận hủy phiếu nhập nháp"
        />
      )}

      {isPrintModalOpen && workflow.canPrintBarcodes && (
        <BarcodeLabelsPrintModal
          batchCode={workflow.activeReceiptCode}
          items={workflow.lines.flatMap((line): PrintableBarcodeLabelItem[] =>
            line.barcodes.map((bc) => ({
              barcode: bc,
              titleName: line.titleName,
              sellingPrice: line.sellingPrice,
              grade: 'A',
              subtitle: 'Đã sinh mã trong DB',
            })),
          )}
          onClose={() => setIsPrintModalOpen(false)}
          title={`In nhãn CopyBarcode đợt nhập kho (${workflow.totals.totalCopies} tem nhiệt)`}
        />
      )}
    </WarehouseWorkspace>
  )
}
