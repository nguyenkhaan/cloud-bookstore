import type { SelectOption } from '@/components/common'
import { copyStatusLabel } from '@/features/approvals/approvals.presentation'
import type { DiscrepancyRow } from '@/features/approvals/components/CreateAdjustmentModal'
import type { BookCopyStatus, InventoryVarianceType } from '@/features/approvals/approvals.type'
import type { CopyAvailability, CopyStatus } from '../../catalog.type'

export const INVENTORY_PAGE_SIZE = 15
export const INVENTORY_LOOKUP_BATCH_SIZE = 100
export const INVENTORY_LOOKUP_MAX_BATCHES = 20

export type InventoryStatusFilter = CopyStatus | ''
export type InventoryAvailabilityFilter = CopyAvailability | ''

export const INVENTORY_STATUS_OPTIONS: SelectOption<InventoryStatusFilter>[] = [
  { value: '', label: 'Trạng thái: Trong kho' },
  { value: 'AVAILABLE', label: 'Sẵn sàng (AVAILABLE)' },
  { value: 'RENTED', label: 'Đang cho thuê (RENTED)' },
  { value: 'PENDING_RECEIPT', label: 'Chờ hoàn tất nhập' },
  { value: 'DAMAGED', label: 'Hư hỏng (DAMAGED)' },
  { value: 'LOST', label: 'Thất lạc (LOST)' },
  { value: 'INVENTORY_LOCKED', label: 'Đang khóa kiểm kê' },
  { value: 'DISCONTINUED', label: 'Ngừng lưu hành' },
  { value: 'SOLD', label: 'Đã bán (SOLD)' },
  { value: 'DISPOSED', label: 'Đã xuất hủy (DISPOSED)' },
]

export const INVENTORY_AVAILABILITY_OPTIONS: SelectOption<InventoryAvailabilityFilter>[] = [
  { value: '', label: 'Kênh: Tất cả' },
  { value: 'BOTH', label: 'Bán & Cho thuê' },
  { value: 'SALE_ONLY', label: 'Chỉ bán' },
  { value: 'RENTAL_ONLY', label: 'Chỉ cho thuê' },
]

export type SelectedInventoryCopy = {
  id: string
  copyBarcode: string
  titleName: string
  status: string
  availability?: CopyAvailability
  shelfCode: string | null
  sellingPrice: number | null
  rentalRate: number | null
  categoryName?: string | null
  seriesName?: string | null
}

export type InventoryCopyInput = {
  id: string
  copyBarcode: string
  titleName?: string | null
  volumeLabel?: string | null
  status: string
  availability?: CopyAvailability
  shelfCode: string | null
  sellingPrice: number | null
  rentalRate: number | null
  categoryName?: string | null
  seriesName?: string | null
}

export function formatScannedTitle(titleName?: string | null, volumeLabel?: string | null): string {
  const base = titleName?.trim() || 'Đầu sách'
  const volume = volumeLabel?.trim()
  return volume ? `${base} - ${volume}` : base
}

export function toSelectedInventoryCopy(copy: InventoryCopyInput): SelectedInventoryCopy {
  return {
    id: copy.id,
    copyBarcode: copy.copyBarcode,
    titleName: formatScannedTitle(copy.titleName, copy.volumeLabel),
    status: copy.status,
    availability: copy.availability,
    shelfCode: copy.shelfCode,
    sellingPrice: copy.sellingPrice,
    rentalRate: copy.rentalRate,
    categoryName: copy.categoryName ?? null,
    seriesName: copy.seriesName ?? null,
  }
}

export function upsertSelectedCopy(
  selectedMap: Record<string, SelectedInventoryCopy>,
  copy: InventoryCopyInput,
): { alreadySelected: boolean; next: Record<string, SelectedInventoryCopy> } {
  const alreadySelected = Boolean(selectedMap[copy.id])
  return {
    alreadySelected,
    next: {
      ...selectedMap,
      [copy.id]: toSelectedInventoryCopy(copy),
    },
  }
}

export function toggleSelectedCopy(
  selectedMap: Record<string, SelectedInventoryCopy>,
  copy: InventoryCopyInput,
): Record<string, SelectedInventoryCopy> {
  if (selectedMap[copy.id]) {
    const next = { ...selectedMap }
    delete next[copy.id]
    return next
  }
  return {
    ...selectedMap,
    [copy.id]: toSelectedInventoryCopy(copy),
  }
}

export function toggleVisibleCopiesSelection(
  selectedMap: Record<string, SelectedInventoryCopy>,
  visibleCopies: readonly InventoryCopyInput[],
  shouldSelect: boolean,
): Record<string, SelectedInventoryCopy> {
  const next = { ...selectedMap }
  for (const copy of visibleCopies) {
    if (shouldSelect) {
      next[copy.id] = toSelectedInventoryCopy(copy)
    } else {
      delete next[copy.id]
    }
  }
  return next
}

export function calculatePageForIndex(index: number, pageSize = INVENTORY_PAGE_SIZE): number {
  const safeSize = Math.max(1, pageSize)
  return Math.floor(Math.max(0, index) / safeSize) + 1
}

export function isLikelyBarcodeSearch(term: string): boolean {
  const trimmed = term.trim()
  if (!trimmed) return false
  return /^BC[-0-9]/i.test(trimmed)
}

const LOCKED_INVENTORY_ADJUSTMENT_STATUSES = new Set<string>(['RENTED', 'SOLD', 'DISPOSED'])

export function isCopyAdjustableInInventoryCheck(status: string): boolean {
  return !LOCKED_INVENTORY_ADJUSTMENT_STATUSES.has(status)
}

function defaultAdjustmentForScannedStatus(status: string): {
  varianceType: InventoryVarianceType
  requestedStatus: BookCopyStatus
} {
  if (status === 'LOST' || status === 'MISSING' || status === 'DAMAGED') {
    return { varianceType: 'UNEXPECTED_STATUS', requestedStatus: 'AVAILABLE' }
  }
  return { varianceType: 'DAMAGED', requestedStatus: 'DAMAGED' }
}

export function buildDiscrepancyRowsFromCopies(
  copies: readonly SelectedInventoryCopy[],
): DiscrepancyRow[] {
  return copies
    .filter((copy) => isCopyAdjustableInInventoryCheck(copy.status))
    .map((copy) => {
      const defaults = defaultAdjustmentForScannedStatus(copy.status)
      return {
        id: `scan-${copy.id}`,
        copyBarcode: copy.copyBarcode,
        titleName: copy.titleName,
        systemStatus: copyStatusLabel(copy.status as BookCopyStatus),
        varianceType: defaults.varianceType,
        requestedStatus: defaults.requestedStatus,
        reason: '',
      }
    })
}
