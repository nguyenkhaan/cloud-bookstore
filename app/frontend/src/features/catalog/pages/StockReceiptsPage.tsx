import { useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Printer, Search, Trash2 } from 'lucide-react'
import { Button, Card, ConfirmationDialog, SelectBox, TextField } from '@/components/common'
import {
  BarcodeLabelsPrintModal,
  type PrintableBarcodeLabelItem,
} from '@/components/common/BarcodeLabel/BarcodeLabelsPrintModal'
import type { SelectOption } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { useScreenAccess } from '@/hooks/useScreenAccess'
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
} from '../catalog.hook'
import { getStockReceipt } from '../catalog.service'
import type { CopyAvailability, StockReceiptDetail } from '../catalog.type'
import { CatalogDialog } from '../components/CatalogDialog'
import { WarehouseWorkspace } from '../components/WarehouseWorkspace'
import { QuickSupplierModal } from '../components/stock-receipts/QuickSupplierModal'
import {
  buildLineFromEdition,
  canEditReceiptDraft,
  canEditReceiptPricing,
  canPrintReceiptBarcodes,
  computeDiscountPct,
  formatDateVi,
  formatVnd,
  mergeReceiptLines,
  receiptStatusBadgeMeta,
  resolveReceiptStage,
  selectSeriesEditionsForRange,
  suggestRentalRate,
  type DraftReceiptLine,
  type ReceiptStage,
} from '../components/stock-receipts/stock-receipts.utils'

const AVAILABILITY_OPTIONS: SelectOption<CopyAvailability>[] = [
  { value: 'BOTH', label: 'Bán & Cho thuê' },
  { value: 'SALE_ONLY', label: 'Chỉ bán' },
  { value: 'RENTAL_ONLY', label: 'Chỉ cho thuê' },
]

