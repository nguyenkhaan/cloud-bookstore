import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SetURLSearchParams } from 'react-router-dom'
import type { SelectOption } from '@/components/common'
import { notify } from '@/components/common/Toast'
import {
  useActivateStockReceiptCopiesMutation,
  useAllEditionsQuery,
  useCancelStockReceiptMutation,
  useCompleteStockReceiptMutation,
  useCreateStockReceiptMutation,
  useSeriesQuery,
  useStockReceiptsQuery,
  useSupplierDetailQuery,
  useSuppliersQuery,
  useTitlesQuery,
  useUpdateStockReceiptMutation,
} from '../../catalog.hook'
import { getStockReceipt } from '../../catalog.service'
import type { StockReceiptDetail } from '../../catalog.type'
import type { BatchSeriesImportParams } from './BatchSeriesImportModal'
import {
  buildLineFromEdition,
  canEditReceiptDraft,
  canEditReceiptPricing,
  canPrintReceiptBarcodes,
  computeDiscountPct,
  mapReceiptDetailToDraftLines,
  mergeReceiptLines,
  resolveReceiptStage,
  selectSeriesEditionsForRange,
  type DraftReceiptLine,
  type ReceiptStage,
} from './stock-receipts.utils'

type UseStockReceiptWorkflowParams = {
  canUpdate: boolean
  restockEditionId: string
  restockQuantity: number
  searchParams: URLSearchParams
  setSearchParams: SetURLSearchParams
  supplierFilterId: string
}

