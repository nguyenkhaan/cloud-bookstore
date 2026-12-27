import type { SelectOption } from '@/components/common'
import type {
  BookEdition,
  BookTitle,
  CopyAvailability,
  ConditionGrade,
  StockReceiptDetail,
  StockReceiptStatus,
} from '../../catalog.type'

export type ReceiptStage = 'DRAFT' | 'BARCODE_READY' | 'AVAILABLE' | 'CANCELLED' | 'BUYBACK_PENDING'

export const AVAILABILITY_OPTIONS: SelectOption<CopyAvailability>[] = [
  { value: 'BOTH', label: 'Bán & Cho thuê' },
  { value: 'SALE_ONLY', label: 'Chỉ bán' },
  { value: 'RENTAL_ONLY', label: 'Chỉ cho thuê' },
]

export const RECEIPT_STAGE_BADGE_MAP: Record<ReceiptStage, { label: string; className: string }> = {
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
  BUYBACK_PENDING: {
    label: 'Phiếu thu mua chờ duyệt (chỉ xem)',
    className: 'bg-sky-50 text-sky-700 border-sky-200',
  },
}

export type DraftReceiptLine = {
  id: string
  lineId?: string
  editionId: string
  titleName: string
  isbn: string
  editionInfo: string
  formatInfo: string
  discountPct: number
  quantity: number
  unitCost: number
  coverPrice: number
  sellingPrice: number
  rentalRate: number
  availability: CopyAvailability
  conditionGrade: ConditionGrade
  firstBarcode?: string | null
  lastBarcode?: string | null
  barcodes: string[]
  status: 'PENDING_BARCODE' | 'BARCODE_GENERATED' | 'AVAILABLE'
}

export type ReceiptStatusBadgeMeta = {
  label: string
  className: string
}

export type PricingSuggestionOptions = {
  sellingPctOfCover?: number | null
  rentalPctOfSelling?: number | null
}

export function formatVnd(amount: number): string {
  return `${amount.toLocaleString('vi-VN')}đ`
}

export function formatDateVi(iso?: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString('vi-VN')
}

export function computeDiscountPct(coverPrice: number, unitCost: number): number {
  if (coverPrice <= 0) return 0
  return Math.max(0, Math.round(((coverPrice - unitCost) / coverPrice) * 10000) / 100)
}

export function applyPricingSuggestion(
  lines: readonly DraftReceiptLine[],
  options: PricingSuggestionOptions,
): DraftReceiptLine[] {
  const sellingPct = options.sellingPctOfCover && options.sellingPctOfCover > 0 ? options.sellingPctOfCover : 0
  const rentalPct = options.rentalPctOfSelling && options.rentalPctOfSelling > 0 ? options.rentalPctOfSelling : 0

  return lines.map((line) => {
    let nextSelling = line.sellingPrice
    if (nextSelling <= 0 && sellingPct > 0 && line.coverPrice > 0) {
      nextSelling = Math.max(1000, Math.round((line.coverPrice * sellingPct) / 100 / 1000) * 1000)
    }

    let nextRental = line.rentalRate
    if (line.availability !== 'SALE_ONLY' && nextRental <= 0 && rentalPct > 0 && nextSelling > 0) {
      nextRental = Math.max(500, Math.round((nextSelling * rentalPct) / 100 / 500) * 500)
    }

    if (nextSelling === line.sellingPrice && nextRental === line.rentalRate) {
      return line
    }

    return {
      ...line,
      sellingPrice: nextSelling,
      rentalRate: nextRental,
    }
  })
}

export function resolveReceiptStage(
  detail: Pick<StockReceiptDetail, 'status'> & {
    sourceType?: StockReceiptDetail['sourceType']
    lines: Array<{ generatedCopyCount: number; copyStatus?: string | null }>
  },
): ReceiptStage {
  if (detail.status === 'CANCELLED' || detail.status === 'REJECTED') {
    return 'CANCELLED'
  }

  if (detail.sourceType === 'CUSTOMER_BUYBACK' && detail.status !== 'COMPLETED') {
    return 'BUYBACK_PENDING'
  }

  const anyGenerated = detail.lines.some((line) => line.generatedCopyCount > 0)
  const hasPendingCopies = detail.lines.some(
    (line) => line.generatedCopyCount > 0 && line.copyStatus === 'PENDING_RECEIPT',
  )

  if (hasPendingCopies) {
    return 'BARCODE_READY'
  }

  if (detail.status === 'COMPLETED' && anyGenerated) {
    return 'AVAILABLE'
  }

  if (detail.status === 'COMPLETED' || anyGenerated) {
    return 'BARCODE_READY'
  }

  return 'DRAFT'
}

