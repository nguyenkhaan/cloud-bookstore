import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { Button, ConfirmationDialog, Pagination } from '@/components/common'
import {
  BarcodeLabelsPrintModal,
  type PrintableBarcodeLabelItem,
} from '@/components/common/BarcodeLabel/BarcodeLabelsPrintModal'
import type { SelectOption } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { usePermissions } from '@/hooks/usePermissions'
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
} from '../catalog.hook'
import { getStockReceipt, listEditionsPage, listTitlesPage } from '../catalog.service'
import type { BookEdition, BookTitle, StockReceiptDetail } from '../catalog.type'
import { isLikelyIsbn, normalizeIsbnInput } from '../isbn-lookup.utils'
import { IsbnEditionRegisterModal } from '../components/IsbnEditionRegisterModal'
import { WarehouseWorkspace } from '../components/WarehouseWorkspace'
import {
  BatchSeriesImportModal,
  type BatchSeriesImportParams,
} from '../components/stock-receipts/BatchSeriesImportModal'
import { QuickSupplierModal } from '../components/stock-receipts/QuickSupplierModal'
import {
  RecentStockReceiptsModal,
  type RecentReceiptsFilterMode,
} from '../components/stock-receipts/RecentStockReceiptsModal'
import { StockReceiptCatalogCard } from '../components/stock-receipts/StockReceiptCatalogCard'
import { StockReceiptPricingCard } from '../components/stock-receipts/StockReceiptPricingCard'
import { StockReceiptSummarySidebar } from '../components/stock-receipts/StockReceiptSummarySidebar'
import { StockReceiptSupplierCard } from '../components/stock-receipts/StockReceiptSupplierCard'
import {
  applyPricingSuggestion,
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
  type PricingSuggestionOptions,
  type ReceiptStage,
} from '../components/stock-receipts/stock-receipts.utils'

const RECENT_RECEIPTS_PAGE_SIZE = 20

