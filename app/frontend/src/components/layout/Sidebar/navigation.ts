import { hrPaths } from '@/features/hr/hr.route';
import {
  workspaceNavItems,
  workspaceScreenIds,
} from '@/features/workspace/workspace.route';
import { normalizeRoleCode } from '@/features/auth/role';
import {
  canReadAccess,
  resolveEffectiveScreenAccess,
} from '@/routes/screen-access.policy';
import type { AppRole } from '@/features/auth/role';
import type { AccessLevel, ScreenId } from '@/routes/screen-access.policy';

export type NavItem = (typeof workspaceNavItems)[number];

export const HR_SUB_NAV_ITEMS = [
  { id: 'hr-employees', label: 'Danh sách nhân viên', href: hrPaths.employees, screenId: 'hrEmployees' },
  { id: 'hr-shifts', label: 'Phân công ca', href: hrPaths.shifts, screenId: 'hrShifts' },
  { id: 'hr-attendance', label: 'Chấm công & Lương ca', href: hrPaths.attendance, screenId: 'hrAttendance' },
  { id: 'hr-requests', label: 'Đơn xét duyệt', href: hrPaths.requests, screenId: 'hrRequests' },
  { id: 'hr-payroll', label: 'Bảng lương', href: hrPaths.payroll, screenId: 'hrPayroll' },
  { id: 'hr-payslip', label: 'Phiếu lương', href: hrPaths.payslip, screenId: 'hrPayslip' },
] as const;

export const DEFAULT_NAV_ITEMS = workspaceNavItems;

export function getRole(roleCode?: string | null): AppRole | null {
  return normalizeRoleCode(roleCode) as AppRole | null;
}

export function getItemScreenIds(item: NavItem): readonly ScreenId[] {
  return workspaceScreenIds[item.id];
}

function resolveAccess(
  screenId: ScreenId,
  role: AppRole | null,
  permissionCodes: ReadonlySet<string>,
  permissionStatus: 'loading' | 'ready' | 'error',
): AccessLevel {
  return resolveEffectiveScreenAccess(screenId, role, permissionCodes, permissionStatus);
}

export function hasReadableScreen(
  screenIds: readonly ScreenId[],
  role: AppRole | null,
  permissionCodes = new Set<string>(),
  permissionStatus: 'loading' | 'ready' | 'error' = 'loading',
): boolean {
  return role !== null && screenIds.some((screenId) =>
    canReadAccess(resolveAccess(screenId, role, permissionCodes, permissionStatus)),
  );
}

export function canAccessNavItem(id: string, roleCode?: string): boolean {
  const role = getRole(roleCode);
  const item = DEFAULT_NAV_ITEMS.find((candidate) => candidate.id === id);
  return item ? hasReadableScreen(getItemScreenIds(item), role) : false;
}

export function visibleNavItemIdsFor(roleCode?: string): string[] {
  const role = getRole(roleCode);
  return DEFAULT_NAV_ITEMS
    .filter((item) => hasReadableScreen(getItemScreenIds(item), role))
    .map((item) => item.id);
}

export function visibleHrSubNavItemIdsFor(roleCode?: string): string[] {
  const role = getRole(roleCode);
  return HR_SUB_NAV_ITEMS
    .filter((item) => hasReadableScreen([item.screenId], role))
    .map((item) => item.id);
}

export function navLabelFor(id: string): string {
  return workspaceNavItems.find((item) => item.id === id)?.label ?? 'Hệ thống';
}
