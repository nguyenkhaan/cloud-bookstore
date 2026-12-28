import { hrPaths } from '@/features/hr/hr.route';
import { posPaths } from '@/features/pos/pos.route';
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
import type { WorkspaceItem } from '@/features/workspace/workspace.route';

export type NavItem = (typeof workspaceNavItems)[number];

export const HR_SUB_NAV_ITEMS = [
  { id: 'hr-employees', label: 'Danh sách nhân viên', href: hrPaths.employees, screenId: 'hrEmployees' },
  { id: 'hr-shifts', label: 'Phân công ca', href: hrPaths.shifts, screenId: 'hrShifts' },
  { id: 'hr-attendance', label: 'Chấm công & Lương ca', href: hrPaths.attendance, screenId: 'hrAttendance' },
  { id: 'hr-requests', label: 'Đơn xét duyệt', href: hrPaths.requests, screenId: 'hrRequests' },
  { id: 'hr-payroll', label: 'Bảng lương', href: hrPaths.payroll, screenId: 'hrPayroll' },
  { id: 'hr-payslip', label: 'Phiếu lương', href: hrPaths.payslip, screenId: 'hrPayslip' },
] as const;

/** Same HR screens, worded as the employee's own records for the "Của tôi" section. */
export const HR_SELF_NAV_ITEMS = [
  { id: 'hr-shifts', label: 'Lịch ca', href: hrPaths.shifts, screenId: 'hrShifts' },
  { id: 'hr-attendance', label: 'Chấm công', href: hrPaths.attendance, screenId: 'hrAttendance' },
  { id: 'hr-requests', label: 'Đơn từ', href: hrPaths.requests, screenId: 'hrRequests' },
  { id: 'hr-payslip', label: 'Phiếu lương', href: hrPaths.payslip, screenId: 'hrPayslip' },
] as const;

/** Counter tasks, each on its own URL (PDR-012 §5). */
export const POS_SUB_NAV_ITEMS = [
  { id: 'pos-sale', label: 'Bán hàng', href: posPaths.tab('sale'), screenId: 'posSale' },
  { id: 'pos-rental', label: 'Cho thuê', href: posPaths.tab('rental'), screenId: 'posRental' },
  { id: 'pos-rentals', label: 'Phiếu thuê (trả, gia hạn)', href: posPaths.tab('rentals'), screenId: 'posRentals' },
  { id: 'pos-buyback', label: 'Thu mua', href: posPaths.tab('buyback'), screenId: 'posBuyback' },
  { id: 'pos-cash', label: 'Két tiền', href: posPaths.cash, screenId: 'posShift' },
  { id: 'pos-history', label: 'Lịch sử giao dịch', href: posPaths.history, screenId: 'posHistory' },
  { id: 'pos-customer-display', label: 'Màn hình cho khách', href: posPaths.customerDisplay, screenId: 'posCustomerDisplay', external: true },
] as const;

export const DEFAULT_NAV_ITEMS = workspaceNavItems;

export type NavChild = {
  id: string;
  label: string;
  href: string;
  screenId: ScreenId;
  external?: boolean;
};

export type NavEntry = {
  item: WorkspaceItem;
  /** Role-specific label; falls back to the workspace label. */
  label?: string;
  children?: readonly NavChild[];
};

export type NavSection = {
  id: string;
  label?: string;
  entries: readonly NavEntry[];
};

/**
 * Task-based grouping of the existing workspaces (PDR-012 §5, spec A2.3). Visibility still comes from
 * screen permissions; only placement and wording differ by role. Staff see HR as their own records and
 * approvals as the requests they sent; Admin sees them as management work.
 */
export function navSectionsFor(role: AppRole | null): readonly NavSection[] {
  const isAdmin = role === 'ADMIN';
  const counter: NavSection[] = [
    { id: 'main', entries: [{ item: 'overview' }] },
    { id: 'counter', label: 'Quầy', entries: [{ item: 'pos', children: POS_SUB_NAV_ITEMS }] },
    { id: 'stock', label: 'Kho sách', entries: [{ item: 'inventory' }, { item: 'warehouse' }] },
    { id: 'customers', label: 'Khách hàng', entries: [{ item: 'customers' }] },
  ];
  if (isAdmin) {
    return [
      ...counter,
      {
        id: 'admin',
        label: 'Quản trị',
        entries: [
          { item: 'approvals', label: 'Việc cần duyệt' },
          { item: 'hr', label: 'Nhân sự & lương', children: HR_SUB_NAV_ITEMS },
          { item: 'reports' },
          { item: 'audit' },
          { item: 'settings' },
        ],
      },
    ];
  }
  return [
    ...counter,
    {
      id: 'mine',
      label: 'Của tôi',
      entries: [
        { item: 'hr', label: 'Ca làm & lương', children: HR_SELF_NAV_ITEMS },
        { item: 'approvals', label: 'Yêu cầu đã gửi' },
      ],
    },
    {
      id: 'reference',
      label: 'Tra cứu',
      entries: [{ item: 'reports' }, { item: 'audit' }, { item: 'settings', label: 'Chính sách cửa hàng' }],
    },
  ];
}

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

/** Sections with at least one readable entry; entries and children filtered by screen access. */
export function visibleNavSectionsFor(
  roleCode: string | null | undefined,
  permissionCodes = new Set<string>(),
  permissionStatus: 'loading' | 'ready' | 'error' = 'loading',
): NavSection[] {
  const role = getRole(roleCode);
  return navSectionsFor(role)
    .map((section) => ({
      ...section,
      entries: section.entries
        .filter((entry) => hasReadableScreen(workspaceScreenIds[entry.item], role, permissionCodes, permissionStatus))
        .map((entry) => ({
          ...entry,
          children: entry.children?.filter((child) => hasReadableScreen([child.screenId], role, permissionCodes, permissionStatus)),
        })),
    }))
    .filter((section) => section.entries.length > 0);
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
