import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SetURLSearchParams } from 'react-router-dom'
import type { SelectOption } from '@/components/common'
import { notify } from '@/components/common/Toast'
import {
  useActivateStockReceiptCopiesMutation,
  useCancelStockReceiptMutation,
  useCompleteStockReceiptMutation,
  useCreateStockReceiptMutation,
  useEditionQuery,
  useEditionsPageQuery,
  useSeriesPageQuery,
  useStockReceiptsQuery,
  useSupplierDetailQuery,
  useSuppliersQuery,
  useTitlesPageQuery,
  useUpdateStockReceiptMutation,
} from '../../catalog.hook'
import { getStockReceipt, listEditionsPage, listTitlesPage } from '../../catalog.service'
import type {
  StockReceiptStatus, BookEdition, BookTitle, StockReceiptDetail } from '../../catalog.type'
import { isLikelyIsbn, normalizeIsbnInput } from '../../isbn-lookup.utils'
import type { BatchSeriesImportParams } from './BatchSeriesImportModal'
import type { RecentReceiptsFilterMode } from './RecentStockReceiptsModal'
import {
  applyPricingSuggestion,
  buildLineFromEdition,
  canEditReceiptDraft,
  canEditReceiptPricing,
  canPrintReceiptBarcodes,
  computeDiscountPct,
  mapReceiptDetailToDraftLines,
  matchSavedLineIdForEdition,
  mergeReceiptLines,
  parseVolumeNumber,
  preserveDraftPricing,
  resolveReceiptStage,
  selectSeriesEditionsForRange,
  type DraftReceiptLine,
  type PricingSuggestionOptions,
  type ReceiptStage,
} from './stock-receipts.utils'

export const RECENT_RECEIPTS_PAGE_SIZE = 20

type UseStockReceiptWorkflowParams = {
  canActivateCopies: boolean
  canCancelReceipt: boolean
  canCompleteReceipt: boolean
  canCreateReceipt: boolean
  canUpdateReceipt: boolean
  onOpenIsbnModal: (initialQuery: string) => void
  restockEditionId: string
  restockQuantity: number
  searchParams: URLSearchParams
  setSearchParams: SetURLSearchParams
  supplierFilterId: string
}

