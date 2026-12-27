import { useMemo, useRef, useState } from 'react'
import { copyStatusLabel } from '@/lib/status-labels'
import type { FormEvent } from 'react'
import type { SelectOption } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { useAllBookCopiesQuery } from '@/features/approvals/approvals.hook'
import { uploadImage } from '@/features/uploads/upload.service'
import {
  useApproveStockOutMutation,
  useCancelStockOutMutation,
  useConfirmStockOutMutation,
  useCreateStockOutMutation,
  useRejectStockOutMutation,
  useStockOutsQuery,
} from '../../catalog.hook'
import { getCopyByBarcode } from '../../catalog.service'
import type {
  StockReceiptStatus, StockOutDetail, StockOutType } from '../../catalog.type'
import {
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
} from './stock-out.utils'

export const RECENT_SLIPS_PAGE_SIZE = 20

type UseStockOutWorkflowParams = {
  canApproveStockOut: boolean
  canCancelStockOut: boolean
  canConfirmPermission: boolean
  canCreateStockOut: boolean
  canReadCopies: boolean
  currentUserId?: string
  isAdmin: boolean
}

export function useStockOutWorkflow({
  canApproveStockOut,
  canCancelStockOut,
  canConfirmPermission,
  canCreateStockOut,
  canReadCopies,
  currentUserId,
  isAdmin,
}: UseStockOutWorkflowParams) {
  const seqRef = useRef(1)

  const { data: allCopies = [] } = useAllBookCopiesQuery(canReadCopies && canCreateStockOut)
  const [recentSlipsPage, setRecentSlipsPage] = useState(1)
  const [recentSlipsSearch, setRecentSlipsSearchState] = useState('')
  const [recentSlipsStatus, setRecentSlipsStatusState] = useState<StockReceiptStatus | ''>('')
  const stockOutsQuery = useStockOutsQuery({
    search: recentSlipsSearch.trim() || undefined,
    status: recentSlipsStatus || undefined,
    page: recentSlipsPage,
    pageSize: RECENT_SLIPS_PAGE_SIZE,
  })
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

  const selectableCopyOptions = useMemo<SelectOption<string>[]>(
    () =>
      allCopies
        .filter((copy) => !isBlockedStockOutStatus(copy.status))
        .map((copy) => ({
          value: copy.copyBarcode,
          label: `${copy.copyBarcode} - ${copy.titleName} (${copyStatusLabel(copy.status)})`,
        })),
    [allCopies],
  )

  const recentSlips = useMemo(() => stockOutsQuery.data?.items ?? [], [stockOutsQuery.data])
  const recentSlipsTotal = stockOutsQuery.data?.totalCount ?? 0
  const totalCost = useMemo(() => lines.reduce((sum, item) => sum + item.originalCost, 0), [lines])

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
        conditionText: `Grade ${line.conditionGrade} (${copyStatusLabel(line.currentStatus)})`,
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
          `Không chọn được ${foundCopy.copyBarcode} vì bản đang ở trạng thái “${copyStatusLabel(foundCopy.status)}”.`,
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
        conditionText: `Grade ${foundCopy.conditionGrade} (${copyStatusLabel(foundCopy.status)})`,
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

  const handleConfirmStockOut = async (): Promise<boolean> => {
    if (!canConfirm || !activeSlip) return false
    try {
      const confirmed = await confirmStockOutMutation.mutateAsync(activeSlip.id)
      applySlipDetail(confirmed)
      notify.success(`Đã xác nhận xuất kho hoàn tất cho ${confirmed.copyCount} bản sách (${confirmed.code})!`)
      return true
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể xác nhận xuất kho.')
      return false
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

  const handleRejectStockOut = async (reason: string): Promise<boolean> => {
    if (!activeSlip || !canApproveStockOut) return false
    if (!reason.trim()) {
      notify.error('Vui lòng nhập lý do từ chối phiếu xuất.')
      return false
    }
    try {
      const rejected = await rejectStockOutMutation.mutateAsync({
        stockOutId: activeSlip.id,
        reason: reason.trim(),
      })
      applySlipDetail(rejected)
      notify.success(`Đã từ chối phiếu xuất ${rejected.code} và mở khóa các bản sách.`)
      return true
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể từ chối phiếu xuất kho.')
      return false
    }
  }

  const handleCancelStockOut = async (reason: string): Promise<boolean> => {
    if (!activeSlip || !canCancelStockOut) return false
    try {
      const cancelled = await cancelStockOutMutation.mutateAsync({
        stockOutId: activeSlip.id,
        reason: reason.trim() || null,
      })
      applySlipDetail(cancelled)
      notify.success(`Đã hủy phiếu xuất ${cancelled.code} và mở khóa các bản sách.`)
      return true
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể hủy phiếu xuất kho.')
      return false
    }
  }

  return {
    activeSlip,
    addBarcodeToSlip,
    applySlipDetail,
    approvalStage,
    businessReason,
    canApprove: canApproveStockOut && Boolean(activeSlip),
    canCancel:
      canCancelStockOut &&
      Boolean(activeSlip) &&
      (isAdmin || (Boolean(currentUserId) && activeSlip?.createdBy === currentUserId)),
    canConfirm,
    canEditDraft,
    canSubmit,
    evidenceLabel,
    evidencePreviewUrl,
    handleApproveStockOut,
    handleCancelStockOut,
    handleChangeLineReason,
    handleClearEvidence,
    handleConfirmStockOut,
    handleFileSelected,
    handleRejectStockOut,
    handleRemoveLine,
    handleResetNewDraft,
    handleScanSubmit,
    handleSendForApproval,
    hasSlipsData: Boolean(stockOutsQuery.data),
    historyLogs,
    isApproving: approveStockOutMutation.isPending,
    isCancelling: cancelStockOutMutation.isPending,
    isConfirming: confirmStockOutMutation.isPending,
    isErrorSlips: stockOutsQuery.isError,
    isFetchingSlips: stockOutsQuery.isFetching,
    isLoadingSlips: stockOutsQuery.isLoading,
    isLookingUpBarcode,
    isRejecting: rejectStockOutMutation.isPending,
    isSubmittingApproval: createStockOutMutation.isPending,
    isUploadingEvidence,
    lines,
    refetchSlips: () => void stockOutsQuery.refetch(),
    recentSlips,
    recentSlipsPage,
    recentSlipsTotal,
    recentSlipsTotalPages: stockOutsQuery.data?.totalPages ?? 1,
    scanBarcodeInput,
    selectableCopyOptions,
    selectedDropdownBarcode,
    setBusinessReason,
    setRecentSlipsPage,
    recentSlipsSearch,
    recentSlipsStatus,
    setRecentSlipsSearch: (value: string) => { setRecentSlipsSearchState(value); setRecentSlipsPage(1) },
    setRecentSlipsStatus: (value: StockReceiptStatus | '') => { setRecentSlipsStatusState(value); setRecentSlipsPage(1) },
    setScanBarcodeInput,
    setSelectedDropdownBarcode,
    setStockOutType,
    stockOutType,
    totalCost,
  }
}
