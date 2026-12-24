import type { SelectOption } from '@/components/common'
import type { StockOutType, StockReceiptStatus } from '../../catalog.type'

export type StockOutBookLine = {
  id: string
  copyBarcode: string
  titleName: string
  conditionText: string
  originalCost: number
  lineReason: string
}

export type StockOutHistoryLog = {
  id: string
  timestamp: string
  actor: string
  action: string
  note: string
}

export type StockOutApprovalStage =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED'

export type StockOutStatusBadgeMeta = {
  label: string
  className: string
}

export const BLOCKED_STOCK_OUT_STATUSES = new Set([
  'RENTED',
  'SOLD',
  'DISPOSED',
  'INVENTORY_LOCKED',
  'PENDING_RECEIPT',
  'LOST',
  'DISCONTINUED',
])

export const STOCK_OUT_TYPE_OPTIONS: SelectOption<StockOutType>[] = [
  { value: 'DISPOSAL_DAMAGED', label: 'Xuất hủy sách hư hỏng' },
  { value: 'DISCONTINUED_CIRCULATION', label: 'Ngừng lưu hành / kinh doanh' },
  { value: 'LOST_WRITE_OFF', label: 'Xuất xóa sổ sách thất lạc' },
  { value: 'RETURN_SUPPLIER', label: 'Xuất trả nhà cung cấp' },
]

export function formatVnd(amount: number): string {
  return `${amount.toLocaleString('vi-VN')}đ`
}

export function formatDateTimeVi(iso?: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('vi-VN')
}

export function resolveStockOutStage(status: StockReceiptStatus): StockOutApprovalStage {
  if (status === 'COMPLETED') return 'COMPLETED'
  if (status === 'APPROVED') return 'APPROVED'
  if (status === 'REJECTED') return 'REJECTED'
  if (status === 'CANCELLED') return 'CANCELLED'
  if (status === 'DRAFT') return 'DRAFT'
  return 'PENDING_APPROVAL'
}

const STOCK_OUT_STATUS_META: Record<StockReceiptStatus, StockOutStatusBadgeMeta> = {
  COMPLETED: {
    label: 'Đã xuất kho',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  APPROVED: {
    label: 'Đã duyệt - Chờ xuất',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  PENDING_APPROVAL: {
    label: 'Chờ duyệt',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  REJECTED: {
    label: 'Đã từ chối',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  CANCELLED: {
    label: 'Đã hủy',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  DRAFT: {
    label: 'Bản nháp',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
}

export function stockOutStatusBadgeMeta(status: StockReceiptStatus): StockOutStatusBadgeMeta {
  return (
    STOCK_OUT_STATUS_META[status] ?? {
      label: status,
      className: 'bg-slate-100 text-slate-600 border-slate-200',
    }
  )
}

export function isBlockedStockOutStatus(status?: string | null): boolean {
  return Boolean(status && BLOCKED_STOCK_OUT_STATUSES.has(status))
}

export function resolveCopyCostPrice(copy: {
  costPrice?: number | null
  sellingPrice?: number | null
}): number {
  if (typeof copy.costPrice === 'number' && copy.costPrice > 0) return copy.costPrice
  if (typeof copy.sellingPrice === 'number' && copy.sellingPrice > 0) return copy.sellingPrice
  return 0
}

export function canSubmitStockOut(
  stage: StockOutApprovalStage,
  canUpdate: boolean,
  lineCount: number,
): boolean {
  return canUpdate && stage === 'DRAFT' && lineCount > 0
}

export function canConfirmStockOut(
  stage: StockOutApprovalStage,
  canUpdate: boolean,
): boolean {
  return canUpdate && stage === 'APPROVED'
}

export function isEvidenceImageUrl(value?: string | null): boolean {
  return Boolean(value && /^https?:\/\//i.test(value.trim()))
}
