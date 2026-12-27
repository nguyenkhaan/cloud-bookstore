import type { ApprovalTabKey } from './approvals.type'
import { CASH_SESSION_APPROVAL_SCREEN } from './approvals.type'
import { normalizeRoleCode } from '@/features/auth/role'
import { canReadAccess, resolveEffectiveScreenAccess } from '@/routes/screen-access.policy'
import type { AppRole } from '@/features/auth/role'
import type { ScreenId } from '@/routes/screen-access.policy'

export type ApprovalTabDefinition = {
  key: ApprovalTabKey
  label: string
  screenId: ScreenId
}

export const APPROVAL_TABS: readonly ApprovalTabDefinition[] = [
  { key: 'inbox', label: 'Tất cả', screenId: 'approvalsInbox' },
  { key: 'old-book-price', label: 'Thu mua vượt hạn mức', screenId: 'approvalsRequests' },
  { key: 'damage-penalty', label: 'Phạt hư hỏng', screenId: 'approvalsRequests' },
  { key: 'inventory-adjustment', label: 'Điều chỉnh kho', screenId: 'approvalsInventoryAdjustment' },
  { key: 'disposal-reversal', label: 'Xuất hủy / Đảo hóa đơn', screenId: 'approvalsRequests' },
  { key: 'cash-sessions', label: 'Ca két & Chênh lệch', screenId: CASH_SESSION_APPROVAL_SCREEN },
]

export function getVisibleApprovalTabs(
  roleCode?: string | null,
  permissionCodes: ReadonlySet<string> = new Set<string>(),
  permissionStatus: 'loading' | 'ready' | 'error' = 'ready',
): readonly ApprovalTabDefinition[] {
  const role = normalizeRoleCode(roleCode) as AppRole | null
  return APPROVAL_TABS.filter((tab) => canReadAccess(
    resolveEffectiveScreenAccess(tab.screenId, role, permissionCodes, permissionStatus),
  ))
}
