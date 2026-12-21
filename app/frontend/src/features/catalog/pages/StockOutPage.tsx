import { useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { History, Plus } from 'lucide-react'
import { Button, Card, ConfirmationDialog, Pagination, SelectBox } from '@/components/common'
import type { SelectOption } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { useAllBookCopiesQuery } from '@/features/approvals/approvals.hook'
import { useAuth } from '@/features/auth/auth.hook'
import { uploadImage } from '@/features/uploads/upload.service'
import { usePermissions } from '@/hooks/usePermissions'
import {
  useApproveStockOutMutation,
  useCancelStockOutMutation,
  useConfirmStockOutMutation,
  useCreateStockOutMutation,
  useRejectStockOutMutation,
  useStockOutsQuery,
} from '../catalog.hook'
import { getCopyByBarcode } from '../catalog.service'
import type { StockOutDetail, StockOutType } from '../catalog.type'
import { WarehouseWorkspace } from '../components/WarehouseWorkspace'
import { RecentStockOutsModal } from '../components/stock-out/RecentStockOutsModal'
import { StockOutApprovalSidebar } from '../components/stock-out/StockOutApprovalSidebar'
import { StockOutBookLinesCard } from '../components/stock-out/StockOutBookLinesCard'
import { StockOutHistoryTableCard } from '../components/stock-out/StockOutHistoryTableCard'
import {
  STOCK_OUT_TYPE_OPTIONS,
  canConfirmStockOut,
  canSubmitStockOut,
  formatDateTimeVi,
  formatVnd,
  isBlockedStockOutStatus,
  isEvidenceImageUrl,
  resolveCopyCostPrice,
  resolveStockOutStage,
  type StockOutApprovalStage,
  type StockOutBookLine,
  type StockOutHistoryLog,
} from '../components/stock-out/stock-out.utils'

const RECENT_SLIPS_PAGE_SIZE = 20

export default function StockOutPage() {
  const navigate = useNavigate()
  const { session } = useAuth()
  const { can } = usePermissions()
  const canCreateStockOut = can('StockOut.CreateStockOut')
  const canConfirmPermission = can('StockOut.ConfirmStockOut')
  const canApproveStockOut = can('StockOut.ApproveStockOut')
  const canCancelStockOut = can('StockOut.CancelStockOut')
  const actorName = session?.user?.name ?? 'Nhân viên kho'
  const seqRef = useRef(1)

  const { data: allCopies = [] } = useAllBookCopiesQuery(true)
  const [recentSlipsPage, setRecentSlipsPage] = useState(1)
  const stockOutsQuery = useStockOutsQuery({ page: recentSlipsPage, pageSize: RECENT_SLIPS_PAGE_SIZE })
  const createStockOutMutation = useCreateStockOutMutation()
  const confirmStockOutMutation = useConfirmStockOutMutation()
  const approveStockOutMutation = useApproveStockOutMutation()
  const rejectStockOutMutation = useRejectStockOutMutation()
  const cancelStockOutMutation = useCancelStockOutMutation()

  const [activeSlip, setActiveSlip] = useState<StockOutDetail | null>(null)
  const [stockOutType, setStockOutType] = useState<StockOutType>('DISPOSAL_DAMAGED')
  const [businessReason, setBusinessReason] = useState('')
  const [scanBarcodeInput, setScanBarcodeInput] = useState('')
  const [selectedDropdownBarcode, setSelectedDropdownBarcode] = useState('')
  const [lines, setLines] = useState<StockOutBookLine[]>([])
  const [approvalStage, setApprovalStage] = useState<StockOutApprovalStage>('DRAFT')
  const [isLookingUpBarcode, setIsLookingUpBarcode] = useState(false)

  const [evidenceValue, setEvidenceValue] = useState<string | null>(null)
  const [evidenceLabel, setEvidenceLabel] = useState('')
  const [evidencePreviewUrl, setEvidencePreviewUrl] = useState<string | null>(null)
  const [isUploadingEvidence, setIsUploadingEvidence] = useState(false)

  const [historyLogs, setHistoryLogs] = useState<StockOutHistoryLog[]>([])
  const [isRecentSlipsOpen, setIsRecentSlipsOpen] = useState(false)
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false)
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')

  const selectableCopyOptions = useMemo<SelectOption<string>[]>(() => {
    return allCopies
      .filter((copy) => !isBlockedStockOutStatus(copy.status))
      .map((copy) => ({
        value: copy.copyBarcode,
        label: `${copy.copyBarcode} - ${copy.titleName} (${copy.status})`,
      }))
  }, [allCopies])

  const recentSlips = useMemo(() => stockOutsQuery.data?.items ?? [], [stockOutsQuery.data])
  const recentSlipsTotal = stockOutsQuery.data?.totalCount ?? 0

  const totalCost = useMemo(
    () => lines.reduce((sum, item) => sum + item.originalCost, 0),
    [lines],
  )

  const canEditDraft = canCreateStockOut && approvalStage === 'DRAFT'
  const canSubmit = canSubmitStockOut(approvalStage, canCreateStockOut, lines.length)
  const canConfirm = canConfirmStockOut(approvalStage, canConfirmPermission)

  const applySlipDetail = (detail: StockOutDetail) => {
    setActiveSlip(detail)
    setStockOutType(detail.stockOutType)
    setBusinessReason(detail.reason)
    setApprovalStage(resolveStockOutStage(detail.status))

    const storedEvidence = detail.evidenceFileName?.trim() || null
    setEvidenceValue(storedEvidence)
    if (isEvidenceImageUrl(storedEvidence)) {
      setEvidencePreviewUrl(storedEvidence)
      setEvidenceLabel('Ảnh bằng chứng đã lưu')
    } else {
      setEvidencePreviewUrl(null)
      setEvidenceLabel(storedEvidence ?? '')
    }

    setLines(
      detail.lines.map((line) => ({
        id: line.copyId || line.copyBarcode,
        copyBarcode: line.copyBarcode,
        titleName: line.titleName,
        conditionText: `Grade ${line.conditionGrade} (${line.currentStatus})`,
        originalCost: line.costPrice,
        lineReason: line.lineReason ?? detail.reason,
      })),
    )

    setHistoryLogs(
      detail.history.map((item) => ({
        id: item.id,
        timestamp: formatDateTimeVi(item.occurredAt),
        actor: item.actorName,
        action: item.action,
        note: item.note ?? '—',
      })),
    )

    setIsRecentSlipsOpen(false)
  }

  const handleResetNewDraft = () => {
    setActiveSlip(null)
    setStockOutType('DISPOSAL_DAMAGED')
    setBusinessReason('')
    setScanBarcodeInput('')
    setSelectedDropdownBarcode('')
    setLines([])
    setApprovalStage('DRAFT')
    setEvidenceValue(null)
    setEvidenceLabel('')
    setEvidencePreviewUrl(null)
    setHistoryLogs([])
    notify.success('Đã khởi tạo phiếu xuất kho mới.')
  }

  const addBarcodeToSlip = async (barcode: string) => {
    if (!canEditDraft) return
    const trimmed = barcode.trim()
    if (!trimmed) return

    if (lines.some((line) => line.copyBarcode.toLowerCase() === trimmed.toLowerCase())) {
      notify.error(`Mã vạch ${trimmed} đã có trong danh sách xuất kho.`)
      return
    }

    setIsLookingUpBarcode(true)
    try {
      const foundCopy = await getCopyByBarcode(trimmed)
      if (isBlockedStockOutStatus(foundCopy.status)) {
        notify.error(
          `Không thể chọn ${foundCopy.copyBarcode}: Bản sách đang ở trạng thái ${foundCopy.status}.`,
        )
        return
      }

      const seq = seqRef.current++
      const titleLabel = foundCopy.titleName
        ? `${foundCopy.titleName}${foundCopy.volumeLabel ? ` - ${foundCopy.volumeLabel}` : ''}`
        : 'Đầu sách'

      const newLine: StockOutBookLine = {
        id: foundCopy.id || `out-${seq}`,
        copyBarcode: foundCopy.copyBarcode,
        titleName: titleLabel,
        conditionText: `Grade ${foundCopy.conditionGrade} (${foundCopy.status})`,
        originalCost: resolveCopyCostPrice(foundCopy),
        lineReason: '',
      }

      setLines((prev) => [...prev, newLine])
      setSelectedDropdownBarcode('')
      notify.success(`Đã thêm bản sách ${newLine.copyBarcode} vào phiếu xuất.`)
    } catch (err) {
      notify.error(
        err instanceof Error
          ? err.message
          : `Không tìm thấy bản sách vật lý có CopyBarcode "${trimmed}".`,
      )
    } finally {
      setIsLookingUpBarcode(false)
    }
  }

  const handleScanSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!scanBarcodeInput.trim() || isLookingUpBarcode) return
    const value = scanBarcodeInput
    setScanBarcodeInput('')
    void addBarcodeToSlip(value)
  }

  const handleRemoveLine = (id: string) => {
    if (!canEditDraft) return
    setLines((prev) => prev.filter((line) => line.id !== id))
  }

  const handleChangeLineReason = (lineId: string, reason: string) => {
    if (!canEditDraft) return
    setLines((prev) =>
      prev.map((item) => (item.id === lineId ? { ...item, lineReason: reason } : item)),
    )
  }

  const handleFileSelected = async (file: File | null) => {
    if (!file || !canEditDraft) return
    setIsUploadingEvidence(true)
    try {
      const uploaded = await uploadImage('BOOK_COPY_IMAGE', file)
      const uploadedUrl = uploaded.previewUrl
      if (!uploadedUrl) {
        notify.error('Không nhận được đường dẫn ảnh sau khi tải lên.')
        return
      }
      setEvidenceValue(uploadedUrl)
      setEvidencePreviewUrl(uploadedUrl)
      setEvidenceLabel(file.name)
      notify.success(`Đã tải ảnh bằng chứng "${file.name}" lên hệ thống.`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể tải ảnh bằng chứng lên hệ thống.')
    } finally {
      setIsUploadingEvidence(false)
    }
  }

  const handleClearEvidence = () => {
    if (!canEditDraft) return
    setEvidenceValue(null)
    setEvidenceLabel('')
    setEvidencePreviewUrl(null)
  }

  const handleSendForApproval = async () => {
    if (!canSubmit) return
    if (!businessReason.trim()) {
      notify.error('Vui lòng nhập Lý do nghiệp vụ trước khi gửi phê duyệt.')
      return
    }

    try {
      const created = await createStockOutMutation.mutateAsync({
        stockOutType,
        reason: businessReason.trim(),
        evidenceFileName: evidenceValue,
        lines: lines.map((line) => ({
          copyBarcode: line.copyBarcode,
          lineReason: line.lineReason.trim() || null,
        })),
      })

      applySlipDetail(created)
      notify.success(`Đã lập phiếu xuất ${created.code} (${formatVnd(created.totalCost)}) thành công!`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể gửi phiếu xuất kho.')
    }
  }

  const handleConfirmStockOut = async () => {
    if (!canConfirm || !activeSlip) return

    try {
      const confirmed = await confirmStockOutMutation.mutateAsync(activeSlip.id)
      applySlipDetail(confirmed)
      setIsConfirmModalOpen(false)
      notify.success(`Đã xác nhận xuất kho hoàn tất cho ${confirmed.copyCount} bản sách (${confirmed.code})!`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể xác nhận xuất kho.')
    }
  }

  const handleApproveStockOut = async () => {
    if (!activeSlip || !canApproveStockOut) return
    try {
      const approved = await approveStockOutMutation.mutateAsync({ stockOutId: activeSlip.id })
      applySlipDetail(approved)
      notify.success(`Đã phê duyệt phiếu xuất ${approved.code}.`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể phê duyệt phiếu xuất kho.')
    }
  }

  const handleRejectStockOut = async () => {
    if (!activeSlip || !canApproveStockOut) return
    if (!rejectReason.trim()) {
      notify.error('Vui lòng nhập lý do từ chối phiếu xuất.')
      return
    }
    try {
      const rejected = await rejectStockOutMutation.mutateAsync({
        stockOutId: activeSlip.id,
        reason: rejectReason.trim(),
      })
      applySlipDetail(rejected)
      setRejectReason('')
      setIsRejectModalOpen(false)
      notify.success(`Đã từ chối phiếu xuất ${rejected.code} và mở khóa các bản sách.`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể từ chối phiếu xuất kho.')
    }
  }

  const handleCancelStockOut = async () => {
    if (!activeSlip || !canCancelStockOut) return
    try {
      const cancelled = await cancelStockOutMutation.mutateAsync({
        stockOutId: activeSlip.id,
        reason: cancelReason.trim() || null,
      })
      applySlipDetail(cancelled)
      setCancelReason('')
      setIsCancelModalOpen(false)
      notify.success(`Đã hủy phiếu xuất ${cancelled.code} và mở khóa các bản sách.`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể hủy phiếu xuất kho.')
    }
  }

  return (
    <WarehouseWorkspace
      action={
        activeSlip ? (
          <Button
            icon={<Plus className="h-4 w-4" />}
            onClick={handleResetNewDraft}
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
          <Card bodyClassName="space-y-5" padding="lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">Thông tin phiếu xuất</h2>
              <Button
                icon={<History className="h-4 w-4" />}
                onClick={() => setIsRecentSlipsOpen(true)}
                type="button"
                variant="outline"
              >
                Phiếu xuất ({recentSlipsTotal})
              </Button>
            </div>

            <div className="grid gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <span className="block text-[11px] font-medium text-slate-500">Mã phiếu</span>
                <span className="mt-0.5 block font-mono font-bold text-slate-900">
                  {activeSlip?.code ?? 'Tự sinh khi gửi'}
                </span>
              </div>
              <div>
                <span className="block text-[11px] font-medium text-slate-500">Ngày lập</span>
                <span className="mt-0.5 block font-semibold text-slate-800">
                  {activeSlip ? formatDateTimeVi(activeSlip.createdAt) : new Date().toLocaleDateString('vi-VN')}
                </span>
              </div>
              <div>
                <span className="block text-[11px] font-medium text-slate-500">Người lập</span>
                <span className="mt-0.5 block font-semibold text-slate-800">
                  {activeSlip?.createdByName ?? actorName}
                </span>
              </div>
              <div>
                <span className="block text-[11px] font-medium text-slate-500">Người phê duyệt</span>
                <span className="mt-0.5 block font-semibold text-slate-800">
                  {activeSlip?.approvedByName ?? 'Chờ Quản trị viên duyệt'}
                </span>
              </div>
            </div>

            <div className="max-w-md">
              <SelectBox
                disabled={!canEditDraft}
                label="Loại xuất kho *"
                onChange={(val) => setStockOutType(val)}
                options={STOCK_OUT_TYPE_OPTIONS}
                searchable={false}
                value={stockOutType}
              />
            </div>

            <label className="block rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 focus-within:border-indigo-600 focus-within:ring-3 focus-within:ring-indigo-600/15">
              <span className="block text-xs font-semibold text-slate-500">Lý do nghiệp vụ *</span>
              <textarea
                className="mt-1 block w-full resize-y bg-transparent text-xs text-slate-900 outline-hidden disabled:opacity-60"
                disabled={!canEditDraft}
                onChange={(e) => setBusinessReason(e.target.value)}
                placeholder="Mô tả rõ lý do xuất hủy / hoàn trả nhà cung cấp / thất lạc..."
                rows={2}
                value={businessReason}
              />
            </label>
          </Card>

          <StockOutBookLinesCard
            canEditDraft={canEditDraft}
            isLookingUpBarcode={isLookingUpBarcode}
            lines={lines}
            onAddBarcode={(barcode) => void addBarcodeToSlip(barcode)}
            onChangeLineReason={handleChangeLineReason}
            onChangeScanInput={setScanBarcodeInput}
            onChangeSelectedDropdownBarcode={setSelectedDropdownBarcode}
            onRemoveLine={handleRemoveLine}
            onScanSubmit={handleScanSubmit}
            scanBarcodeInput={scanBarcodeInput}
            selectableCopyOptions={selectableCopyOptions}
            selectedDropdownBarcode={selectedDropdownBarcode}
            totalCost={totalCost}
          />

          <StockOutHistoryTableCard historyLogs={historyLogs} />
        </div>

        <StockOutApprovalSidebar
          approvalStage={approvalStage}
          canApprove={canApproveStockOut && Boolean(activeSlip)}
          canCancel={canCancelStockOut && Boolean(activeSlip)}
          canConfirm={canConfirm}
          canEditDraft={canEditDraft}
          canSubmit={canSubmit}
          evidenceLabel={evidenceLabel}
          evidencePreviewUrl={evidencePreviewUrl}
          isApproving={approveStockOutMutation.isPending}
          isCancelling={cancelStockOutMutation.isPending}
          isConfirming={confirmStockOutMutation.isPending}
          isRejecting={rejectStockOutMutation.isPending}
          isSubmittingApproval={createStockOutMutation.isPending}
          isUploadingEvidence={isUploadingEvidence}
          onApproveStockOut={() => void handleApproveStockOut()}
          onCancelStockOut={() => setIsCancelModalOpen(true)}
          onClearEvidence={handleClearEvidence}
          onConfirmStockOut={() => setIsConfirmModalOpen(true)}
          onFileSelected={(file) => void handleFileSelected(file)}
          onNavigateApprovals={() => navigate('/approvals')}
          onRejectStockOut={() => setIsRejectModalOpen(true)}
          onSendForApproval={() => void handleSendForApproval()}
        />
      </div>

      {isRecentSlipsOpen && (
        <RecentStockOutsModal
          activeSlipId={activeSlip?.id ?? null}
          isLoading={stockOutsQuery.isLoading}
          onClose={() => setIsRecentSlipsOpen(false)}
          onSelectSlip={applySlipDetail}
          pagination={stockOutsQuery.data && (
            <Pagination
              entityLabel="phiếu xuất"
              isFetching={stockOutsQuery.isFetching}
              onPageChange={setRecentSlipsPage}
              page={recentSlipsPage}
              pageSize={RECENT_SLIPS_PAGE_SIZE}
              totalCount={recentSlipsTotal}
              totalPages={stockOutsQuery.data.totalPages}
            />
          )}
          slips={recentSlips}
          totalCount={recentSlipsTotal}
        />
      )}

      {isConfirmModalOpen && activeSlip && (
        <ConfirmationDialog
          actions={
            <>
              <Button onClick={() => setIsConfirmModalOpen(false)} type="button" variant="ghost">
                Quay lại
              </Button>
              <Button
                loading={confirmStockOutMutation.isPending}
                onClick={() => void handleConfirmStockOut()}
                type="button"
                variant="danger"
              >
                {confirmStockOutMutation.isPending ? 'Đang xác nhận...' : 'Xác nhận xuất kho'}
              </Button>
            </>
          }
          message={`Bạn có chắc muốn xác nhận xuất kho phiếu ${activeSlip.code} (${activeSlip.copyCount} bản sách)? Trạng thái các bản sách sẽ được chuyển sang xuất hủy / rời kho và không thể hoàn tác.`}
          onClose={() => setIsConfirmModalOpen(false)}
          title="Xác nhận hoàn tất xuất kho"
        />
      )}

      {isRejectModalOpen && activeSlip && (
        <ConfirmationDialog
          actions={
            <div className="w-full space-y-3">
              <label className="block text-left text-xs font-medium text-slate-700">
                Lý do từ chối *
                <textarea
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  placeholder="Nhập lý do từ chối phiếu xuất kho..."
                  rows={2}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                />
              </label>
              <div className="flex justify-end gap-2">
                <Button onClick={() => setIsRejectModalOpen(false)} type="button" variant="ghost">
                  Quay lại
                </Button>
                <Button
                  disabled={!rejectReason.trim() || rejectStockOutMutation.isPending}
                  loading={rejectStockOutMutation.isPending}
                  onClick={() => void handleRejectStockOut()}
                  type="button"
                  variant="danger"
                >
                  Xác nhận từ chối
                </Button>
              </div>
            </div>
          }
          message={`Từ chối phiếu xuất ${activeSlip.code}? Toàn bộ bản sách đang khóa sẽ được mở khóa về trạng thái trước đó.`}
          onClose={() => setIsRejectModalOpen(false)}
          title="Từ chối phiếu xuất kho"
        />
      )}

      {isCancelModalOpen && activeSlip && (
        <ConfirmationDialog
          actions={
            <div className="w-full space-y-3">
              <label className="block text-left text-xs font-medium text-slate-700">
                Lý do hủy (tùy chọn)
                <textarea
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  placeholder="VD: Lập nhầm mã sách, cần lập lại phiếu mới..."
                  rows={2}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                />
              </label>
              <div className="flex justify-end gap-2">
                <Button onClick={() => setIsCancelModalOpen(false)} type="button" variant="ghost">
                  Quay lại
                </Button>
                <Button
                  loading={cancelStockOutMutation.isPending}
                  onClick={() => void handleCancelStockOut()}
                  type="button"
                  variant="danger"
                >
                  Xác nhận hủy phiếu
                </Button>
              </div>
            </div>
          }
          message={`Hủy phiếu xuất ${activeSlip.code}? Toàn bộ bản sách đang khóa sẽ được trả về trạng thái trước đó.`}
          onClose={() => setIsCancelModalOpen(false)}
          title="Hủy phiếu xuất kho"
        />
      )}
    </WarehouseWorkspace>
  )
}