export function useStockReceiptWorkflow({
  canUpdate,
  restockEditionId,
  restockQuantity,
  searchParams,
  setSearchParams,
  supplierFilterId,
}: UseStockReceiptWorkflowParams) {
  const lineSeqRef = useRef(1)
  const prefilledRestockKeyRef = useRef('')

  const suppliersQuery = useSuppliersQuery({ isActive: true })
  const filteredSupplierQuery = useSupplierDetailQuery(supplierFilterId)
  const seriesQuery = useSeriesQuery()
  const titlesQuery = useTitlesQuery()
  const editionsQuery = useAllEditionsQuery()

  const createReceiptMutation = useCreateStockReceiptMutation()
  const updateReceiptMutation = useUpdateStockReceiptMutation()
  const completeReceiptMutation = useCompleteStockReceiptMutation()
  const activateCopiesMutation = useActivateStockReceiptCopiesMutation()
  const cancelReceiptMutation = useCancelStockReceiptMutation()

  const [activeReceiptId, setActiveReceiptId] = useState<string | null>(null)
  const [activeReceiptCode, setActiveReceiptCode] = useState('PN-NHAP-MOI')
  const [supplierId, setSupplierId] = useState('')
  const [receiptNote, setReceiptNote] = useState('')
  const [lines, setLines] = useState<DraftReceiptLine[]>([])
  const [selectedEditionId, setSelectedEditionId] = useState('')
  const [quickSearch, setQuickSearch] = useState('')
  const [receiptStage, setReceiptStage] = useState<ReceiptStage>('DRAFT')
  const [showAllSuppliersInModal, setShowAllSuppliersInModal] = useState(false)

  const suppliers = useMemo(() => suppliersQuery.data ?? [], [suppliersQuery.data])
  const titles = useMemo(() => titlesQuery.data ?? [], [titlesQuery.data])
  const editions = useMemo(() => editionsQuery.data ?? [], [editionsQuery.data])

  const effectiveSupplierId =
    supplierId ||
    (supplierFilterId && suppliers.some((s) => s.id === supplierFilterId) ? supplierFilterId : '') ||
    (suppliers[0]?.id ?? '')

  const selectedModalSupplierId = supplierId || supplierFilterId || effectiveSupplierId
  const activeReceiptsSupplierId = showAllSuppliersInModal
    ? undefined
    : (selectedModalSupplierId || undefined)

  const receiptsQuery = useStockReceiptsQuery({
    supplierId: activeReceiptsSupplierId,
    pageSize: 20,
  })
  const recentReceipts = useMemo(() => receiptsQuery.data ?? [], [receiptsQuery.data])

  const activeSupplierLabel = useMemo(() => {
    if (!selectedModalSupplierId) return ''
    const matched =
      suppliers.find((s) => s.id === selectedModalSupplierId) ??
      (filteredSupplierQuery.data?.id === selectedModalSupplierId ? filteredSupplierQuery.data : undefined)
    return matched ? `${matched.code} - ${matched.name}` : 'Nhà cung cấp đang chọn'
  }, [filteredSupplierQuery.data, selectedModalSupplierId, suppliers])

  const effectiveSelectedEditionId = selectedEditionId || (editions[0]?.id ?? '')

  const titlesById = useMemo(
    () => new Map(titles.map((title) => [title.id, title])),
    [titles],
  )

  useEffect(() => {
    if (!restockEditionId || editions.length === 0 || titlesQuery.isLoading) return
    const key = `${restockEditionId}:${restockQuantity}`
    if (prefilledRestockKeyRef.current === key) return

    const targetEdition = editions.find((ed) => ed.id === restockEditionId)
    if (!targetEdition) return

    prefilledRestockKeyRef.current = key
    const built = buildLineFromEdition(
      targetEdition,
      titlesById.get(targetEdition.titleId),
      `line-${lineSeqRef.current++}`,
      restockQuantity,
    )
    setLines((prev) => mergeReceiptLines(prev, [built]))
    setSelectedEditionId(restockEditionId)
    if (supplierFilterId) setSupplierId(supplierFilterId)

    const next = new URLSearchParams(searchParams)
    next.delete('editionId')
    next.delete('quantity')
    setSearchParams(next, { replace: true })
  }, [
    editions,
    restockEditionId,
    restockQuantity,
    searchParams,
    setSearchParams,
    supplierFilterId,
    titlesById,
    titlesQuery.isLoading,
  ])

  const supplierOptions = useMemo<SelectOption<string>[]>(
    () => suppliers.map((s) => ({ value: s.id, label: `${s.code} - ${s.name}` })),
    [suppliers],
  )

  const editionOptions = useMemo<SelectOption<string>[]>(
    () =>
      editions.map((ed) => {
        const title = titlesById.get(ed.titleId)
        const titleLabel = title
          ? `${title.name}${title.volumeLabel ? ` (${title.volumeLabel})` : ''}`
          : 'Đầu sách'
        const isbnPart = ed.isbn ? `ISBN ${ed.isbn}` : 'Chưa có ISBN'
        const pubPart = [ed.publisher, ed.publishYear].filter(Boolean).join(' ')
        return {
          value: ed.id,
          label: `${titleLabel} - ${isbnPart}${pubPart ? ` - ${pubPart}` : ''}`,
        }
      }),
    [editions, titlesById],
  )

  const seriesOptions = useMemo<SelectOption<string>[]>(
    () => (seriesQuery.data ?? []).map((s) => ({ value: s.id, label: s.name })),
    [seriesQuery.data],
  )

  const totals = useMemo(
    () => ({
      totalCopies: lines.reduce((sum, line) => sum + line.quantity, 0),
      totalTitles: lines.length,
      totalAmount: lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0),
    }),
    [lines],
  )

  const canEditDraft = canEditReceiptDraft(receiptStage, canUpdate)
  const canEditPricing = canEditReceiptPricing(receiptStage, canUpdate)
  const canPrintBarcodes = canPrintReceiptBarcodes(receiptStage, lines)
  const canCancelDraft = canUpdate && Boolean(activeReceiptId) && receiptStage === 'DRAFT'

  const isSavingDraft = createReceiptMutation.isPending || updateReceiptMutation.isPending
  const isBusy =
    isSavingDraft ||
    completeReceiptMutation.isPending ||
    activateCopiesMutation.isPending ||
    cancelReceiptMutation.isPending

  const clearSupplierFilterParam = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('supplierId')
    setSearchParams(next, { replace: true })
  }

  const handleToggleShowAllReceipts = (showAll: boolean) => {
    setShowAllSuppliersInModal(showAll)
    if (showAll && supplierFilterId) clearSupplierFilterParam()
  }

  const handleSelectSupplier = (val: string) => {
    setSupplierId(val)
    setShowAllSuppliersInModal(false)
    if (supplierFilterId) clearSupplierFilterParam()
  }

  const applyReceiptDetail = (detail: StockReceiptDetail) => {
    setActiveReceiptId(detail.id)
    setActiveReceiptCode(detail.code)
    setSupplierId(detail.supplierId ?? '')
    setReceiptNote(detail.note ?? '')
    setReceiptStage(resolveReceiptStage(detail))
    setLines(mapReceiptDetailToDraftLines(detail))
  }

  const handleLoadReceipt = async (receiptId: string): Promise<boolean> => {
    try {
      const detail = await getStockReceipt(receiptId)
      applyReceiptDetail(detail)
      notify.success(`Đã nạp phiếu nhập ${detail.code}.`)
      return true
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể tải chi tiết phiếu nhập.')
      return false
    }
  }

  const handleResetNewDraft = () => {
    setActiveReceiptId(null)
    setActiveReceiptCode('PN-NHAP-MOI')
    setReceiptStage('DRAFT')
    setReceiptNote('')
    setLines([])
    setQuickSearch('')
    notify.success('Đã khởi tạo phiếu nhập mới.')
  }

  const handleUpdateLine = (id: string, patch: Partial<DraftReceiptLine>) => {
    setLines((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        const updated = { ...item, ...patch }
        updated.discountPct = computeDiscountPct(updated.coverPrice, updated.unitCost)
        return updated
      }),
    )
  }

  const handleRemoveLine = (id: string) => {
    setLines((prev) => prev.filter((line) => line.id !== id))
  }

  const addEditionToLines = (editionId: string, quantity = 1, customCost?: number) => {
    const edition = editions.find((e) => e.id === editionId)
    if (!edition) return
    const built = buildLineFromEdition(
      edition,
      titlesById.get(edition.titleId),
      `line-${lineSeqRef.current++}`,
      quantity,
      customCost,
    )
    const existed = lines.some((l) => l.editionId === editionId)
    setLines((prev) => mergeReceiptLines(prev, [built]))
    notify.success(
      existed
        ? `Đã cộng thêm ${quantity} cuốn cho "${built.titleName}".`
        : `Đã thêm "${built.titleName}" vào phiếu nhập.`,
    )
  }

  const handleAddSelectedEdition = () => {
    if (!canEditDraft) return
    if (!effectiveSelectedEditionId) {
      notify.error('Vui lòng chọn một ấn bản để thêm vào phiếu.')
      return
    }
    addEditionToLines(effectiveSelectedEditionId, 1)
  }

  const handleQuickAddTitle = (event: FormEvent) => {
    event.preventDefault()
    if (!canEditDraft) return

    const term = quickSearch.trim().toLowerCase()
    if (!term) {
      handleAddSelectedEdition()
      return
    }

    const normalizedTerm = term.replace(/-/g, '')
    const matchedEdition = editions.find((ed) => {
      const title = titlesById.get(ed.titleId)
      const isbnMatch = ed.isbn?.toLowerCase().replace(/-/g, '').includes(normalizedTerm)
      const titleMatch = title?.name.toLowerCase().includes(term)
      return Boolean(isbnMatch || titleMatch)
    })

    if (!matchedEdition) {
      notify.error(`Không tìm thấy ấn bản nào khớp với "${quickSearch}".`)
      return
    }

    addEditionToLines(matchedEdition.id, 1)
    setQuickSearch('')
  }

  const handleBatchSeriesImport = ({
    seriesId,
    fromVol,
    toVol,
    quantityEach,
    unitCost,
  }: BatchSeriesImportParams): boolean => {
    if (!canEditDraft) return false
    if (!seriesId) {
      notify.error('Vui lòng chọn một bộ sách.')
      return false
    }

    const targetEditions = selectSeriesEditionsForRange(seriesId, fromVol, toVol, titles, editions)
    if (targetEditions.length === 0) {
      notify.error(`Không tìm thấy ấn bản nào thuộc bộ sách đã chọn trong khoảng tập ${fromVol}–${toVol}.`)
      return false
    }

    const incoming = targetEditions.map((edition) =>
      buildLineFromEdition(
        edition,
        titlesById.get(edition.titleId),
        `line-${lineSeqRef.current++}`,
        quantityEach,
        unitCost,
      ),
    )

    setLines((prev) => mergeReceiptLines(prev, incoming))
    notify.success(`Đã thêm ${incoming.length} ấn bản thuộc bộ sách vào phiếu nhập.`)
    return true
  }

  const validateSellingPrices = (): boolean => {
    for (const line of lines) {
      if (line.sellingPrice <= 0) {
        notify.error(`Vui lòng nhập Giá bán niêm yết hợp lệ cho "${line.titleName}".`)
        return false
      }
    }
    return true
  }

  const saveDraftInternalAsync = async (): Promise<StockReceiptDetail | null> => {
    if (!effectiveSupplierId) {
      notify.error('Vui lòng chọn nhà cung cấp.')
      return null
    }
    if (lines.length === 0) {
      notify.error('Phiếu nhập cần có ít nhất 1 dòng sách.')
      return null
    }

    const payload = {
      supplierId: effectiveSupplierId,
      note: receiptNote.trim() || null,
      lines: lines.map((line) => ({
        editionId: line.editionId,
        quantity: line.quantity,
        unitCost: line.unitCost,
        conditionGrade: 'A' as const,
        availability: line.availability,
      })),
    }

    if (activeReceiptId && receiptStage === 'DRAFT') {
      return updateReceiptMutation.mutateAsync({ receiptId: activeReceiptId, request: payload })
    }
    return createReceiptMutation.mutateAsync(payload)
  }

  const handleSaveDraft = async () => {
    if (!canEditDraft) return
    try {
      const saved = await saveDraftInternalAsync()
      if (!saved) return
      applyReceiptDetail(saved)
      notify.success(`Đã lưu bản nháp phiếu nhập kho ${saved.code}.`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể lưu bản nháp phiếu nhập.')
    }
  }

  const handleConfirmGenerateBarcodes = async () => {
    if (!canEditDraft) return
    if (lines.length === 0) {
      notify.error('Phiếu nhập cần có ít nhất 1 dòng sách trước khi sinh Barcode.')
      return
    }
    if (!validateSellingPrices()) return

    try {
      const saved = await saveDraftInternalAsync()
      if (!saved) return

      const completed = await completeReceiptMutation.mutateAsync({
        receiptId: saved.id,
        request: {
          activateImmediately: false,
          note: receiptNote.trim() || null,
          lines: lines.map((uiLine, idx) => ({
            lineId: saved.lines[idx]?.id ?? uiLine.lineId,
            editionId: uiLine.editionId,
            sellingPrice: uiLine.sellingPrice,
            rentalRate: uiLine.rentalRate,
            availability: uiLine.availability,
          })),
        },
      })

      applyReceiptDetail(completed)
      notify.success(
        `Đã xác nhận phiếu ${completed.code} và sinh ${completed.generatedCopyCount} mã CopyBarcode độc bản!`,
      )
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể hoàn tất phiếu nhập kho.')
    }
  }

  const handleActivateAvailable = async () => {
    if (!canUpdate || !activeReceiptId || receiptStage !== 'BARCODE_READY') return
    if (!validateSellingPrices()) return

    try {
      const activated = await activateCopiesMutation.mutateAsync({
        receiptId: activeReceiptId,
        request: {
          lines: lines.map((line) => ({
            lineId: line.lineId,
            editionId: line.editionId,
            sellingPrice: line.sellingPrice,
            rentalRate: line.rentalRate,
            availability: line.availability,
          })),
        },
      })

      applyReceiptDetail(activated)
      notify.success(
        `Đã chuyển toàn bộ ${activated.generatedCopyCount} bản sách của phiếu ${activated.code} sang trạng thái Khả dụng (AVAILABLE)!`,
      )
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể kích hoạt trạng thái Khả dụng.')
    }
  }

  const handleCancelDraft = async (): Promise<boolean> => {
    if (!activeReceiptId || !canCancelDraft) return false
    try {
      const cancelled = await cancelReceiptMutation.mutateAsync(activeReceiptId)
      applyReceiptDetail(cancelled)
      notify.success(`Đã hủy phiếu nhập nháp ${cancelled.code}.`)
      return true
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể hủy phiếu nhập nháp.')
      return false
    }
  }

  return {
    activeReceiptCode,
    activeReceiptId,
    activeSupplierLabel,
    canCancelDraft,
    canEditDraft,
    canEditPricing,
    canPrintBarcodes,
    editionOptions,
    effectiveSelectedEditionId,
    effectiveSupplierId,
    handleActivateAvailable,
    handleAddSelectedEdition,
    handleBatchSeriesImport,
    handleCancelDraft,
    handleConfirmGenerateBarcodes,
    handleLoadReceipt,
    handleQuickAddTitle,
    handleRemoveLine,
    handleResetNewDraft,
    handleSaveDraft,
    handleSelectSupplier,
    handleToggleShowAllReceipts,
    handleUpdateLine,
    isActivating: activateCopiesMutation.isPending,
    isBusy,
    isCancelling: cancelReceiptMutation.isPending,
    isCompleting: completeReceiptMutation.isPending,
    isFilteringBySupplier: !showAllSuppliersInModal && Boolean(selectedModalSupplierId),
    isLoadingReceipts: receiptsQuery.isLoading,
    isSavingDraft,
    lines,
    quickSearch,
    receiptNote,
    receiptStage,
    recentReceipts,
    seriesOptions,
    setQuickSearch,
    setReceiptNote,
    setSelectedEditionId,
    setSupplierId,
    supplierOptions,
    totals,
  }
}
