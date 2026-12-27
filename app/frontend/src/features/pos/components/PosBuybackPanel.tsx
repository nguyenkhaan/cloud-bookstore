import { Plus, Printer } from 'lucide-react'
import { Button, Card, ConfirmationDialog, TextField } from '@/components/common'
import { BarcodeLabelsPrintModal } from '@/components/common/BarcodeLabel/BarcodeLabelsPrintModal'
import { notify } from '@/components/common/Toast'
import { IsbnEditionRegisterModal } from '@/features/catalog/components/IsbnEditionRegisterModal'
import { PosBuybackConfirmDialog } from './buyback/PosBuybackConfirmDialog'
import { PosBuybackEvaluatorCard } from './buyback/PosBuybackEvaluatorCard'
import { PosBuybackLinesTableCard } from './buyback/PosBuybackLinesTableCard'
import { PosBuybackSummarySidebar } from './buyback/PosBuybackSummarySidebar'
import { type BuybackLineItem } from './buyback/pos-buyback.utils'
import { usePosBuyback } from '../hooks/usePosBuyback'

export type { BuybackLineItem }

export function PosBuybackPanel() {
  const {
    buybackPolicy, singleItemLimit, slipTotalLimit, drawerBefore, canRegisterCatalogEdition,
    canCreateTitle, setCachedEditions, setEditionSearch, setRegisteredTitles, recentBuybacks,
    activeBuybackId, activeBuybackCode, sellerName, setSellerName, sellerPhone, setSellerPhone,
    selectedEditionId, isbnQuery, setIsbnQuery, currentTitle, setCurrentTitle,
    currentAuthorPublisher, setCurrentAuthorPublisher, currentCoverPrice, setCurrentCoverPrice,
    isManualEntry, setIsManualEntry, isLookingUp, localIsbnMatches, setLocalIsbnMatches,
    externalLookupResult, setExternalLookupResult, externalSourceBadge, candidateToRegister,
    setCandidateToRegister, selectedGrade, agreedBuyPrice, setAgreedBuyPrice, expectedSalePrice,
    setExpectedSalePrice, lines, payoutMethod, setPayoutMethod, exceedReason, setExceedReason,
    approvalStatus, isBusy, isConfirmDialogOpen, setIsConfirmDialogOpen, isPrintModalOpen,
    setIsPrintModalOpen, isReversalDialogOpen, setIsReversalDialogOpen, reversalReason,
    setReversalReason, editionsPageQuery, titles, editionOptions, suggestedRangeText,
    isCurrentItemOverLimit, summary, applyBuybackDetail, handleResetNewBuyback,
    populateFromLocalEdition, handleSelectEditionOption, handleApplyExternalCandidate,
    handleSelectGrade, handleIsbnLookup, handleAddEvaluatedBook, handleUpdateLine, handleRemoveLine,
    handleRequestApproval, handleOpenCompleteConfirm, handleCompleteBuyback,
    handleRequestBuybackReversal, printableLabels
  } = usePosBuyback()

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Thu mua sách cũ từ khách hàng</h2>
        </div>

        <div className="flex items-center gap-2">
          <Button
            icon={<Plus className="h-4 w-4" />}
            onClick={handleResetNewBuyback}
            type="button"
            variant="ghost"
          >
            Phiếu thu mua mới
          </Button>
          <Button
            disabled={approvalStatus !== 'COMPLETED' || printableLabels.length === 0}
            icon={<Printer className="h-4 w-4" />}
            onClick={() => setIsPrintModalOpen(true)}
            type="button"
            variant="outline"
          >
            In hàng loạt mã Barcode độc bản
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_330px] items-start">
        <div className="min-w-0 space-y-6">
          <Card bodyClassName="space-y-4" padding="lg">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Thông tin người bán bắt buộc</h3>
              <span className="text-xs text-slate-400">---</span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Họ tên người bán *"
                onChange={(e) => setSellerName(e.target.value)}
                placeholder="Nhập họ tên người bán..."
                required
                value={sellerName}
              />
              <TextField
                label="Số điện thoại *"
                onChange={(e) => setSellerPhone(e.target.value)}
                placeholder="Nhập số điện thoại..."
                required
                value={sellerPhone}
              />
            </div>
          </Card>

          <PosBuybackEvaluatorCard
            agreedBuyPrice={agreedBuyPrice}
            canRegisterCatalogEdition={canRegisterCatalogEdition}
            currentAuthorPublisher={currentAuthorPublisher}
            currentCoverPrice={currentCoverPrice}
            currentTitle={currentTitle}
            editionOptions={editionOptions}
            expectedSalePrice={expectedSalePrice}
            externalLookupResult={externalLookupResult}
            externalSourceBadge={externalSourceBadge}
            isbnQuery={isbnQuery}
            isCurrentItemOverLimit={isCurrentItemOverLimit}
            isLookingUp={isLookingUp}
            isManualEntry={isManualEntry}
            isSearchingEditions={editionsPageQuery.isFetching}
            localIsbnMatches={localIsbnMatches}
            onAddEvaluatedBook={handleAddEvaluatedBook}
            onApplyExternalCandidate={handleApplyExternalCandidate}
            onChangeAgreedBuyPrice={setAgreedBuyPrice}
            onChangeAuthorPublisher={setCurrentAuthorPublisher}
            onChangeCoverPrice={setCurrentCoverPrice}
            onChangeEditionSearch={setEditionSearch}
            onChangeExpectedSalePrice={setExpectedSalePrice}
            onChangeIsbnQuery={setIsbnQuery}
            onChangeTitle={setCurrentTitle}
            onIsbnLookup={(e) => void handleIsbnLookup(e)}
            onRegisterExternalCandidate={(candidate) => setCandidateToRegister(candidate)}
            onSelectEditionOption={handleSelectEditionOption}
            onSelectGrade={handleSelectGrade}
            onToggleManualEntry={() => setIsManualEntry((prev) => !prev)}
            selectedEditionId={selectedEditionId}
            selectedGrade={selectedGrade}
            suggestedRangeText={suggestedRangeText}
          />

          <PosBuybackLinesTableCard
            activeBuybackId={activeBuybackId}
            lines={lines}
            onRemoveLine={handleRemoveLine}
            onSelectRecentBuyback={applyBuybackDetail}
            onUpdateLine={handleUpdateLine}
            recentBuybacks={recentBuybacks}
          />
        </div>

        <PosBuybackSummarySidebar
          approvalStatus={approvalStatus}
          drawerAfter={summary.drawerAfter}
          drawerBefore={drawerBefore}
          exceedReason={exceedReason}
          isBusy={isBusy}
          onChangeExceedReason={setExceedReason}
          onChangePayoutMethod={setPayoutMethod}
          onCompleteBuyback={handleOpenCompleteConfirm}
          onRequestApproval={() => void handleRequestApproval()}
          onRequestReversal={activeBuybackId && approvalStatus === 'COMPLETED' ? () => setIsReversalDialogOpen(true) : undefined}
          payoutMethod={payoutMethod}
          requiresApproval={summary.requiresApproval}
          policyAvailable={Boolean(buybackPolicy)}
          singleItemLimit={singleItemLimit}
          slipTotalLimit={slipTotalLimit}
          totalCopies={summary.totalCopies}
          totalPayout={summary.totalPayout}
        />
      </div>

      {candidateToRegister && canRegisterCatalogEdition && (
        <IsbnEditionRegisterModal
          canCreateTitle={canCreateTitle}
          initialCandidate={candidateToRegister}
          initialIsbn={isbnQuery.trim()}
          onClose={() => setCandidateToRegister(null)}
          onEditionRegistered={(createdEdition, resolvedTitle) => {
            setRegisteredTitles((prev) =>
              prev.some((t) => t.id === resolvedTitle.id) ? prev : [resolvedTitle, ...prev],
            )
            setCachedEditions((prev) =>
              prev.some((ed) => ed.id === createdEdition.id) ? prev : [createdEdition, ...prev],
            )
            setLocalIsbnMatches([createdEdition])
            setExternalLookupResult(null)
            populateFromLocalEdition(createdEdition, resolvedTitle)
            notify.success(
              `Đã đăng ký ấn bản "${resolvedTitle.name}" vào danh mục và liên kết để thu mua.`,
            )
          }}
          titles={titles}
        />
      )}

      {isConfirmDialogOpen && (
        <PosBuybackConfirmDialog
          buybackCode={activeBuybackCode}
          drawerAfter={summary.drawerAfter}
          drawerBefore={drawerBefore}
          isSubmitting={isBusy}
          lines={lines}
          onClose={() => setIsConfirmDialogOpen(false)}
          onConfirm={() => void handleCompleteBuyback()}
          payoutMethod={payoutMethod}
          sellerName={sellerName.trim()}
          sellerPhone={sellerPhone.trim()}
          totalCopies={summary.totalCopies}
          totalPayout={summary.totalPayout}
        />
      )}

      {isPrintModalOpen && approvalStatus === 'COMPLETED' && printableLabels.length > 0 && (
        <BarcodeLabelsPrintModal
          batchCode={activeBuybackCode}
          items={printableLabels}
          onClose={() => setIsPrintModalOpen(false)}
          title={`In nhãn CopyBarcode sách thu mua (${printableLabels.length} tem)`}
        />
      )}

      {isReversalDialogOpen && activeBuybackId && (
        <ConfirmationDialog
          actions={
            <div className="w-full space-y-3">
              <label className="block text-left text-xs font-medium text-slate-700">
                Lý do đảo phiếu thu mua *
                <textarea
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  placeholder="VD: Nhập nhầm giá mua, khách đổi ý không bán nữa..."
                  rows={2}
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                />
              </label>
              <div className="flex justify-end gap-2">
                <Button onClick={() => setIsReversalDialogOpen(false)} type="button" variant="ghost">
                  Quay lại
                </Button>
                <Button
                  disabled={!reversalReason.trim() || isBusy}
                  loading={isBusy}
                  onClick={() => void handleRequestBuybackReversal()}
                  type="button"
                  variant="danger"
                >
                  Gửi duyệt đảo phiếu
                </Button>
              </div>
            </div>
          }
          message={`Gửi Admin duyệt đảo phiếu ${activeBuybackCode}? Duyệt xong, các bản từ phiếu này ngừng bán.`}
          onClose={() => setIsReversalDialogOpen(false)}
          title="Yêu cầu đảo phiếu thu mua"
        />
      )}
    </div>
  )
}