export function useStockReceiptWorkflow({
  canActivateCopies,
  canCancelReceipt,
  canCompleteReceipt,
  canCreateReceipt,
  canUpdateReceipt,
  onOpenIsbnModal,
  restockEditionId,
  restockQuantity,
  searchParams,
  setSearchParams,
  supplierFilterId,
}: UseStockReceiptWorkflowParams) {
  const lineSeqRef = useRef(1)
  const prefilledRestockKeyRef = useRef('')

  const [editionSearch, setEditionSearch] = useState('')
  const [seriesSearch, setSeriesSearch] = useState('')
  const suppliersQuery = useSuppliersQuery({ isActive: true })
  const filteredSupplierQuery = useSupplierDetailQuery(supplierFilterId)
  const seriesQuery = useSeriesPageQuery({
    search: seriesSearch.trim() || undefined,
    isActive: true,
    page: 1,
    pageSize: 25,
  })
  const titlesQuery = useTitlesPageQuery({ page: 1, pageSize: 100 })
  const editionsQuery = useEditionsPageQuery({
    search: editionSearch.trim() || undefined,
    isActive: true,
    page: 1,
    pageSize: 25,
  })
  const [selectedEditionId, setSelectedEditionId] = useState('')
  const restockEditionQuery = useEditionQuery(restockEditionId || selectedEditionId)

  const createReceiptMutation = useCreateStockReceiptMutation()
  const updateReceiptMutation = useUpdateStockReceiptMutation()
  const completeReceiptMutation = useCompleteStockReceiptMutation()
  const activateCopiesMutation = useActivateStockReceiptCopiesMutation()
  const cancelReceiptMutation = useCancelStockReceiptMutation()

  const [activeReceiptId, setActiveReceiptId] = useState<string | null>(null)
  const [activeReceiptCode, setActiveReceiptCode] = useState('PN-NHAP-MOI')
  const [activeSourceType, setActiveSourceType] = useState<'SUPPLIER' | 'CUSTOMER_BUYBACK'>('SUPPLIER')
  const [activePartnerLabel, setActivePartnerLabel] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [receiptNote, setReceiptNote] = useState('')
  const [lines, setLines] = useState<DraftReceiptLine[]>([])
  const [quickSearch, setQuickSearch] = useState('')
  const [receiptStage, setReceiptStage] = useState<ReceiptStage>('DRAFT')
  const [recentFilterMode, setRecentFilterMode] = useState<RecentReceiptsFilterMode>('supplier')
  const [recentReceiptsPage, setRecentReceiptsPage] = useState(1)
  const [recentReceiptsSearch, setRecentReceiptsSearchState] = useState('')
  const [recentReceiptsStatus, setRecentReceiptsStatusState] = useState<StockReceiptStatus | ''>('')
  const [cachedEditions, setCachedEditions] = useState<BookEdition[]>([])

  const suppliers = useMemo(() => suppliersQuery.data ?? [], [suppliersQuery.data])
  const titles = useMemo(() => titlesQuery.data?.items ?? [], [titlesQuery.data?.items])
  const editions = useMemo(() => {
    const merged = new Map<string, BookEdition>()
    for (const ed of editionsQuery.data?.items ?? []) merged.set(ed.id, ed)
    if (restockEditionQuery.data) merged.set(restockEditionQuery.data.id, restockEditionQuery.data)
    for (const ed of cachedEditions) {
      if (!merged.has(ed.id)) merged.set(ed.id, ed)
    }
    return Array.from(merged.values())
  }, [cachedEditions, editionsQuery.data?.items, restockEditionQuery.data])

  const effectiveSupplierId =
    activeSourceType === 'CUSTOMER_BUYBACK'
      ? ''
      : (supplierId ||
        (supplierFilterId && suppliers.some((s) => s.id === supplierFilterId) ? supplierFilterId : '') ||
        (suppliers[0]?.id ?? ''))

  const selectedModalSupplierId = supplierId || supplierFilterId || effectiveSupplierId
  const activeReceiptsSupplierId =
    recentFilterMode === 'supplier' ? (selectedModalSupplierId || undefined) : undefined

  const receiptsQuery = useStockReceiptsQuery({
    supplierId: activeReceiptsSupplierId,
    sourceType: recentFilterMode === 'buyback' ? 'CUSTOMER_BUYBACK' : 'SUPPLIER',
    search: recentReceiptsSearch.trim() || undefined,
    status: recentReceiptsStatus || undefined,
    page: recentReceiptsPage,
    pageSize: RECENT_RECEIPTS_PAGE_SIZE,
  })
  const recentReceipts = useMemo(() => receiptsQuery.data?.items ?? [], [receiptsQuery.data])
  const recentReceiptsTotal = receiptsQuery.data?.totalCount ?? 0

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
    if (supplierFilterId && suppliersQuery.isLoading) return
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
    if (supplierFilterId && suppliers.some((s) => s.id === supplierFilterId)) {
      setSupplierId(supplierFilterId)
    }

    const next = new URLSearchParams(searchParams)
    next.delete('editionId')
    next.delete('quantity')
    next.delete('supplierId')
    setSearchParams(next, { replace: true })
  }, [
    editions,
    restockEditionId,
    restockQuantity,
    searchParams,
    setSearchParams,
    supplierFilterId,
    suppliers,
    suppliersQuery.isLoading,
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
          : (ed.titleName?.trim() || 'Đầu sách')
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
    () => (seriesQuery.data?.items ?? []).map((s) => ({ value: s.id, label: s.name })),
    [seriesQuery.data?.items],
  )

  const totals = useMemo(
    () => ({
      totalCopies: lines.reduce((sum, line) => sum + line.quantity, 0),
      totalTitles: lines.length,
      totalAmount: lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0),
    }),
    [lines],
  )

  const canSaveCurrentDraft = activeReceiptId ? canUpdateReceipt : canCreateReceipt
  const canEditDraft = canEditReceiptDraft(receiptStage, canSaveCurrentDraft)
  const canComplete = canCompleteReceipt && receiptStage === 'DRAFT' && (Boolean(activeReceiptId) || canCreateReceipt)
  const canEditPricing = canEditReceiptPricing(
    receiptStage,
    canSaveCurrentDraft || canCompleteReceipt,
    canActivateCopies,
  )
  const canPrintBarcodes = canPrintReceiptBarcodes(receiptStage, lines)
  const canCancelDraft = canCancelReceipt && Boolean(activeReceiptId) && receiptStage === 'DRAFT'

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

  const handleChangeRecentFilterMode = (mode: RecentReceiptsFilterMode) => {
    setRecentFilterMode(mode)
    setRecentReceiptsPage(1)
    if (mode !== 'supplier' && supplierFilterId) clearSupplierFilterParam()
  }

  const handleSelectSupplier = (val: string) => {
    setSupplierId(val)
    setRecentFilterMode('supplier')
    setRecentReceiptsPage(1)
    if (supplierFilterId) clearSupplierFilterParam()
  }

  const handleSelectEdition = (editionId: string) => {
    setSelectedEditionId(editionId)
    const matched = editions.find((ed) => ed.id === editionId)
    if (matched) {
      setCachedEditions((prev) => (prev.some((e) => e.id === matched.id) ? prev : [matched, ...prev]))
    }
  }

  const applyReceiptDetail = (detail: StockReceiptDetail, keepEnteredDraftPrices = false) => {
    setActiveReceiptId(detail.id)
    setActiveReceiptCode(detail.code)
    setActiveSourceType(detail.sourceType)
    setActivePartnerLabel(detail.supplierName ?? '')
    setSupplierId(detail.supplierId ?? '')
    setReceiptNote(detail.note ?? '')
    setReceiptStage(resolveReceiptStage(detail))
    const mapped = mapReceiptDetailToDraftLines(detail)
    setLines((prev) => (keepEnteredDraftPrices ? preserveDraftPricing(mapped, prev) : mapped))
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
    setActiveSourceType('SUPPLIER')
    setActivePartnerLabel('')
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

  const addEditionRecordToLines = (
    edition: BookEdition,
    title?: BookTitle,
    quantity = 1,
    customCost?: number,
  ) => {
    const resolvedTitle = title ?? titlesById.get(edition.titleId)
    const built = buildLineFromEdition(
      edition,
      resolvedTitle,
      `line-${lineSeqRef.current++}`,
      quantity,
      customCost,
    )
    const existed = lines.some((l) => l.editionId === edition.id)
    setLines((prev) => mergeReceiptLines(prev, [built]))
    notify.success(
      existed
        ? `Đã cộng thêm ${quantity} cuốn cho "${built.titleName}".`
        : `Đã thêm "${built.titleName}" vào phiếu nhập.`,
    )
  }

  const addEditionToLines = (editionId: string, quantity = 1, customCost?: number) => {
    const edition = editions.find((e) => e.id === editionId)
    if (!edition) return
    addEditionRecordToLines(edition, titlesById.get(edition.titleId), quantity, customCost)
  }

  const handleAddSelectedEdition = () => {
    if (!canEditDraft) return
    if (!effectiveSelectedEditionId) {
      notify.error('Vui lòng chọn một ấn bản để thêm vào phiếu.')
      return
    }
    addEditionToLines(effectiveSelectedEditionId, 1)
  }

  const handleQuickAddTitle = async (event: FormEvent) => {
    event.preventDefault()
    if (!canEditDraft) return

    const raw = quickSearch.trim()
    if (!raw) {
      handleAddSelectedEdition()
      return
    }

    if (isLikelyIsbn(raw)) {
      const normalized = normalizeIsbnInput(raw)
      const isbnPage = await listEditionsPage({ isbn: normalized, isActive: true, page: 1, pageSize: 10 }).catch(() => null)
      const isbnMatches = isbnPage?.items ?? []

      if (isbnMatches.length === 1) {
        const matched = isbnMatches[0]
        setCachedEditions((prev) => (prev.some((e) => e.id === matched.id) ? prev : [matched, ...prev]))
        addEditionRecordToLines(matched, titlesById.get(matched.titleId), 1)
        setQuickSearch('')
        return
      }

      onOpenIsbnModal(normalized)
      return
    }

    const remotePage = await listEditionsPage({ search: raw, isActive: true, page: 1, pageSize: 10 }).catch(() => null)
    const matchedEdition = remotePage?.items[0]

    if (!matchedEdition) {
      notify.error(`Không tìm thấy ấn bản nào khớp với "${quickSearch}".`)
      return
    }

    setCachedEditions((prev) => (prev.some((e) => e.id === matchedEdition.id) ? prev : [matchedEdition, ...prev]))
    addEditionRecordToLines(matchedEdition, titlesById.get(matchedEdition.titleId), 1)
    setQuickSearch('')
  }

  const handleBatchSeriesImport = async ({
    seriesId,
    fromVol,
    toVol,
    quantityEach,
    unitCost,
  }: BatchSeriesImportParams): Promise<boolean> => {
    if (!canEditDraft) return false
    if (!seriesId) {
      notify.error('Vui lòng chọn một bộ sách.')
      return false
    }

    const seriesTitlesPage = await listTitlesPage({ seriesId, isActive: true, page: 1, pageSize: 100 }).catch(() => null)
    if (!seriesTitlesPage) {
      notify.error('Không thể tải danh sách đầu sách thuộc bộ sách đã chọn. Vui lòng thử lại.')
      return false
    }
    const seriesTitles = seriesTitlesPage.items
    const numberedTitles = seriesTitles
      .map((t) => ({ title: t, vol: parseVolumeNumber(t.volumeLabel, t.name) }))
    const hasNumbered = numberedTitles.some((item) => item.vol !== null)
    const titlesToFetch = hasNumbered
      ? numberedTitles
          .filter((item) => item.vol !== null && item.vol >= fromVol && item.vol <= toVol)
          .map((item) => item.title)
      : seriesTitles

    const seriesEditionsResults = await Promise.all(
      titlesToFetch.map((t) => listEditionsPage({ titleId: t.id, isActive: true, page: 1, pageSize: 20 }).catch(() => null)),
    )
    const seriesEditions = seriesEditionsResults.flatMap((res) => res?.items ?? [])
    const targetEditions = selectSeriesEditionsForRange(seriesId, fromVol, toVol, seriesTitles, seriesEditions)
    if (targetEditions.length === 0) {
      notify.error(`Không tìm thấy ấn bản nào thuộc bộ sách đã chọn trong khoảng tập ${fromVol}–${toVol}.`)
      return false
    }

    const seriesTitleMap = new Map(seriesTitles.map((t) => [t.id, t]))
    const incoming = targetEditions.map((edition) =>
      buildLineFromEdition(
        edition,
        seriesTitleMap.get(edition.titleId) ?? titlesById.get(edition.titleId),
        `line-${lineSeqRef.current++}`,
        quantityEach,
        unitCost,
      ),
    )

    setLines((prev) => mergeReceiptLines(prev, incoming))
    notify.success(`Đã thêm ${incoming.length} ấn bản thuộc bộ sách vào phiếu nhập.`)
    return true
  }

  const handleApplyPricingSuggestion = (options: PricingSuggestionOptions) => {
    setLines((prev) => applyPricingSuggestion(prev, options))
    notify.success('Đã điền giá gợi ý cho dòng còn trống. Rà lại trước khi xác nhận.')
  }

  const validateSellingPrices = (): boolean => {
    for (const line of lines) {
      if (line.sellingPrice <= 0) {
        notify.error(`Vui lòng nhập Giá bán niêm yết (> 0đ) cho "${line.titleName}".`)
        return false
      }
      if (line.availability !== 'SALE_ONLY' && line.rentalRate <= 0) {
        notify.error(
          `Nhập giá thuê/ngày cho "${line.titleName}" hoặc chuyển sang Chỉ bán.`,
        )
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
        conditionGrade: line.conditionGrade,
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
      applyReceiptDetail(saved, true)
      notify.success(`Đã lưu bản nháp phiếu nhập kho ${saved.code}.`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể lưu bản nháp phiếu nhập.')
    }
  }

  const handleConfirmGenerateBarcodes = async () => {
    if (!canComplete) return
    if (lines.length === 0) {
      notify.error('Phiếu nhập cần có ít nhất 1 dòng sách trước khi sinh Barcode.')
      return
    }
    if (!validateSellingPrices()) return

    try {
      let targetReceiptId = activeReceiptId
      let savedLines: ReadonlyArray<{ id: string; editionId: string }> = []

      if (!targetReceiptId || canUpdateReceipt) {
        const saved = await saveDraftInternalAsync()
        if (!saved) return
        // Record saved draft ID immediately so a retry after /complete failure won't create duplicate drafts.
        setActiveReceiptId(saved.id)
        setActiveReceiptCode(saved.code)
        targetReceiptId = saved.id
        savedLines = saved.lines
      }

      const usedSavedLineIds = new Set<string>()
      const completed = await completeReceiptMutation.mutateAsync({
        receiptId: targetReceiptId,
        request: {
          // Every line already carries a confirmed selling (and rental) price, so the copies can go on sale
          // in the same step (spec A3.7); the separate activate step remains only for older receipts.
          activateImmediately: true,
          note: receiptNote.trim() || null,
          lines: lines.map((uiLine) => ({
            lineId: matchSavedLineIdForEdition(savedLines, uiLine.editionId, usedSavedLineIds) ?? uiLine.lineId,
            editionId: uiLine.editionId,
            sellingPrice: uiLine.sellingPrice,
            rentalRate: uiLine.availability === 'SALE_ONLY' ? null : uiLine.rentalRate,
            availability: uiLine.availability,
          })),
        },
      })

      applyReceiptDetail(completed)
      notify.success(`Đã hoàn tất ${completed.code}, ${completed.generatedCopyCount} bản sẵn sàng bán và thuê.`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể hoàn tất phiếu nhập kho.')
    }
  }

  const handleActivateAvailable = async () => {
    if (!canActivateCopies || !activeReceiptId || receiptStage !== 'BARCODE_READY') return
    if (!validateSellingPrices()) return

    try {
      const activated = await activateCopiesMutation.mutateAsync({
        receiptId: activeReceiptId,
        request: {
          lines: lines.map((line) => ({
            lineId: line.lineId,
            editionId: line.editionId,
            sellingPrice: line.sellingPrice,
            rentalRate: line.availability === 'SALE_ONLY' ? null : line.rentalRate,
            availability: line.availability,
          })),
        },
      })

      applyReceiptDetail(activated)
      notify.success(`Đã kích hoạt ${activated.generatedCopyCount} bản · ${activated.code}.`)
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
    activePartnerLabel,
    activeReceiptCode,
    activeReceiptId,
    activeSourceType,
    activeSupplierLabel,
    addEditionRecordToLines,
    canCancelDraft,
    canComplete,
    canEditDraft,
    canEditPricing,
    canPrintBarcodes,
    editionOptions,
    effectiveSelectedEditionId,
    effectiveSupplierId,
    handleActivateAvailable,
    handleAddSelectedEdition,
    handleApplyPricingSuggestion,
    handleBatchSeriesImport,
    handleCancelDraft,
    handleChangeRecentFilterMode,
    handleConfirmGenerateBarcodes,
    handleLoadReceipt,
    handleQuickAddTitle,
    handleRemoveLine,
    handleResetNewDraft,
    handleSaveDraft,
    handleSelectEdition,
    handleSelectSupplier,
    handleUpdateLine,
    isActivating: activateCopiesMutation.isPending,
    isBusy,
    isCancelling: cancelReceiptMutation.isPending,
    isCompleting: completeReceiptMutation.isPending,
    isFetchingReceipts: receiptsQuery.isFetching,
    isLoadingReceipts: receiptsQuery.isLoading,
    isSavingDraft,
    isSearchingEditions: editionsQuery.isFetching,
    isSearchingSeries: seriesQuery.isFetching,
    lines,
    quickSearch,
    receiptNote,
    receiptStage,
    recentFilterMode,
    recentReceipts,
    recentReceiptsPage,
    recentReceiptsSearch,
    recentReceiptsStatus,
    setRecentReceiptsSearch: (value: string) => { setRecentReceiptsSearchState(value); setRecentReceiptsPage(1) },
    setRecentReceiptsStatus: (value: StockReceiptStatus | '') => { setRecentReceiptsStatusState(value); setRecentReceiptsPage(1) },
    recentReceiptsTotal,
    recentReceiptsTotalPages: receiptsQuery.data?.totalPages ?? 1,
    hasReceiptsData: Boolean(receiptsQuery.data),
    seriesOptions,
    setEditionSearch,
    setQuickSearch,
    setReceiptNote,
    setRecentReceiptsPage,
    setSelectedEditionId,
    setSeriesSearch,
    setSupplierId,
    supplierOptions,
    titles,
    titlesById,
    totals,
  }
}
