import { copyStatusLabel } from '@/features/approvals/approvals.presentation'
import type { DiscrepancyRow } from '@/features/approvals/components/CreateAdjustmentModal'
import type { BookCopyStatus, InventoryVarianceType } from '@/features/approvals/approvals.type'

export type ScannedInventoryCopy = {
  id: string
  copyBarcode: string
  titleName: string
  status: string
  shelfCode: string | null
  sellingPrice: number | null
  scannedAt: string
  selected: boolean
}

export type ScannableCopyInput = {
  id: string
  copyBarcode: string
  titleName?: string | null
  volumeLabel?: string | null
  status: string
  shelfCode: string | null
  sellingPrice: number | null
}

export function formatScannedTitle(titleName?: string | null, volumeLabel?: string | null): string {
  const base = titleName?.trim() || 'Đầu sách'
  const volume = volumeLabel?.trim()
  return volume ? `${base} - ${volume}` : base
}

export function addScannedCopy(
  items: readonly ScannedInventoryCopy[],
  copy: ScannableCopyInput,
  scannedAt: string,
): { added: boolean; items: ScannedInventoryCopy[] } {
  const normalized = copy.copyBarcode.trim().toLowerCase()
  if (items.some((item) => item.copyBarcode.toLowerCase() === normalized)) {
    return { added: false, items: [...items] }
  }

  const nextItem: ScannedInventoryCopy = {
    id: copy.id,
    copyBarcode: copy.copyBarcode,
    titleName: formatScannedTitle(copy.titleName, copy.volumeLabel),
    status: copy.status,
    shelfCode: copy.shelfCode,
    sellingPrice: copy.sellingPrice,
    scannedAt,
    selected: false,
  }

  return {
    added: true,
    items: [nextItem, ...items],
  }
}

export function toggleScannedCopySelection(
  items: readonly ScannedInventoryCopy[],
  copyId: string,
): ScannedInventoryCopy[] {
  return items.map((item) =>
    item.id === copyId ? { ...item, selected: !item.selected } : item,
  )
}

export function toggleAllScannedCopies(
  items: readonly ScannedInventoryCopy[],
  selected: boolean,
): ScannedInventoryCopy[] {
  return items.map((item) => ({ ...item, selected }))
}

export function removeScannedCopy(
  items: readonly ScannedInventoryCopy[],
  copyId: string,
): ScannedInventoryCopy[] {
  return items.filter((item) => item.id !== copyId)
}

function defaultAdjustmentForScannedStatus(status: string): {
  varianceType: InventoryVarianceType
  requestedStatus: BookCopyStatus
} {
  if (status === 'LOST' || status === 'MISSING') {
    return { varianceType: 'UNEXPECTED_STATUS', requestedStatus: 'AVAILABLE' }
  }
  return { varianceType: 'DAMAGED', requestedStatus: 'DAMAGED' }
}

export function buildDiscrepancyRowsFromCopies(
  copies: readonly ScannedInventoryCopy[],
): DiscrepancyRow[] {
  return copies.map((copy) => {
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
