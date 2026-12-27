import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { Button, ConfirmationDialog, Pagination } from '@/components/common'
import {
  BarcodeLabelsPrintModal,
  type PrintableBarcodeLabelItem,
} from '@/components/common/BarcodeLabel/BarcodeLabelsPrintModal'
import { usePermissions } from '@/hooks/usePermissions'
import { IsbnEditionRegisterModal } from '../components/IsbnEditionRegisterModal'
import { WarehouseWorkspace } from '../components/WarehouseWorkspace'
import { BatchSeriesImportModal } from '../components/stock-receipts/BatchSeriesImportModal'
import { QuickSupplierModal } from '../components/stock-receipts/QuickSupplierModal'
import { RecentStockReceiptsModal } from '../components/stock-receipts/RecentStockReceiptsModal'
import { StockReceiptCatalogCard } from '../components/stock-receipts/StockReceiptCatalogCard'
import { StockReceiptPricingCard } from '../components/stock-receipts/StockReceiptPricingCard'
import { StockReceiptSummarySidebar } from '../components/stock-receipts/StockReceiptSummarySidebar'
import { StockReceiptSupplierCard } from '../components/stock-receipts/StockReceiptSupplierCard'
import {
  RECENT_RECEIPTS_PAGE_SIZE,
  useStockReceiptWorkflow,
} from '../components/stock-receipts/useStockReceiptWorkflow'

