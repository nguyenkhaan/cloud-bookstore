import type { ComponentType } from 'react'
import { catalogPaths } from '@/features/catalog/catalog.route'
import { normalizeRoleCode } from '@/features/auth/role'
import {
  ApprovalIcon,
  AuditIcon,
  CustomerIcon,
  DashboardIcon,
  InventoryIcon,
  PosIcon,
  ReportIcon,
  SettingsIcon,
  StaffIcon,
  WarehouseIcon,
} from '@/components/common/Icons'
import { SCREEN_POLICIES, canReadAccess, resolveEffectiveScreenAccess } from '@/routes/screen-access.policy'
import type { AppRole } from '@/features/auth/role'
import type { PermissionStatus, ScreenId } from '@/routes/screen-access.policy'

export const workspacePaths = {
  overview: '/dashboard',
  pos: '/pos',
  inventory: catalogPaths.seriesList,
  warehouse: catalogPaths.suppliers,
  customers: '/customers',
  hr: '/hr',
  approvals: '/approvals',
  audit: '/audit',
  reports: '/reports',
  settings: '/settings',
} as const

export type WorkspaceItem = keyof typeof workspacePaths

export type WorkspaceNavItem = {
  id: WorkspaceItem
  label: string
  icon: ComponentType<{ size?: number; className?: string }>
}

export const workspaceNavItems: readonly WorkspaceNavItem[] = [
  { id: 'overview', label: 'Tổng quan', icon: DashboardIcon },
  { id: 'pos', label: 'Quầy giao dịch', icon: PosIcon },
  { id: 'inventory', label: 'Quản lý sách', icon: InventoryIcon },
  { id: 'warehouse', label: 'NCC & Kho', icon: WarehouseIcon },
  { id: 'customers', label: 'Khách hàng', icon: CustomerIcon },
  { id: 'hr', label: 'Nhân sự & tiền lương', icon: StaffIcon },
  { id: 'approvals', label: 'Phê duyệt', icon: ApprovalIcon },
  { id: 'audit', label: 'Nhật ký kiểm toán', icon: AuditIcon },
  { id: 'reports', label: 'Báo cáo & thuế', icon: ReportIcon },
  { id: 'settings', label: 'Cấu hình hệ thống', icon: SettingsIcon },
]

export const workspaceScreenIds: Record<WorkspaceItem, readonly ScreenId[]> = {
  overview: ['dashboard'],
  pos: ['pos'],
  inventory: ['catalogCategories', 'catalogSeries', 'catalogTitles'],
  warehouse: ['suppliers', 'stockReceipts', 'stockOut', 'inventoryCheck', 'stockAlerts'],
  customers: ['customers'],
  hr: ['hr'],
  approvals: ['approvals'],
  audit: ['audit'],
  reports: ['reports'],
  settings: ['settings'],
}

function canReadWorkspace(
  workspace: WorkspaceItem,
  role: AppRole,
  permissionCodes: ReadonlySet<string>,
  permissionStatus: PermissionStatus,
): boolean {
  return workspaceScreenIds[workspace].some((screenId) =>
    canReadAccess(resolveEffectiveScreenAccess(screenId, role, permissionCodes, permissionStatus)),
  )
}

export function workspacePathFor(
  item: string,
  roleCode?: string | null,
  permissionCodes: ReadonlySet<string> = new Set<string>(),
  permissionStatus: PermissionStatus = 'loading',
): string | undefined {
  if (!Object.hasOwn(workspacePaths, item)) return undefined

  const workspaceItem = item as WorkspaceItem
  const path = workspacePaths[workspaceItem]
  if (!path || roleCode === undefined || roleCode === null) return path

  const role = normalizeRoleCode(roleCode) as AppRole | null
  if (!role) return undefined

  return firstReadablePathIn(workspaceItem, role, permissionCodes, permissionStatus)
}

/**
 * Entry path of a workspace for this user: its default screen when readable, otherwise the first
 * screen of the group the user can read, so a nav item never lands on a screen they cannot open.
 */
function firstReadablePathIn(
  workspace: WorkspaceItem,
  role: AppRole,
  permissionCodes: ReadonlySet<string>,
  permissionStatus: PermissionStatus,
): string | undefined {
  const readable = workspaceScreenIds[workspace].filter((screenId) =>
    canReadAccess(resolveEffectiveScreenAccess(screenId, role, permissionCodes, permissionStatus)),
  )
  if (readable.length === 0) return undefined
  const defaultPath = workspacePaths[workspace]
  return readable.some((screenId) => SCREEN_POLICIES[screenId].path === defaultPath)
    ? defaultPath
    : SCREEN_POLICIES[readable[0]].path
}

/** Readable sibling screen in the same workspace, used to redirect away from a screen the user cannot open. */
export function readableSiblingPathFor(
  screenId: ScreenId,
  role: AppRole | null,
  permissionCodes: ReadonlySet<string>,
  permissionStatus: PermissionStatus,
): string | undefined {
  if (!role || permissionStatus !== 'ready') return undefined
  const workspace = (Object.keys(workspaceScreenIds) as WorkspaceItem[])
    .find((item) => workspaceScreenIds[item].includes(screenId))
  return workspace ? firstReadablePathIn(workspace, role, permissionCodes, permissionStatus) : undefined
}

const preferredWorkspaces: readonly WorkspaceItem[] = [
  'overview',
  'pos',
  'inventory',
  'warehouse',
  'customers',
  'hr',
  'approvals',
  'reports',
  'audit',
  'settings',
]

export function getFirstAllowedWorkspacePath(
  role: AppRole,
  permissionCodes: ReadonlySet<string> = new Set<string>(),
  permissionStatus: PermissionStatus = 'loading',
): string {
  const allowedWorkspace = preferredWorkspaces.find((workspace) =>
    canReadWorkspace(workspace, role, permissionCodes, permissionStatus),
  )
  return allowedWorkspace
    ? firstReadablePathIn(allowedWorkspace, role, permissionCodes, permissionStatus) ?? '/login'
    : '/login'
}
