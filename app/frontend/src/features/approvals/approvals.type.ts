import type { components } from '@/contract/api-contract'

export type ApprovalStatus = components['schemas']['ApprovalStatus']
export const CASH_SESSION_APPROVAL_SCREEN = 'approvalsCashSessions' as const

export type ApprovalTabKey = 'inbox' | 'old-book-price' | 'damage-penalty' | 'inventory-adjustment' | 'disposal-reversal' | 'cash-sessions'

/** Admin "Việc cần duyệt" inbox (spec A2.6). */
export type ApprovalInboxItem = import('@/contract/api-contract').components['schemas']['ApprovalInboxItemResponse']
export type ApprovalInboxPage = import('@/contract/api-contract').components['schemas']['ApprovalInboxResponse']
export type ApprovalInboxType = 'BUYBACK' | 'DAMAGE_PENALTY' | 'INVENTORY_ADJUSTMENT' | 'REVERSAL' | 'CASH_VARIANCE' | 'CASH_ADJUSTMENT' | 'HR_REQUEST'
export type ApprovalInboxStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL'
export type ApprovalInboxQuery = { type?: ApprovalInboxType; status: ApprovalInboxStatus; page: number; pageSize: number }

export type BookCopyStatus =
  | 'PENDING_RECEIPT'
  | 'AVAILABLE'
  | 'RENTED'
  | 'SOLD'
  | 'INVENTORY_LOCKED'
  | 'DAMAGED'
  | 'LOST'
  | 'DISPOSED'
  | 'DISCONTINUED'

export type InventoryAdjustmentStatus =
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'APPLIED'
  | 'CANCELLED'

export type InventoryVarianceType = 'MISSING' | 'UNEXPECTED_STATUS' | 'DAMAGED' | 'NONE'

export type AuditLogEntry = {
  id: string
  action: string
  performedBy?: string | null
  performedByName?: string | null
  timestamp: string
  details?: string | null
}

export type ApprovalsOverviewStats = components['schemas']['ApprovalsOverviewStatsResponse']

export type BuybackApprovalItem = components['schemas']['BuybackApprovalItemResponse']
export type BuybackApprovalLine = components['schemas']['BuybackApprovalLineDto']
export type BuybackApprovalDetail = components['schemas']['BuybackApprovalDetailResponse']
export type CreateBuybackApprovalRequest = components['schemas']['CreateBuybackApprovalRequestDto']

export type DamagePenaltyApprovalItem = components['schemas']['DamagePenaltyApprovalItemResponse']
export type DamagePenaltyApprovalDetail = components['schemas']['DamagePenaltyApprovalDetailResponse']
export type CreateDamagePenaltyApprovalRequest = components['schemas']['CreateDamagePenaltyApprovalRequestDto']

export type DisposalReversalApprovalItem = components['schemas']['DisposalReversalApprovalItemResponse']
export type DisposalReversalApprovalDetail = components['schemas']['DisposalReversalApprovalDetailResponse']
export type CreateDisposalReversalApprovalRequest = components['schemas']['CreateDisposalReversalApprovalRequestDto']

export type InventoryAdjustmentItem = {
  id: string
  requestCode: string
  inventoryCheckId?: string | null
  copyId: string
  copyBarcode: string
  titleName: string
  editionStatement?: string | null
  originalStatus: BookCopyStatus
  requestedStatus: BookCopyStatus
  varianceType: InventoryVarianceType
  status: InventoryAdjustmentStatus
  reason: string
  requestedBy: string
  requestedByName?: string | null
  requestedAt: string
  resolvedBy?: string | null
  resolvedByName?: string | null
  resolvedAt?: string | null
}

export type InventoryAdjustmentDetail = InventoryAdjustmentItem & {
  sellingPrice?: number | null
  rentalRate?: number | null
  conditionGrade?: string | null
  shelfCode?: string | null
  checkCode?: string | null
  checkNote?: string | null
  auditLogs: AuditLogEntry[]
}

export type InventoryAdjustmentStats = {
  total: number
  pendingApproval: number
  approved: number
  applied: number
  rejected: number
  cancelled: number
}

export type PagedResult<T> = {
  items: T[]
  page: number
  pageSize: number
  totalCount: number
  totalPages: number
}

export type ApprovalQuery = {
  page?: number
  pageSize?: number
  status?: ApprovalStatus | ''
  search?: string
}

export type InventoryAdjustmentQuery = {
  page?: number
  pageSize?: number
  status?: InventoryAdjustmentStatus | ''
  requestedStatus?: BookCopyStatus | ''
  varianceType?: InventoryVarianceType | ''
  copyId?: string
  requestedBy?: string
  search?: string
  from?: string
  to?: string
}

export type CreateInventoryAdjustmentRequest = {
  copyId?: string
  copyBarcode?: string
  inventoryCheckId?: string
  requestedStatus: BookCopyStatus
  reason: string
  varianceType?: InventoryVarianceType
  isFound?: boolean
  checkCode?: string
  checkNote?: string
}

export type UpdateApprovalStatusRequest = {
  status: ApprovalStatus
  reason?: string
}

export type UpdateInventoryAdjustmentStatusRequest = {
  status: InventoryAdjustmentStatus
  rejectionReason?: string
  note?: string
  reason?: string
}

export type CancelInventoryAdjustmentRequest = {
  reason?: string
}

export type SelectableBookCopy = {
  id: string
  copyBarcode: string
  titleName: string
  editionStatement?: string | null
  status: BookCopyStatus
  shelfCode?: string | null
  sellingPrice?: number | null
}