export function matchSavedLineIdForEdition(
  savedLines: ReadonlyArray<{ id: string; editionId: string }>,
  editionId: string,
  usedSavedLineIds: Set<string>,
): string | undefined {
  const matched = savedLines.find(
    (line) => line.editionId === editionId && !usedSavedLineIds.has(line.id),
  )
  if (matched) {
    usedSavedLineIds.add(matched.id)
    return matched.id
  }
  return undefined
}

const RECEIPT_STATUS_META: Record<StockReceiptStatus, ReceiptStatusBadgeMeta> = {
  COMPLETED: {
    label: 'Hoàn tất',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  DRAFT: {
    label: 'Bản nháp',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  CANCELLED: {
    label: 'Đã hủy',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  REJECTED: {
    label: 'Từ chối',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  PENDING_APPROVAL: {
    label: 'Chờ duyệt',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  APPROVED: {
    label: 'Đã duyệt',
    className: 'bg-sky-50 text-sky-700 border-sky-200',
  },
}

export function receiptStatusBadgeMeta(status: StockReceiptStatus): ReceiptStatusBadgeMeta {
  return (
    RECEIPT_STATUS_META[status] ?? {
      label: status,
      className: 'bg-slate-100 text-slate-600 border-slate-200',
    }
  )
}

export function parseVolumeNumber(volumeLabel?: string | null, titleName?: string | null): number | null {
  const fromLabel = volumeLabel?.match(/\d+/)
  if (fromLabel) return Number(fromLabel[0])

  const fromTitle = titleName?.match(/(?:tập|tap|vol\.?|#)\s*(\d+)/i)
  if (fromTitle) return Number(fromTitle[1])

  return null
}

export function selectSeriesEditionsForRange<
  TTitle extends Pick<BookTitle, 'id' | 'name' | 'seriesId' | 'volumeLabel'>,
  TEdition extends Pick<BookEdition, 'id' | 'titleId'>,
>(
  seriesId: string,
  fromVol: number,
  toVol: number,
  titles: readonly TTitle[],
  editions: readonly TEdition[],
): TEdition[] {
  if (!seriesId) return []

  const seriesTitlesById = new Map<string, TTitle>()
  for (const title of titles) {
    if (title.seriesId === seriesId) {
      seriesTitlesById.set(title.id, title)
    }
  }

  if (seriesTitlesById.size === 0) return []

  const candidates = editions
    .filter((edition) => seriesTitlesById.has(edition.titleId))
    .map((edition) => {
      const title = seriesTitlesById.get(edition.titleId)!
      return {
        edition,
        titleName: title.name,
        volumeNumber: parseVolumeNumber(title.volumeLabel, title.name),
      }
    })

  if (candidates.length === 0) return []

  const hasNumberedVolumes = candidates.some((item) => item.volumeNumber !== null)
  if (hasNumberedVolumes) {
    return candidates
      .filter(
        (item) =>
          item.volumeNumber !== null &&
          item.volumeNumber >= fromVol &&
          item.volumeNumber <= toVol,
      )
      .sort((a, b) => (a.volumeNumber ?? 0) - (b.volumeNumber ?? 0))
      .map((item) => item.edition)
  }

  return candidates
    .sort((a, b) => a.titleName.localeCompare(b.titleName, 'vi'))
    .slice(Math.max(0, fromVol - 1), Math.max(fromVol, toVol))
    .map((item) => item.edition)
}

export function mergeReceiptLines<
  TLine extends Pick<DraftReceiptLine, 'editionId' | 'quantity' | 'unitCost' | 'coverPrice' | 'discountPct'>,
>(existingLines: readonly TLine[], incomingLines: readonly TLine[]): TLine[] {
  const result = existingLines.map((line) => ({ ...line }))
  const indexByEdition = new Map<string, number>()

  result.forEach((line, idx) => {
    indexByEdition.set(line.editionId, idx)
  })

  for (const incoming of incomingLines) {
    const existingIndex = indexByEdition.get(incoming.editionId)
    if (existingIndex === undefined) {
      indexByEdition.set(incoming.editionId, result.length)
      result.push({ ...incoming })
    } else {
      const target = result[existingIndex]
      const nextQuantity = target.quantity + incoming.quantity
      result[existingIndex] = {
        ...target,
        quantity: nextQuantity,
        discountPct: computeDiscountPct(target.coverPrice, target.unitCost),
      }
    }
  }

  return result
}

export function buildLineFromEdition(
  edition: BookEdition,
  title: BookTitle | undefined,
  lineKey: string,
  quantity = 1,
  customCost?: number,
): DraftReceiptLine {
  const coverPrice = edition.coverPrice > 0 ? edition.coverPrice : 0
  const unitCost = customCost !== undefined && customCost >= 0 ? customCost : 0

  return {
    id: lineKey,
    editionId: edition.id,
    titleName: title
      ? `${title.name}${title.volumeLabel ? ` - ${title.volumeLabel}` : ''}`
      : (edition.titleName?.trim() || 'Đầu sách'),
    isbn: edition.isbn ?? 'Chưa có ISBN',
    editionInfo: [edition.publisher ?? 'NXB', edition.publishYear ?? ''].filter(Boolean).join(' - ') || '—',
    formatInfo: edition.format ?? edition.editionStatement ?? 'Bìa mềm',
    discountPct: computeDiscountPct(coverPrice, unitCost),
    quantity,
    unitCost,
    coverPrice,
    sellingPrice: 0,
    rentalRate: 0,
    availability: 'BOTH',
    conditionGrade: 'A',
    barcodes: [],
    status: 'PENDING_BARCODE',
  }
}

export function canPrintReceiptBarcodes(
  stage: ReceiptStage,
  lines: ReadonlyArray<{ barcodes: readonly string[] }>,
): boolean {
  if (stage !== 'BARCODE_READY' && stage !== 'AVAILABLE') {
    return false
  }
  return lines.some((line) => line.barcodes.length > 0)
}

export function canEditReceiptDraft(stage: ReceiptStage, canUpdate: boolean): boolean {
  return canUpdate && stage === 'DRAFT'
}

export function mapReceiptDetailToDraftLines(detail: StockReceiptDetail): DraftReceiptLine[] {
  return detail.lines.map((line) => {
    const coverPrice = line.coverPrice > 0 ? line.coverPrice : 0
    const sellingPrice = line.sellingPrice && line.sellingPrice > 0 ? line.sellingPrice : 0
    const rentalRate = line.rentalRate && line.rentalRate > 0 ? line.rentalRate : 0
    const lineStatus: DraftReceiptLine['status'] =
      line.generatedCopyCount > 0 && line.copyStatus === 'PENDING_RECEIPT'
        ? 'BARCODE_GENERATED'
        : line.generatedCopyCount > 0
          ? 'AVAILABLE'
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
      conditionGrade: line.conditionGrade,
      firstBarcode: line.firstBarcode,
      lastBarcode: line.lastBarcode,
      barcodes: line.barcodes,
      status: lineStatus,
    }
  })
}

export function preserveDraftPricing<
  TLine extends Pick<DraftReceiptLine, 'editionId' | 'sellingPrice' | 'rentalRate'>,
>(
  mappedLines: readonly TLine[],
  previousLines: readonly Pick<DraftReceiptLine, 'editionId' | 'sellingPrice' | 'rentalRate'>[],
): TLine[] {
  const usedPrevIndexes = new Set<number>()
  return mappedLines.map((line) => {
    const prevIdx = previousLines.findIndex(
      (prev, idx) => prev.editionId === line.editionId && !usedPrevIndexes.has(idx),
    )
    if (prevIdx < 0) return line
    usedPrevIndexes.add(prevIdx)
    const prev = previousLines[prevIdx]
    return {
      ...line,
      sellingPrice: line.sellingPrice > 0 ? line.sellingPrice : prev.sellingPrice,
      rentalRate: line.rentalRate > 0 ? line.rentalRate : prev.rentalRate,
    }
  })
}

export function canEditReceiptPricing(
  stage: ReceiptStage,
  canEditDraftPricing: boolean,
  canActivateCopies = canEditDraftPricing,
): boolean {
  if (stage === 'DRAFT') return canEditDraftPricing
  if (stage === 'BARCODE_READY') return canActivateCopies
  return false
}