export default function StockReceiptsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const supplierFilterId = searchParams.get('supplierId')?.trim() || ''
  const restockEditionId = searchParams.get('editionId')?.trim() || ''
  const restockQuantity = Math.max(1, Number.parseInt(searchParams.get('quantity') ?? '1', 10) || 1)
  const { can } = usePermissions()
  const canCreateTitle = can('BookTitles.CreateTitle')
  const canSaveDraft = can('StockReceipts.CreateStockReceipt') || can('StockReceipts.UpdateStockReceipt')
  const canCompleteReceipt = can('StockReceipts.CompleteStockReceipt')
  const canCancelReceipt = can('StockReceipts.CancelStockReceipt')
  const canActivateCopies = can('StockReceipts.ActivateReceiptCopies')
  const lineSeqRef = useRef(1)
  const prefilledRestockKeyRef = useRef('')

  const [editionSearch, setEditionSearch] = useState('')
  const [seriesSearch, setSeriesSearch] = useState('')
  const suppliersQuery = useSuppliersQuery({ isActive: true })
  const filteredSupplierQuery = useSupplierDetailQuery(supplierFilterId)
  const seriesQuery = useSeriesPageQuery({ search: seriesSearch.trim() || undefined, isActive: true, page: 1, pageSize: 25 })
  const titlesQuery = useTitlesPageQuery({ page: 1, pageSize: 100 })
  const editionsQuery = useEditionsPageQuery({ search: editionSearch.trim() || undefined, isActive: true, page: 1, pageSize: 25 })
  const restockEditionQuery = useEditionQuery(restockEditionId)

  const createReceiptMutation = useCreateStockReceiptMutation()
  const updateReceiptMutation = useUpdateStockReceiptMutation()
  const completeReceiptMutation = useCompleteStockReceiptMutation()
  const activateCopiesMutation = useActivateStockReceiptCopiesMutation()
  const cancelReceiptMutation = useCancelStockReceiptMutation()

  const [activeReceiptId, setActiveReceiptId] = useState<string | null>(null)
  const [activeReceiptCode, setActiveReceiptCode] = useState<string>('PN-NHAP-MOI')
  const [activeSourceType, setActiveSourceType] = useState<'SUPPLIER' | 'CUSTOMER_BUYBACK'>('SUPPLIER')
  const [activePartnerLabel, setActivePartnerLabel] = useState<string>('')
  const [supplierId, setSupplierId] = useState('')
  const [receiptNote, setReceiptNote] = useState('')
  const [lines, setLines] = useState<DraftReceiptLine[]>([])
  const [selectedEditionId, setSelectedEditionId] = useState('')
  const [quickSearch, setQuickSearch] = useState('')
  const [receiptStage, setReceiptStage] = useState<ReceiptStage>('DRAFT')

  const [isSeriesModalOpen, setIsSeriesModalOpen] = useState(false)
  const [isQuickSupplierOpen, setIsQuickSupplierOpen] = useState(false)
  const [isRecentReceiptsOpen, setIsRecentReceiptsOpen] = useState(
    () => Boolean(supplierFilterId && !restockEditionId),
  )
  const [recentFilterMode, setRecentFilterMode] = useState<RecentReceiptsFilterMode>('supplier')
  const [recentReceiptsPage, setRecentReceiptsPage] = useState(1)
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false)
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false)
  const [isIsbnModalOpen, setIsIsbnModalOpen] = useState(false)
  const [isbnModalInitialQuery, setIsbnModalInitialQuery] = useState('')

  const suppliers = useMemo(() => suppliersQuery.data ?? [], [suppliersQuery.data])
  const titles = useMemo(() => titlesQuery.data?.items ?? [], [titlesQuery.data?.items])
  const [cachedEditions, setCachedEditions] = useState<BookEdition[]>([])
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
    supplierId ||
    (supplierFilterId && suppliers.some((s) => s.id === supplierFilterId) ? supplierFilterId : '') ||
    (suppliers[0]?.id ?? '')

  const selectedModalSupplierId = supplierId || supplierFilterId || effectiveSupplierId
  const activeReceiptsSupplierId =
    recentFilterMode === 'supplier' ? (selectedModalSupplierId || undefined) : undefined

  const receiptsQuery = useStockReceiptsQuery({
    supplierId: activeReceiptsSupplierId,
    sourceType: recentFilterMode === 'buyback' ? 'CUSTOMER_BUYBACK' : 'SUPPLIER',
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

  const canEditDraft = canEditReceiptDraft(receiptStage, canSaveDraft)
  const canEditPricing = canEditReceiptPricing(receiptStage, canCompleteReceipt)
  const canPrintBarcodes = canPrintReceiptBarcodes(receiptStage, lines)
  const canCancelDraft = canCancelReceipt && Boolean(activeReceiptId) && receiptStage === 'DRAFT'

  const isBusy =
    createReceiptMutation.isPending ||
    updateReceiptMutation.isPending ||
    completeReceiptMutation.isPending ||
    activateCopiesMutation.isPending ||
    cancelReceiptMutation.isPending

  const handleClearSupplierFilter = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('supplierId')
    setSearchParams(next, { replace: true })
  }

  const handleChangeRecentFilterMode = (mode: RecentReceiptsFilterMode) => {
    setRecentFilterMode(mode)
    setRecentReceiptsPage(1)
    if (mode !== 'supplier' && supplierFilterId) handleClearSupplierFilter()
  }

  const applyReceiptDetailToState = (detail: StockReceiptDetail) => {
    setActiveReceiptId(detail.id)
    setActiveReceiptCode(detail.code)
    setActiveSourceType(detail.sourceType)
    setActivePartnerLabel(detail.supplierName ?? '')
    setSupplierId(detail.supplierId ?? '')
    setReceiptNote(detail.note ?? '')
    setReceiptStage(resolveReceiptStage(detail))
    setLines(mapReceiptDetailToDraftLines(detail))
  }

  const handleLoadReceipt = async (receiptId: string) => {
    try {
      const detail = await getStockReceipt(receiptId)
      applyReceiptDetailToState(detail)
      setIsRecentReceiptsOpen(false)
      notify.success(`Đã nạp phiếu nhập ${detail.code}.`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể tải chi tiết phiếu nhập.')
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

      setIsbnModalInitialQuery(normalized)
      setIsIsbnModalOpen(true)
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
    const seriesTitles = seriesTitlesPage?.items ?? titles
    const seriesEditionsResults = await Promise.all(
      seriesTitles.map((t) => listEditionsPage({ titleId: t.id, isActive: true, page: 1, pageSize: 20 }).catch(() => null)),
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
    notify.success('Đã điền giá gợi ý cho các dòng chưa nhập giá. Vui lòng rà soát trước khi xác nhận.')
  }

  const validateSellingPrices = (): boolean => {
    for (const line of lines) {
      if (line.sellingPrice <= 0) {
        notify.error(`Vui lòng nhập Giá bán niêm yết (> 0đ) cho "${line.titleName}".`)
        return false
      }
      if (line.availability !== 'SALE_ONLY' && line.rentalRate <= 0) {
        notify.error(
          `Vui lòng nhập Đơn giá thuê/ngày (> 0đ) cho "${line.titleName}" hoặc chuyển kênh sang Chỉ bán (PDR-010).`,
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
      applyReceiptDetailToState(saved)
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
            rentalRate: uiLine.availability === 'SALE_ONLY' ? null : uiLine.rentalRate,
            availability: uiLine.availability,
          })),
        },
      })

      applyReceiptDetailToState(completed)
      notify.success(
        `Đã xác nhận phiếu ${completed.code} và sinh ${completed.generatedCopyCount} mã CopyBarcode độc bản!`,
      )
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

      applyReceiptDetailToState(activated)
      notify.success(
        `Đã chuyển toàn bộ ${activated.generatedCopyCount} bản sách của phiếu ${activated.code} sang trạng thái Khả dụng (AVAILABLE)!`,
      )
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể kích hoạt trạng thái Khả dụng.')
    }
  }

  const handleCancelDraft = async () => {
    if (!activeReceiptId || !canCancelDraft) return
    try {
      const cancelled = await cancelReceiptMutation.mutateAsync(activeReceiptId)
      applyReceiptDetailToState(cancelled)
      setIsCancelConfirmOpen(false)
      notify.success(`Đã hủy phiếu nhập nháp ${cancelled.code}.`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể hủy phiếu nhập nháp.')
    }
  }

  return (
    <WarehouseWorkspace
      action={
        <div className="flex flex-wrap items-center gap-2">
          {activeReceiptId && (
            <Button
              icon={<Plus className="h-4 w-4" />}
              onClick={handleResetNewDraft}
              type="button"
              variant="ghost"
            >
              Tạo phiếu mới
            </Button>
          )}
          {canCancelDraft && (
            <Button
              disabled={isBusy}
              onClick={() => setIsCancelConfirmOpen(true)}
              type="button"
              variant="ghost"
            >
              Hủy phiếu nháp
            </Button>
          )}
          <Button
            disabled={!canEditDraft || isBusy || lines.length === 0}
            onClick={() => void handleSaveDraft()}
            variant="outline"
          >
            {createReceiptMutation.isPending || updateReceiptMutation.isPending ? 'Đang lưu...' : 'Lưu bản nháp'}
          </Button>
        </div>
      }
      title="Lập & Quản lý Phiếu nhập kho từ NCC"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_310px] items-start">
        <div className="min-w-0 space-y-6">
          {activeSourceType === 'CUSTOMER_BUYBACK' && (
            <div
              className="rounded-xl border border-indigo-200 bg-indigo-50/80 px-4 py-3 text-xs text-indigo-950"
              role="status"
            >
              Đang định giá phiếu thu mua từ khách ({activeReceiptCode}
              {activePartnerLabel ? ` — ${activePartnerLabel}` : ''}).
            </div>
          )}

          <StockReceiptSupplierCard
            activeSupplierLabel={activeSupplierLabel}
            canEditDraft={canEditDraft}
            effectiveSupplierId={effectiveSupplierId}
            onChangeNote={setReceiptNote}
            onChangeSupplier={(val) => {
              setSupplierId(val)
              setRecentFilterMode('supplier')
              if (supplierFilterId) handleClearSupplierFilter()
            }}
            onClearSupplierFilter={() => handleChangeRecentFilterMode('all_suppliers')}
            onOpenQuickSupplier={() => setIsQuickSupplierOpen(true)}
            onOpenRecentReceipts={() => setIsRecentReceiptsOpen(true)}
            receiptNote={receiptNote}
            recentReceiptCount={recentReceiptsTotal}
            supplierFilterId={supplierFilterId}
            supplierOptions={supplierOptions}
          />

          <StockReceiptCatalogCard
            canEditDraft={canEditDraft}
            editionOptions={editionOptions}
            effectiveSelectedEditionId={effectiveSelectedEditionId}
            isSearchingEditions={editionsQuery.isFetching}
            lines={lines}
            onAddSelectedEdition={handleAddSelectedEdition}
            onChangeEditionSearch={setEditionSearch}
            onChangeQuickSearch={setQuickSearch}
            onChangeSelectedEdition={setSelectedEditionId}
            onOpenIsbnModal={() => {
              setIsbnModalInitialQuery(quickSearch.trim())
              setIsIsbnModalOpen(true)
            }}
            onOpenSeriesModal={() => setIsSeriesModalOpen(true)}
            onQuickAddSubmit={(e) => void handleQuickAddTitle(e)}
            onRemoveLine={(id) => setLines((prev) => prev.filter((line) => line.id !== id))}
            onUpdateLine={handleUpdateLine}
            quickSearch={quickSearch}
            totalCopies={totals.totalCopies}
            totalTitles={totals.totalTitles}
          />

          <StockReceiptPricingCard
            activeReceiptCode={activeReceiptCode}
            canEditDraft={canEditDraft}
            canEditPricing={canEditPricing}
            canPrintBarcodes={canPrintBarcodes}
            canActivate={canActivateCopies}
            isActivating={activateCopiesMutation.isPending}
            isBusy={isBusy}
            isCompleting={completeReceiptMutation.isPending}
            lines={lines}
            onActivateAvailable={() => void handleActivateAvailable()}
            onApplyPricingSuggestion={handleApplyPricingSuggestion}
            onConfirmGenerateBarcodes={() => void handleConfirmGenerateBarcodes()}
            onOpenPrintModal={() => setIsPrintModalOpen(true)}
            onUpdateLine={handleUpdateLine}
            receiptStage={receiptStage}
            totalCopies={totals.totalCopies}
          />
        </div>

        <StockReceiptSummarySidebar
          activeReceiptCode={activeReceiptCode}
          receiptStage={receiptStage}
          totalAmount={totals.totalAmount}
          totalCopies={totals.totalCopies}
          totalTitles={totals.totalTitles}
        />
      </div>

      {isQuickSupplierOpen && (
        <QuickSupplierModal
          onClose={() => setIsQuickSupplierOpen(false)}
          onCreated={(created) => setSupplierId(created.id)}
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
            addEditionRecordToLines(createdEdition, resolvedTitle, 1)
            setQuickSearch('')
          }}
          onSelectLocalEdition={(selectedEdition) => {
            addEditionRecordToLines(selectedEdition, titlesById.get(selectedEdition.titleId), 1)
            setQuickSearch('')
          }}
          titles={titles}
        />
      )}

      {isRecentReceiptsOpen && (
        <RecentStockReceiptsModal
          activeReceiptId={activeReceiptId}
          activeSupplierLabel={activeSupplierLabel}
          filterMode={recentFilterMode}
          isLoading={receiptsQuery.isLoading}
          onChangeFilterMode={handleChangeRecentFilterMode}
          onClose={() => setIsRecentReceiptsOpen(false)}
          onSelectReceipt={(receiptId) => void handleLoadReceipt(receiptId)}
          pagination={receiptsQuery.data && (
            <Pagination
              entityLabel="phiếu nhập"
              isFetching={receiptsQuery.isFetching}
              onPageChange={setRecentReceiptsPage}
              page={recentReceiptsPage}
              pageSize={RECENT_RECEIPTS_PAGE_SIZE}
              totalCount={recentReceiptsTotal}
              totalPages={receiptsQuery.data.totalPages}
            />
          )}
          receipts={recentReceipts}
          totalCount={recentReceiptsTotal}
        />
      )}

      {isSeriesModalOpen && (
        <BatchSeriesImportModal
          isSearchingSeries={seriesQuery.isFetching}
          onChangeSeriesSearch={setSeriesSearch}
          onClose={() => setIsSeriesModalOpen(false)}
          onSubmit={(params) => {
            void handleBatchSeriesImport(params).then((added) => {
              if (added) setIsSeriesModalOpen(false)
            })
            return false
          }}
          seriesOptions={seriesOptions}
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
                loading={cancelReceiptMutation.isPending}
                onClick={() => void handleCancelDraft()}
                type="button"
                variant="danger"
              >
                {cancelReceiptMutation.isPending ? 'Đang hủy...' : 'Hủy phiếu nháp'}
              </Button>
            </>
          }
          message={`Bạn có chắc muốn hủy phiếu nhập nháp ${activeReceiptCode}? Phiếu đã hủy sẽ không thể chỉnh sửa hoặc sinh mã vạch.`}
          onClose={() => setIsCancelConfirmOpen(false)}
          title="Xác nhận hủy phiếu nhập nháp"
        />
      )}

      {isPrintModalOpen && canPrintBarcodes && (
        <BarcodeLabelsPrintModal
          batchCode={activeReceiptCode}
          items={lines.flatMap((line): PrintableBarcodeLabelItem[] =>
            line.barcodes.map((bc) => ({
              barcode: bc,
              titleName: line.titleName,
              sellingPrice: line.sellingPrice,
              grade: line.conditionGrade,
              subtitle: 'Đã sinh mã trong DB',
            })),
          )}
          onClose={() => setIsPrintModalOpen(false)}
          title={`In nhãn CopyBarcode đợt nhập kho (${totals.totalCopies} tem nhiệt)`}
        />
      )}
    </WarehouseWorkspace>
  )
}