const STAGE_BADGE_MAP: Record<ReceiptStage, { label: string; className: string }> = {
  DRAFT: {
    label: 'Bản nháp - Chờ xác nhận nhập kho',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  BARCODE_READY: {
    label: 'Đã sinh Barcode - Chờ mở bán',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  AVAILABLE: {
    label: 'Đã hoàn tất & mở bán (AVAILABLE)',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  CANCELLED: {
    label: 'Phiếu đã hủy',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
}

export default function StockReceiptsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const supplierFilterId = searchParams.get('supplierId')?.trim() || ''
  const { canUpdate } = useScreenAccess('stockReceipts')
  const lineSeqRef = useRef(1)

  const suppliersQuery = useSuppliersQuery({ isActive: true })
  const filteredSupplierQuery = useSupplierDetailQuery(supplierFilterId)
  const seriesQuery = useSeriesQuery()
  const titlesQuery = useTitlesQuery()
  const editionsQuery = useAllEditionsQuery()
  const receiptsQuery = useStockReceiptsQuery({
    supplierId: supplierFilterId || undefined,
    pageSize: 20,
  })

  const createReceiptMutation = useCreateStockReceiptMutation()
  const updateReceiptMutation = useUpdateStockReceiptMutation()
  const completeReceiptMutation = useCompleteStockReceiptMutation()
  const activateCopiesMutation = useActivateStockReceiptCopiesMutation()
  const cancelReceiptMutation = useCancelStockReceiptMutation()

  const [activeReceiptId, setActiveReceiptId] = useState<string | null>(null)
  const [activeReceiptCode, setActiveReceiptCode] = useState<string>('PN-NHAP-MOI')
  const [supplierId, setSupplierId] = useState('')
  const [receiptNote, setReceiptNote] = useState('')
  const [lines, setLines] = useState<DraftReceiptLine[]>([])
  const [selectedEditionId, setSelectedEditionId] = useState('')
  const [quickSearch, setQuickSearch] = useState('')
  const [receiptStage, setReceiptStage] = useState<ReceiptStage>('DRAFT')

  const [isSeriesModalOpen, setIsSeriesModalOpen] = useState(false)
  const [batchSeriesId, setBatchSeriesId] = useState('')
  const [batchFromVol, setBatchFromVol] = useState('1')
  const [batchToVol, setBatchToVol] = useState('5')
  const [batchQuantityEach, setBatchQuantityEach] = useState('5')
  const [batchUnitCost, setBatchUnitCost] = useState('25000')

  const [isQuickSupplierOpen, setIsQuickSupplierOpen] = useState(false)
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false)
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false)

  const suppliers = useMemo(() => suppliersQuery.data ?? [], [suppliersQuery.data])
  const titles = useMemo(() => titlesQuery.data ?? [], [titlesQuery.data])
  const editions = useMemo(() => editionsQuery.data ?? [], [editionsQuery.data])
  const recentReceipts = useMemo(() => receiptsQuery.data ?? [], [receiptsQuery.data])

  const filteredSupplierLabel = useMemo(() => {
    if (!supplierFilterId) return ''
    const matched =
      suppliers.find((s) => s.id === supplierFilterId) ?? filteredSupplierQuery.data
    return matched ? `${matched.code} - ${matched.name}` : 'Nhà cung cấp đã chọn'
  }, [filteredSupplierQuery.data, supplierFilterId, suppliers])

  const effectiveSupplierId =
    supplierId ||
    (supplierFilterId && suppliers.some((s) => s.id === supplierFilterId) ? supplierFilterId : '') ||
    (suppliers[0]?.id ?? '')

  const effectiveSelectedEditionId = selectedEditionId || (editions[0]?.id ?? '')

  const titlesById = useMemo(() => {
    const map = new Map<string, (typeof titles)[number]>()
    for (const title of titles) {
      map.set(title.id, title)
    }
    return map
  }, [titles])

  const supplierOptions = useMemo<SelectOption<string>[]>(() => {
    return suppliers.map((s) => ({
      value: s.id,
      label: `${s.code} - ${s.name}`,
    }))
  }, [suppliers])

  const editionOptions = useMemo<SelectOption<string>[]>(() => {
    return editions.map((ed) => {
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
    })
  }, [editions, titlesById])

  const seriesOptions = useMemo<SelectOption<string>[]>(() => {
    return (seriesQuery.data ?? []).map((s) => ({ value: s.id, label: s.name }))
  }, [seriesQuery.data])

  const totals = useMemo(() => {
    const totalCopies = lines.reduce((sum, line) => sum + line.quantity, 0)
    const totalAmount = lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0)
    return {
      totalCopies,
      totalTitles: lines.length,
      totalAmount,
    }
  }, [lines])

  const canEditDraft = canEditReceiptDraft(receiptStage, canUpdate)
  const canEditPricing = canEditReceiptPricing(receiptStage, canUpdate)
  const canPrintBarcodes = canPrintReceiptBarcodes(receiptStage, lines)
  const canCancelDraft = canUpdate && Boolean(activeReceiptId) && receiptStage === 'DRAFT'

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

  const applyReceiptDetailToState = (detail: StockReceiptDetail) => {
    setActiveReceiptId(detail.id)
    setActiveReceiptCode(detail.code)
    setSupplierId(detail.supplierId ?? '')
    setReceiptNote(detail.note ?? '')
    setReceiptStage(resolveReceiptStage(detail))

    const mappedLines: DraftReceiptLine[] = detail.lines.map((line) => {
      const coverPrice = line.coverPrice > 0 ? line.coverPrice : Math.max(line.unitCost, 50000)
      const sellingPrice =
        line.sellingPrice && line.sellingPrice > 0 ? line.sellingPrice : coverPrice
      const rentalRate =
        line.rentalRate && line.rentalRate > 0
          ? line.rentalRate
          : suggestRentalRate(sellingPrice)
      const lineStatus: DraftReceiptLine['status'] =
        line.copyStatus === 'AVAILABLE'
          ? 'AVAILABLE'
          : line.generatedCopyCount > 0
            ? 'BARCODE_GENERATED'
            : 'PENDING_BARCODE'

      return {
        id: line.id,
        lineId: line.id,
        editionId: line.editionId,
        titleName: `${line.titleName}${line.volumeLabel ? ` - ${line.volumeLabel}` : ''}`,
        isbn: line.isbn ?? 'Chưa có ISBN',
        editionInfo: [line.publisher ?? 'NXB', line.publishYear ?? ''].filter(Boolean).join(' - ') || '—',
        formatInfo: line.format ?? line.editionStatement ?? 'Bìa mềm',
        discountPct: computeDiscountPct(coverPrice, line.unitCost),
        quantity: line.quantity,
        unitCost: line.unitCost,
        coverPrice,
        sellingPrice,
        rentalRate,
        availability: line.availability,
        firstBarcode: line.firstBarcode,
        lastBarcode: line.lastBarcode,
        barcodes: line.barcodes,
        status: lineStatus,
      }
    })

    setLines(mappedLines)
  }

  const handleLoadReceipt = async (receiptId: string) => {
    try {
      const detail = await getStockReceipt(receiptId)
      applyReceiptDetailToState(detail)
      notify.success(`Đã nạp phiếu nhập ${detail.code}.`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể tải chi tiết phiếu nhập.')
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

  const addEditionToLines = (editionId: string, quantity = 1, customCost?: number): boolean => {
    const edition = editions.find((e) => e.id === editionId)
    if (!edition) return false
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
    return true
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

  const handleBatchSeriesImport = (event: FormEvent) => {
    event.preventDefault()
    if (!canEditDraft) return

    if (!batchSeriesId) {
      notify.error('Vui lòng chọn một bộ sách.')
      return
    }

    const fromVol = Math.max(1, Number(batchFromVol) || 1)
    const toVol = Math.max(fromVol, Number(batchToVol) || fromVol)
    const qty = Math.max(1, Number(batchQuantityEach) || 1)
    const cost = Math.max(0, Number(batchUnitCost) || 0)

    const targetEditions = selectSeriesEditionsForRange(
      batchSeriesId,
      fromVol,
      toVol,
      titles,
      editions,
    )

    if (targetEditions.length === 0) {
      notify.error(
        `Không tìm thấy ấn bản nào thuộc bộ sách đã chọn trong khoảng tập ${fromVol}–${toVol}.`,
      )
      return
    }

    const incoming = targetEditions.map((edition) =>
      buildLineFromEdition(
        edition,
        titlesById.get(edition.titleId),
        `line-${lineSeqRef.current++}`,
        qty,
        cost,
      ),
    )

    setLines((prev) => mergeReceiptLines(prev, incoming))
    setIsSeriesModalOpen(false)
    notify.success(`Đã thêm ${incoming.length} ấn bản thuộc bộ sách vào phiếu nhập.`)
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
      return await updateReceiptMutation.mutateAsync({
        receiptId: activeReceiptId,
        request: payload,
      })
    }

    return await createReceiptMutation.mutateAsync(payload)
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
    for (const line of lines) {
      if (line.sellingPrice <= 0) {
        notify.error(`Vui lòng nhập Giá bán niêm yết hợp lệ cho "${line.titleName}".`)
        return
      }
    }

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

      applyReceiptDetailToState(completed)
      notify.success(
        `Đã xác nhận phiếu ${completed.code} và sinh ${completed.generatedCopyCount} mã CopyBarcode độc bản!`,
      )
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể hoàn tất phiếu nhập kho.')
    }
  }

  const handleActivateAvailable = async () => {
    if (!canUpdate || !activeReceiptId || receiptStage !== 'BARCODE_READY') {
      return
    }

    for (const line of lines) {
      if (line.sellingPrice <= 0) {
        notify.error(`Vui lòng nhập Giá bán niêm yết hợp lệ cho "${line.titleName}".`)
        return
      }
    }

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

  const stageBadge = STAGE_BADGE_MAP[receiptStage]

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
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_310px] items-start">
        <div className="space-y-6">
          <Card bodyClassName="space-y-5" padding="lg">
            <h2 className="text-sm font-bold text-slate-900">Thông tin nhà cung cấp</h2>

            <div className="grid gap-4 sm:grid-cols-2">
              <SelectBox
                disabled={!canEditDraft}
                label="Nhà cung cấp *"
                onChange={(val) => setSupplierId(val)}
                options={supplierOptions}
                placeholder="Chọn nhà cung cấp..."
                searchPlaceholder="Tìm mã hoặc tên NCC..."
                value={effectiveSupplierId}
              />
              <TextField
                disabled={!canEditDraft}
                label="Ghi chú / Số hóa đơn NCC"
                onChange={(e) => setReceiptNote(e.target.value)}
                placeholder="VD: Hóa đơn #HD-2026-01, giao tại kho chính..."
                value={receiptNote}
              />
            </div>

            {canEditDraft && (
              <div>
                <Button
                  onClick={() => setIsQuickSupplierOpen(true)}
                  type="button"
                  variant="outline"
                >
                  + Tạo nhanh nhà cung cấp
                </Button>
              </div>
            )}
          </Card>

          <Card bodyClassName="space-y-5" padding="lg">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Bước 1 - Danh mục nhập từ nhà cung cấp</h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] items-end">
              <SelectBox
                disabled={!canEditDraft}
                label="Chọn nhanh Ấn bản từ danh mục"
                onChange={(val) => setSelectedEditionId(val)}
                options={editionOptions}
                placeholder="Chọn ấn bản sách..."
                searchPlaceholder="Tìm theo tên đầu sách hoặc ISBN..."
                value={effectiveSelectedEditionId}
              />
              <Button
                disabled={!canEditDraft}
                onClick={handleAddSelectedEdition}
                type="button"
                variant="secondary"
              >
                + Thêm ấn bản đã chọn
              </Button>
            </div>

            <form className="flex flex-wrap gap-2" onSubmit={handleQuickAddTitle}>
              <div className="relative flex-1 min-w-60">
                <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  aria-label="Tìm đầu sách hoặc ISBN để thêm vào phiếu"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-4 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-hidden disabled:opacity-60"
                  disabled={!canEditDraft}
                  onChange={(e) => setQuickSearch(e.target.value)}
                  placeholder="Hoặc quét/nhập tên đầu sách, ISBN để thêm nhanh..."
                  type="text"
                  value={quickSearch}
                />
              </div>
              <Button disabled={!canEditDraft} type="submit" variant="outline">
                Tìm & Thêm
              </Button>
            </form>

            <div className="space-y-1.5">
              <Button
                disabled={!canEditDraft}
                onClick={() => {
                  if (!batchSeriesId && seriesOptions[0]) setBatchSeriesId(seriesOptions[0].value)
                  setIsSeriesModalOpen(true)
                }}
                type="button"
                variant="outline"
              >
                + Nhập theo Trọn bộ (Boxset / Series)
              </Button>
              <p className="text-[11px] font-semibold text-indigo-700">
                Chọn bộ sách và khoảng tập muốn nhập để thêm nhanh các ấn bản thuộc bộ đó
              </p>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-slate-600 font-semibold">
                  <tr>
                    <th className="px-4 py-3 text-left" scope="col">Đầu sách - Tập</th>
                    <th className="px-3 py-3 text-left" scope="col">ISBN-13 / Năm tái bản / Khổ sách</th>
                    <th className="px-3 py-3 text-left" scope="col">% Chiết khấu NCC</th>
                    <th className="px-3 py-3 text-left" scope="col">Số lượng nhập</th>
                    <th className="px-3 py-3 text-left" scope="col">Giá vốn</th>
                    <th className="px-3 py-3 text-left" scope="col">Giá bìa niêm yết</th>
                    <th className="px-2 py-3 text-center" scope="col">
                      <span className="sr-only">Xóa</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.length === 0 ? (
                    <tr>
                      <td className="px-4 py-8 text-center text-slate-400" colSpan={7}>
                        Chưa có dòng sách nào trong phiếu. Hãy chọn ấn bản, tìm theo ISBN hoặc dùng &ldquo;Nhập theo Trọn bộ&rdquo; ở trên.
                      </td>
                    </tr>
                  ) : (
                    lines.map((line) => (
                      <tr className="hover:bg-slate-50/60" key={line.id}>
                        <td className="px-4 py-3.5 font-bold text-slate-900 align-top">
                          {line.titleName}
                        </td>
                        <td className="px-3 py-3.5 text-slate-500 align-top space-y-0.5">
                          <span className="block font-mono text-[11px] text-slate-700">ISBN {line.isbn}</span>
                          <span className="block text-[11px]">{line.editionInfo}</span>
                          <span className="block text-[11px]">{line.formatInfo}</span>
                        </td>
                        <td className="px-3 py-3.5 text-slate-700 font-medium align-top">
                          {line.discountPct.toFixed(2)}%
                        </td>
                        <td className="px-3 py-3.5 align-top">
                          <input
                            aria-label={`Số lượng nhập ${line.titleName}`}
                            className="w-18 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-hidden disabled:bg-slate-100 disabled:text-slate-500"
                            disabled={!canEditDraft}
                            min={1}
                            onChange={(e) =>
                              handleUpdateLine(line.id, { quantity: Math.max(1, Number(e.target.value) || 1) })
                            }
                            type="number"
                            value={line.quantity}
                          />
                        </td>
                        <td className="px-3 py-3.5 align-top">
                          <input
                            aria-label={`Giá vốn ${line.titleName}`}
                            className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-hidden disabled:bg-slate-100 disabled:text-slate-500"
                            disabled={!canEditDraft}
                            min={0}
                            onChange={(e) =>
                              handleUpdateLine(line.id, { unitCost: Math.max(0, Number(e.target.value) || 0) })
                            }
                            step={1000}
                            type="number"
                            value={line.unitCost}
                          />
                        </td>
                        <td className="px-3 py-3.5 text-slate-700 font-medium align-top">
                          {formatVnd(line.coverPrice)}
                        </td>
                        <td className="px-2 py-3.5 text-center align-top">
                          <button
                            aria-label={`Xóa dòng ${line.titleName}`}
                            className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                            disabled={!canEditDraft}
                            onClick={() => handleRemoveLine(line.id)}
                            type="button"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900">
              Tổng cộng <strong>{totals.totalCopies} bản sách</strong> trên{' '}
              <strong>{totals.totalTitles} đầu sách</strong> — mỗi bản vật lý sẽ được cấp một mã CopyBarcode duy nhất khi xác nhận nhập kho.
            </div>
          </Card>

          <Card bodyClassName="space-y-5" padding="lg">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Bước 2 - Thiết lập giá bán & Sinh Barcode</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Giá bán thực tế là căn cứ thu cọc 100% trong giao dịch thuê sau này.
              </p>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-slate-600 font-semibold">
                  <tr>
                    <th className="px-4 py-3 text-left" scope="col">Đầu sách</th>
                    <th className="px-3 py-3 text-left" scope="col">Giá bán niêm yết *</th>
                    <th className="px-3 py-3 text-left" scope="col">Thuê/ngày</th>
                    <th className="px-3 py-3 text-left" scope="col">Kênh sử dụng</th>
                    <th className="px-3 py-3 text-left" scope="col">Dải Barcode</th>
                    <th className="px-4 py-3 text-left" scope="col">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.length === 0 ? (
                    <tr>
                      <td className="px-4 py-8 text-center text-slate-400" colSpan={6}>
                        Thêm sách ở Bước 1 để thiết lập giá bán, đơn giá thuê và sinh CopyBarcode.
                      </td>
                    </tr>
                  ) : (
                    lines.map((line) => {
                      const barcodeRangeText =
                        line.firstBarcode && line.lastBarcode
                          ? `${line.firstBarcode} → ${line.lastBarcode}`
                          : `Chưa sinh (${line.quantity} mã)`
                      return (
                        <tr className="hover:bg-slate-50/60" key={line.id}>
                          <td className="px-4 py-3.5 font-bold text-slate-900">{line.titleName}</td>
                          <td className="px-3 py-3.5">
                            <input
                              aria-label={`Giá bán niêm yết ${line.titleName}`}
                              className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-indigo-700 focus:border-indigo-500 focus:outline-hidden disabled:bg-slate-100 disabled:text-slate-500"
                              disabled={!canEditPricing}
                              min={1000}
                              onChange={(e) =>
                                handleUpdateLine(line.id, { sellingPrice: Math.max(0, Number(e.target.value) || 0) })
                              }
                              step={1000}
                              type="number"
                              value={line.sellingPrice}
                            />
                          </td>
                          <td className="px-3 py-3.5">
                            <input
                              aria-label={`Đơn giá thuê mỗi ngày ${line.titleName}`}
                              className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-indigo-500 focus:outline-hidden disabled:bg-slate-100 disabled:text-slate-500"
                              disabled={!canEditPricing}
                              min={0}
                              onChange={(e) =>
                                handleUpdateLine(line.id, { rentalRate: Math.max(0, Number(e.target.value) || 0) })
                              }
                              step={500}
                              type="number"
                              value={line.rentalRate}
                            />
                          </td>
                          <td className="px-3 py-3.5 min-w-38">
                            <SelectBox
                              disabled={!canEditPricing}
                              hideLabel
                              label={`Kênh sử dụng ${line.titleName}`}
                              onChange={(val) => handleUpdateLine(line.id, { availability: val })}
                              options={AVAILABILITY_OPTIONS}
                              searchable={false}
                              value={line.availability}
                            />
                          </td>
                          <td className="px-3 py-3.5 font-mono text-slate-600">{barcodeRangeText}</td>
                          <td className="px-4 py-3.5">
                            {line.status === 'AVAILABLE' ? (
                              <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                                Khả dụng (AVAILABLE)
                              </span>
                            ) : line.status === 'BARCODE_GENERATED' ? (
                              <span className="inline-flex rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 border border-indigo-200">
                                Đã sinh Barcode
                              </span>
                            ) : receiptStage === 'CANCELLED' ? (
                              <span className="text-slate-500">Đã hủy</span>
                            ) : (
                              <span className="text-slate-500">Chờ hoàn tất nhập</span>
                            )}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-xs text-indigo-950">
              Bản sách tiếp tục ở trạng thái Chờ hoàn tất nhập cho đến khi xác nhận đầy đủ Giá bán niêm yết. Chưa được bán hoặc cho thuê tại POS.
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                disabled={!canEditDraft || isBusy || lines.length === 0}
                onClick={() => void handleConfirmGenerateBarcodes()}
                type="button"
                variant="primary"
              >
                {completeReceiptMutation.isPending ? 'Đang sinh Barcode...' : 'Xác nhận nhập kho & Sinh Barcode'}
              </Button>
              <Button
                disabled={!canPrintBarcodes}
                onClick={() => setIsPrintModalOpen(true)}
                type="button"
                variant="outline"
              >
                In toàn bộ mã vạch của đợt nhập
              </Button>
            </div>
          </Card>

          <Card bodyClassName="space-y-3.5" padding="lg">
            <h2 className="text-sm font-bold text-slate-900">Hoàn tất giá bán niêm yết</h2>
            <div className="flex flex-wrap items-center gap-4">
              <Button
                disabled={!canUpdate || isBusy || receiptStage !== 'BARCODE_READY'}
                onClick={() => void handleActivateAvailable()}
                type="button"
                variant="secondary"
              >
                {activateCopiesMutation.isPending ? 'Đang kích hoạt...' : 'Xác nhận giá bán → Chuyển Khả dụng'}
              </Button>
              <p className="text-xs text-slate-500 flex-1">
                Chỉ bật sau khi phiếu đã sinh Barcode. Xác nhận giá bán cho đủ {totals.totalCopies} bản để mở bán / cho thuê.
              </p>
            </div>
          </Card>

          {canPrintBarcodes && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 p-4 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-emerald-800">Trạng thái phiếu nhập ({activeReceiptCode})</p>
                <p className="mt-1">
                  Phiếu nhập đã xác nhận thành công. Đã sinh <strong>{totals.totalCopies} mã CopyBarcode</strong> trong cơ sở dữ liệu.
                </p>
              </div>
              <button
                className="font-bold text-emerald-700 hover:underline inline-flex items-center gap-1"
                onClick={() => setIsPrintModalOpen(true)}
                type="button"
              >
                <Printer className="h-4 w-4" />
                Chuyển sang In nhãn Barcode ngay →
              </button>
            </div>
          )}

          <Card className="overflow-hidden" padding="none">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">Phiếu nhập gần đây ({recentReceipts.length})</h2>
                {supplierFilterId && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                    Đang lọc: {filteredSupplierLabel}
                    <button
                      className="font-bold text-indigo-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                      onClick={handleClearSupplierFilter}
                      type="button"
                    >
                      Bỏ lọc
                    </button>
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-500">Nhấn vào dòng bất kỳ để xem chi tiết & mã vạch đã sinh</span>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-xs">
                <thead className="bg-slate-50 text-slate-600 font-semibold">
                  <tr>
                    <th className="px-5 py-3 text-left" scope="col">Mã phiếu / NCC</th>
                    <th className="px-4 py-3 text-left" scope="col">Ngày nhập</th>
                    <th className="px-4 py-3 text-left" scope="col">Số lượng</th>
                    <th className="px-4 py-3 text-left" scope="col">Giá trị</th>
                    <th className="px-5 py-3 text-left" scope="col">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentReceipts.length === 0 ? (
                    <tr>
                      <td className="px-5 py-6 text-center text-slate-400" colSpan={5}>
                        {supplierFilterId
                          ? 'Nhà cung cấp này chưa có phiếu nhập kho nào.'
                          : 'Chưa có phiếu nhập kho nào.'}
                      </td>
                    </tr>
                  ) : (
                    recentReceipts.map((rec) => {
                      const badge = receiptStatusBadgeMeta(rec.status)
                      return (
                        <tr
                          className={`cursor-pointer transition hover:bg-slate-50/70 ${
                            activeReceiptId === rec.id ? 'bg-indigo-50/60' : ''
                          }`}
                          key={rec.id}
                          onClick={() => void handleLoadReceipt(rec.id)}
                        >
                          <td className="px-5 py-3.5">
                            <span className="font-mono font-bold text-slate-900 block">{rec.code}</span>
                            <span className="text-slate-600">{rec.supplierName ?? 'Nhà cung cấp'}</span>
                          </td>
                          <td className="px-4 py-3.5 text-slate-500">{formatDateVi(rec.createdAt)}</td>
                          <td className="px-4 py-3.5 text-slate-700">
                            {rec.totalCopies} cuốn ({rec.generatedCopyCount} mã vạch)
                          </td>
                          <td className="px-4 py-3.5 font-medium text-slate-800">{formatVnd(rec.totalAmount)}</td>
                          <td className="px-5 py-3.5">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <Card bodyClassName="space-y-5" className="lg:sticky lg:top-20" padding="lg">
          <h2 className="text-sm font-bold text-slate-900">Tóm tắt phiếu nhập</h2>

          <div className="space-y-2.5 border-b border-slate-100 pb-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Số đầu sách</span>
              <span className="font-bold text-slate-900">{totals.totalTitles}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Tổng số bản sách</span>
              <span className="font-bold text-slate-900">{totals.totalCopies} cuốn</span>
            </div>
            <div className="flex items-baseline justify-between pt-1">
              <span className="text-slate-500">Tổng giá trị nhập</span>
              <span className="text-base font-black text-slate-900">{formatVnd(totals.totalAmount)}</span>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-slate-500">Trạng thái phiếu</p>
            <span
              className={`inline-flex items-center rounded-lg border px-3 py-1 text-xs font-bold ${stageBadge.className}`}
            >
              {stageBadge.label}
            </span>
          </div>

          <div className="text-[11px] text-slate-500 space-y-1 border-t border-slate-100 pt-3">
            <p>
              Mã phiếu: <strong className="font-mono text-slate-800">{activeReceiptCode}</strong>
            </p>
          </div>
        </Card>
      </div>

      {isQuickSupplierOpen && (
        <QuickSupplierModal
          onClose={() => setIsQuickSupplierOpen(false)}
          onCreated={(created) => setSupplierId(created.id)}
        />
      )}

      {isSeriesModalOpen && (
        <CatalogDialog
          onClose={() => setIsSeriesModalOpen(false)}
          title="Nhập kho theo Trọn bộ (Boxset / Series)"
        >
          <form className="space-y-4" onSubmit={handleBatchSeriesImport}>
            <SelectBox
              label="Chọn Bộ sách *"
              onChange={(val) => setBatchSeriesId(val)}
              options={seriesOptions}
              placeholder="Chọn bộ sách..."
              searchPlaceholder="Tìm tên bộ sách..."
              value={batchSeriesId}
            />
            <div className="grid grid-cols-3 gap-3">
              <TextField
                label="Từ tập *"
                min={1}
                onChange={(e) => setBatchFromVol(e.target.value)}
                required
                type="number"
                value={batchFromVol}
              />
              <TextField
                label="Đến tập *"
                min={1}
                onChange={(e) => setBatchToVol(e.target.value)}
                required
                type="number"
                value={batchToVol}
              />
              <TextField
                label="Số bản / tập *"
                min={1}
                onChange={(e) => setBatchQuantityEach(e.target.value)}
                required
                type="number"
                value={batchQuantityEach}
              />
            </div>
            <TextField
              label="Giá vốn / cuốn (VNĐ)"
              min={0}
              onChange={(e) => setBatchUnitCost(e.target.value)}
              required
              type="number"
              value={batchUnitCost}
            />
            <p className="text-xs text-slate-500">
              Hệ thống chỉ lấy các ấn bản thuộc bộ sách đã chọn trong khoảng tập tương ứng; ấn bản đã có sẵn trong phiếu sẽ được cộng dồn số lượng.
            </p>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <Button onClick={() => setIsSeriesModalOpen(false)} type="button" variant="ghost">
                Hủy
              </Button>
              <Button type="submit" variant="primary">
                Thêm các tập vào phiếu
              </Button>
            </div>
          </form>
        </CatalogDialog>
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
              grade: 'A',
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
