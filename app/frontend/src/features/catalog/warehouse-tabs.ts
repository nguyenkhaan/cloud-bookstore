import { normalizeRoleCode } from '@/features/auth/role'
import type { AppRole } from '@/features/auth/role'
import { canReadAccess, resolveEffectiveScreenAccess } from '@/routes/screen-access.policy'
import { catalogPaths } from './catalog.route'

export const WAREHOUSE_TABS = [
  { id: 'suppliers', label: 'Nhà cung cấp', path: catalogPaths.suppliers, screenId: 'suppliers' },
  { id: 'stock-receipts', label: 'Nhập kho NCC', path: catalogPaths.stockReceipts, screenId: 'stockReceipts' },
  { id: 'stock-out', label: 'Xuất kho', path: catalogPaths.stockOut, screenId: 'stockOut' },
  { id: 'inventory-check', label: 'Kiểm kê kho', path: catalogPaths.inventoryCheck, screenId: 'inventoryCheck' },
  { id: 'stock-alerts', label: 'Cảnh báo tồn', path: catalogPaths.stockAlerts, screenId: 'stockAlerts' },
] as const

export type WarehouseTabDefinition = (typeof WAREHOUSE_TABS)[number]

export function getVisibleWarehouseTabs(
  roleCode?: string | null,
  permissionCodes: ReadonlySet<string> = new Set<string>(),
  permissionStatus: 'loading' | 'ready' | 'error' = 'ready',
): readonly WarehouseTabDefinition[] {
  const role = normalizeRoleCode(roleCode) as AppRole | null
  return WAREHOUSE_TABS.filter((tab) =>
    canReadAccess(resolveEffectiveScreenAccess(tab.screenId, role, permissionCodes, permissionStatus)),
  )
}

export function isWarehouseTabActive(pathname: string, tabPath: string): boolean {
  return pathname === tabPath || pathname.startsWith(`${tabPath}/`)
}