export default function StockReceiptsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const supplierFilterId = searchParams.get('supplierId')?.trim() || ''
  const restockEditionId = searchParams.get('editionId')?.trim() || ''
  const restockQuantity = Math.max(1, Number.parseInt(searchParams.get('quantity') ?? '1', 10) || 1)

  const { can } = usePermissions()
  const canCreateTitle = can('BookTitles.CreateTitle')
  const canCreateEdition = can('Editions.CreateEdition')
  const canCreateSupplier = can('Suppliers.CreateSupplier')
  const canCreateReceipt = can('StockReceipts.CreateStockReceipt')
  const canUpdateReceipt = can('StockReceipts.UpdateStockReceipt')
  const canCompleteReceipt = can('StockReceipts.CompleteStockReceipt')
  const canCancelReceipt = can('StockReceipts.CancelStockReceipt')
  const canActivateCopies = can('StockReceipts.ActivateReceiptCopies')

  const [isSeriesModalOpen, setIsSeriesModalOpen] = useState(false)
  const [isQuickSupplierOpen, setIsQuickSupplierOpen] = useState(false)
  const [isRecentReceiptsOpen, setIsRecentReceiptsOpen] = useState(
    () => Boolean(supplierFilterId && !restockEditionId),
  )
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false)
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false)
  const [isIsbnModalOpen, setIsIsbnModalOpen] = useState(false)
  const [isbnModalInitialQuery, setIsbnModalInitialQuery] = useState('')

  const workflow = useStockReceiptWorkflow({
    canActivateCopies,
    canCancelReceipt,
    canCompleteReceipt,
    canCreateReceipt,
    canUpdateReceipt,
    onOpenIsbnModal: (query) => {
      setIsbnModalInitialQuery(query)
      setIsIsbnModalOpen(true)
    },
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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_310px] items-start">
        <div className="min-w-0 space-y-6">
          {workflow.activeSourceType === 'CUSTOMER_BUYBACK' && (
            <div
              className="rounded-xl border border-indigo-200 bg-indigo-50/80 px-4 py-3 text-xs text-indigo-950"
              role="status"
            >
              Đang định giá phiếu thu mua từ khách ({workflow.activeReceiptCode}
              {workflow.activePartnerLabel ? ` — ${workflow.activePartnerLabel}` : ''}).
            </div>
          )}

          <StockReceiptSupplierCard
            activeSupplierLabel={workflow.activeSupplierLabel}
            canCreateSupplier={canCreateSupplier}
            canEditDraft={workflow.canEditDraft}
            effectiveSupplierId={workflow.effectiveSupplierId}
            onChangeNote={workflow.setReceiptNote}
            onChangeSupplier={workflow.handleSelectSupplier}
            onClearSupplierFilter={() => workflow.handleChangeRecentFilterMode('all_suppliers')}
            onOpenQuickSupplier={() => setIsQuickSupplierOpen(true)}
            onOpenRecentReceipts={() => setIsRecentReceiptsOpen(true)}
            receiptNote={workflow.receiptNote}
            recentReceiptCount={workflow.recentReceiptsTotal}
            supplierFilterId={supplierFilterId}
            supplierOptions={workflow.supplierOptions}
          />

          <StockReceiptCatalogCard
            canCreateEdition={canCreateEdition}
            canEditDraft={workflow.canEditDraft}
            editionOptions={workflow.editionOptions}
            effectiveSelectedEditionId={workflow.effectiveSelectedEditionId}
            isSearchingEditions={workflow.isSearchingEditions}
            lines={workflow.lines}
            onAddSelectedEdition={workflow.handleAddSelectedEdition}
            onChangeEditionSearch={workflow.setEditionSearch}
            onChangeQuickSearch={workflow.setQuickSearch}
            onChangeSelectedEdition={workflow.handleSelectEdition}
            onOpenIsbnModal={() => {
              setIsbnModalInitialQuery(workflow.quickSearch.trim())
              setIsIsbnModalOpen(true)
            }}
            onOpenSeriesModal={() => setIsSeriesModalOpen(true)}
            onQuickAddSubmit={(e) => void workflow.handleQuickAddTitle(e)}
            onRemoveLine={workflow.handleRemoveLine}
            onUpdateLine={workflow.handleUpdateLine}
            quickSearch={workflow.quickSearch}
            totalCopies={workflow.totals.totalCopies}
            totalTitles={workflow.totals.totalTitles}
          />

          <StockReceiptPricingCard
            activeReceiptCode={workflow.activeReceiptCode}
            canActivate={canActivateCopies}
            canComplete={workflow.canComplete}
            canEditDraft={workflow.canEditDraft}
            canEditPricing={workflow.canEditPricing}
            canPrintBarcodes={workflow.canPrintBarcodes}
            isActivating={workflow.isActivating}
            isBusy={workflow.isBusy}
            isCompleting={workflow.isCompleting}
            lines={workflow.lines}
            onActivateAvailable={() => void workflow.handleActivateAvailable()}
            onApplyPricingSuggestion={workflow.handleApplyPricingSuggestion}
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

      {isIsbnModalOpen && (
        <IsbnEditionRegisterModal
          canCreateTitle={canCreateTitle}
          initialIsbn={isbnModalInitialQuery}
          onClose={() => {
            setIsIsbnModalOpen(false)
            setIsbnModalInitialQuery('')
          }}
          onEditionRegistered={(createdEdition, resolvedTitle) => {
            workflow.addEditionRecordToLines(createdEdition, resolvedTitle, 1)
            workflow.setQuickSearch('')
          }}
          onSelectLocalEdition={(selectedEdition) => {
            workflow.addEditionRecordToLines(
              selectedEdition,
              workflow.titlesById.get(selectedEdition.titleId),
              1,
            )
            workflow.setQuickSearch('')
          }}
          titles={workflow.titles}
        />
      )}

      {isRecentReceiptsOpen && (
        <RecentStockReceiptsModal
          activeReceiptId={workflow.activeReceiptId}
          activeSupplierLabel={workflow.activeSupplierLabel}
          filterMode={workflow.recentFilterMode}
          isLoading={workflow.isLoadingReceipts}
          onChangeFilterMode={workflow.handleChangeRecentFilterMode}
          search={workflow.recentReceiptsSearch}
          onSearchChange={workflow.setRecentReceiptsSearch}
          status={workflow.recentReceiptsStatus}
          onStatusChange={workflow.setRecentReceiptsStatus}
          onClose={() => setIsRecentReceiptsOpen(false)}
          onSelectReceipt={async (receiptId) => {
            const loaded = await workflow.handleLoadReceipt(receiptId)
            if (loaded) setIsRecentReceiptsOpen(false)
          }}
          pagination={workflow.hasReceiptsData && (
            <Pagination
              entityLabel="phiếu nhập"
              isFetching={workflow.isFetchingReceipts}
              onPageChange={workflow.setRecentReceiptsPage}
              page={workflow.recentReceiptsPage}
              pageSize={RECENT_RECEIPTS_PAGE_SIZE}
              totalCount={workflow.recentReceiptsTotal}
              totalPages={workflow.recentReceiptsTotalPages}
            />
          )}
          receipts={workflow.recentReceipts}
          totalCount={workflow.recentReceiptsTotal}
        />
      )}

      {isSeriesModalOpen && (
        <BatchSeriesImportModal
          isSearchingSeries={workflow.isSearchingSeries}
          onChangeSeriesSearch={workflow.setSeriesSearch}
          onClose={() => {
            workflow.setSeriesSearch('')
            setIsSeriesModalOpen(false)
          }}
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
          message={`Hủy phiếu nhập nháp ${workflow.activeReceiptCode}? Phiếu đã hủy không sửa được nữa.`}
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
              grade: line.conditionGrade,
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
