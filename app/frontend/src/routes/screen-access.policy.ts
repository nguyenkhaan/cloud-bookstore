import type { AppRole } from '@/features/auth/role'

export type AccessLevel = 'N' | 'R' | 'U'
export type DataScope = 'SELF' | 'OWN_REQUESTS' | 'WAREHOUSE' | 'TRANSACTION_CONTEXT' | 'ALL'
export type PermissionStatus = 'loading' | 'ready' | 'error'

type RoleAccessMap = Record<AppRole, AccessLevel>

/**
 * `access` is the product default for each role and mirrors the backend RBAC defaults.
 * It is only used before `GET /settings/my-permissions` has loaded (capped to read-only).
 * Screens in `api` mode are resolved from the server grants (`readPermissions` /
 * `updatePermissions`); screens with `children` are resolved from their children.
 */
export type ScreenPolicy = {
  path: string
  access: RoleAccessMap
  navId?: string
  children?: readonly string[]
  readPermissions?: readonly string[]
  updatePermissions?: readonly string[]
  protectedRoles?: readonly AppRole[]
  permissionMode: 'static' | 'api'
  dataScope?: DataScope
}

const access = (cashier: AccessLevel, admin: AccessLevel, inventory: AccessLevel): RoleAccessMap => ({
  CASHIER: cashier,
  ADMIN: admin,
  INVENTORY_MANAGER: inventory,
})

const policy = (
  path: string,
  screenAccess: RoleAccessMap,
  options: Omit<ScreenPolicy, 'path' | 'access' | 'permissionMode'> & {
    permissionMode?: ScreenPolicy['permissionMode']
  } = {},
): ScreenPolicy => ({
  path,
  access: screenAccess,
  ...options,
  permissionMode: options.permissionMode ?? 'static',
})

/** A screen whose read/update rights come from the server permission codes. */
const apiPolicy = (
  path: string,
  screenAccess: RoleAccessMap,
  readPermissions: readonly string[],
  updatePermissions: readonly string[] = [],
  options: Omit<ScreenPolicy, 'path' | 'access' | 'permissionMode' | 'readPermissions' | 'updatePermissions'> = {},
): ScreenPolicy => policy(path, screenAccess, { ...options, permissionMode: 'api', readPermissions, updatePermissions })

export const SCREEN_POLICIES = {
  login: policy('/login', access('N', 'N', 'N')),
  register: policy('/register', access('N', 'N', 'N')),
  verifyRegister: policy('/verify-register', access('N', 'N', 'N')),
  forgotPassword: policy('/forgot-password', access('N', 'N', 'N')),
  resetPassword: policy('/reset-password', access('N', 'N', 'N')),
  changePassword: policy('/change-password', access('U', 'U', 'U')),
  profile: policy('/profile', access('U', 'U', 'U'), { dataScope: 'SELF' }),
  dashboard: apiPolicy('/dashboard', access('R', 'R', 'R'), ['Reports.GetOverview'], [], { navId: 'overview' }),

  pos: policy('/pos', access('U', 'U', 'U'), {
    navId: 'pos',
    children: ['posSale', 'posRental', 'posRentals', 'posBuyback', 'posShift', 'posHistory'],
  }),
  posSale: apiPolicy('/pos/sale', access('U', 'U', 'N'), ['Sales.CreateSale'], ['Sales.CompleteSale'], {
    navId: 'pos.sale', dataScope: 'TRANSACTION_CONTEXT',
  }),
  posRental: apiPolicy('/pos/rental', access('U', 'U', 'N'), ['Rentals.CreateRental'], ['Rentals.CompleteRental'], {
    navId: 'pos.rental', dataScope: 'TRANSACTION_CONTEXT',
  }),
  posRentals: policy('/pos/rentals', access('U', 'U', 'N'), {
    navId: 'pos.rentals',
    children: ['posReturn', 'posRenewal'],
  }),
  posRenewal: apiPolicy('/pos/rentals', access('U', 'U', 'N'), ['Rentals.GetRentals'], ['Rentals.ExtendRental'], {
    navId: 'pos.renewal', dataScope: 'TRANSACTION_CONTEXT',
  }),
  posReturn: apiPolicy('/pos/rentals', access('U', 'U', 'N'), ['Rentals.GetRentals'], ['Rentals.SettleReturn'], {
    navId: 'pos.return', dataScope: 'TRANSACTION_CONTEXT',
  }),
  posBuyback: apiPolicy('/pos/buyback', access('U', 'U', 'U'), ['CustomerBuybacks.CreateBuyback'], ['CustomerBuybacks.CompleteBuyback'], {
    navId: 'pos.buyback', dataScope: 'TRANSACTION_CONTEXT',
  }),
  posCustomerDisplay: apiPolicy('/pos/customer-display', access('R', 'R', 'N'), ['Payments.GetPayment'], [], {
    navId: 'pos.customer-display',
  }),
  posShift: apiPolicy('/pos/cash', access('U', 'U', 'N'), ['CashSessions.GetCurrent'], ['CashSessions.Open', 'CashSessions.Close'], {
    navId: 'pos.shift', dataScope: 'SELF',
  }),

  posHistory: apiPolicy('/pos/history', access('R', 'R', 'N'), ['Sales.GetSales', 'Payments.GetPayments'], [], {
    navId: 'pos.history', dataScope: 'TRANSACTION_CONTEXT',
  }),

  customers: apiPolicy('/customers', access('U', 'U', 'U'), ['Customers.GetCustomers'], [
    'Customers.CreateCustomer', 'Customers.UpdateCustomer', 'Customers.DeleteCustomer',
  ], { navId: 'customers' }),
  customerDetail: apiPolicy('/customers/:id', access('U', 'U', 'U'), ['Customers.GetCustomerById'], [
    'Customers.UpdateCustomer',
  ]),

  hr: policy('/hr', access('R', 'R', 'R'), {
    navId: 'hr',
    children: [
      'hrEmployees',
      'hrShifts',
      'hrAttendance',
      'hrRequests',
      'hrPayroll',
      'hrPayslip',
    ],
  }),
  hrEmployees: apiPolicy('/hr/employees', access('N', 'U', 'N'), ['Employees.List'], [
    'Employees.Create',
    'Employees.Update',
    'Employees.Unlock',
    'Employees.ChangeRole',
    'Employees.ResendSetupEmail',
  ], { navId: 'hr.employees', protectedRoles: ['ADMIN'] }),
  hrEmployeeDetail: apiPolicy('/hr/employees/:id', access('N', 'U', 'N'), ['Employees.Get'], [
    'Employees.Update', 'Employees.Unlock', 'Employees.ChangeRole',
  ], { navId: 'hr.employee-detail', protectedRoles: ['ADMIN'] }),
  hrShifts: apiPolicy('/hr/shifts', access('R', 'U', 'R'), ['HrShifts.List'], ['HrShifts.Create', 'HrShifts.Delete'], {
    navId: 'hr.shifts',
  }),
  hrAttendance: apiPolicy('/hr/attendance', access('R', 'U', 'R'), ['HrAttendance.List'], [], {
    navId: 'hr.attendance',
    dataScope: 'SELF',
  }),
  hrPersonalAttendance: policy('/hr/attendance/personal', access('N', 'N', 'N'), {
    dataScope: 'SELF',
  }),
  hrRequests: apiPolicy('/hr/requests', access('U', 'U', 'U'), ['HrRequests.List'], ['HrRequests.Create', 'HrRequests.Cancel'], {
    navId: 'hr.requests',
    dataScope: 'OWN_REQUESTS',
  }),
  hrPayroll: apiPolicy('/hr/payroll', access('N', 'U', 'N'), ['HrPayroll.ListPeriods', 'HrPayroll.GetPeriod'], [
    'HrPayroll.Initialize', 'HrPayroll.Approve', 'HrPayroll.Payout',
  ], { navId: 'hr.payroll', protectedRoles: ['ADMIN'] }),
  hrPayrollAdjustment: apiPolicy('/hr/payroll/adjustments/new', access('N', 'U', 'N'), ['HrPayroll.ListAdjustments'], [
    'HrPayroll.CreateAdjustment',
  ], { navId: 'hr.payroll-adjustment', protectedRoles: ['ADMIN'] }),
  hrPayslip: apiPolicy('/hr/payslip', access('R', 'R', 'R'), ['HrPayslips.GetMyPayslip'], ['HrPayslips.CreateDispute'], {
    navId: 'hr.payslip',
    dataScope: 'SELF',
  }),
  hrEmployeePayslip: apiPolicy('/hr/payslip/:employeeId', access('N', 'U', 'N'), ['HrPayslips.GetEmployeePayslip'], [], {
    navId: 'hr.employee-payslip',
    protectedRoles: ['ADMIN'],
  }),

  approvals: policy('/approvals', access('U', 'U', 'U'), {
    navId: 'approvals',
    children: ['approvalsInbox', 'approvalsRequests', 'approvalsInventoryAdjustment', 'approvalsCashSessions'],
    dataScope: 'OWN_REQUESTS',
  }),
  approvalsInbox: apiPolicy('/approvals', access('N', 'R', 'N'), ['ApprovalsInbox.GetInbox'], [], {
    navId: 'approvals.inbox', protectedRoles: ['ADMIN'],
  }),
  approvalsRequests: apiPolicy('/approvals', access('U', 'U', 'U'), [
    'BuybackApprovals.GetRequests', 'DamagePenaltyApprovals.GetRequests', 'DisposalReversalApprovals.GetRequests',
  ], [
    'BuybackApprovals.Create', 'DamagePenaltyApprovals.Create', 'DisposalReversalApprovals.Create',
    'BuybackApprovals.UpdateStatus', 'DamagePenaltyApprovals.UpdateStatus', 'DisposalReversalApprovals.UpdateStatus',
  ], { navId: 'approvals.requests' }),
  approvalsCashSessions: apiPolicy('/approvals', access('U', 'U', 'N'), ['CashSessions.ListAdjustments', 'CashSessions.List'], [
    'CashSessions.CreateAdjustment', 'CashSessions.DecideAdjustment', 'CashSessions.DecideVariance',
  ], { navId: 'approvals.cash-sessions' }),
  approvalsInventoryAdjustment: apiPolicy('/approvals', access('N', 'U', 'U'), ['InventoryAdjustmentRequests.GetRequests'], [
    'InventoryAdjustmentRequests.CreateRequest', 'InventoryAdjustmentRequests.UpdateRequestStatus',
  ], { navId: 'approvals.inventory-adjustment', dataScope: 'OWN_REQUESTS' }),

  audit: apiPolicy('/audit', access('N', 'R', 'R'), ['AuditLog.Search'], [], { navId: 'audit', dataScope: 'WAREHOUSE' }),
  auditCopyLifecycle: apiPolicy('/audit/copy-lifecycle', access('N', 'R', 'R'), ['BookCopies.GetBookCopyByBarcode'], [], {
    dataScope: 'WAREHOUSE',
  }),

  reports: policy('/reports', access('N', 'R', 'N'), {
    navId: 'reports',
    children: ['reportsRevenueExpense', 'reportsDepositReconciliation', 'reportsTaxDeclaration', 'reportsSales', 'reportsRentals', 'reportsInventory', 'reportsStaffCash'],
    protectedRoles: ['ADMIN'],
  }),
  reportsSales: apiPolicy('/reports/sales', access('N', 'R', 'N'), ['Reports.GetSalesReport'], [], { protectedRoles: ['ADMIN'] }),
  reportsRentals: apiPolicy('/reports/rentals', access('N', 'R', 'N'), ['Reports.GetRentalsReport'], [], { protectedRoles: ['ADMIN'] }),
  reportsInventory: apiPolicy('/reports/inventory', access('N', 'R', 'N'), ['Reports.GetInventoryReport'], [], { protectedRoles: ['ADMIN'] }),
  reportsStaffCash: apiPolicy('/reports/staff-cash', access('N', 'R', 'N'), ['Reports.GetStaffCashReport'], [], { protectedRoles: ['ADMIN'] }),
  reportsRevenueExpense: apiPolicy('/reports/revenue-expense', access('N', 'R', 'N'), ['Reports.GetRevenueExpense'], [], {
    protectedRoles: ['ADMIN'],
  }),
  reportsDepositReconciliation: apiPolicy('/reports/deposit-reconciliation', access('N', 'R', 'N'), ['Reports.GetDepositReconciliation'], [], {
    protectedRoles: ['ADMIN'],
  }),
  reportsTaxDeclaration: apiPolicy('/reports/tax-declaration', access('N', 'R', 'N'), ['Reports.GetTaxDeclaration'], [], {
    protectedRoles: ['ADMIN'],
  }),

  settings: policy('/settings', access('R', 'U', 'R'), {
    navId: 'settings',
    children: ['settingsRental', 'settingsTiers', 'settingsBuyback', 'settingsRbac', 'settingsIntegrations'],
  }),
  settingsRental: apiPolicy('/settings/rental', access('R', 'U', 'R'), ['Settings.GetRentalPolicy'], ['Settings.UpdateRentalPolicy'], {
    navId: 'settings.rental',
  }),
  settingsTiers: apiPolicy('/settings/tiers', access('R', 'U', 'R'), ['Settings.GetMembershipPolicy'], ['Settings.UpdateMembershipPolicy'], {
    navId: 'settings.tiers',
  }),
  settingsBuyback: apiPolicy('/settings/buyback', access('R', 'U', 'R'), ['Settings.GetBuybackPolicy'], ['Settings.UpdateBuybackPolicy'], {
    navId: 'settings.buyback',
  }),
  settingsRbac: apiPolicy('/settings/rbac', access('N', 'U', 'N'), ['Settings.GetRbacMatrix'], ['Settings.UpdateRbacMatrix'], {
    navId: 'settings.rbac',
    protectedRoles: ['ADMIN'],
  }),
  settingsIntegrations: apiPolicy('/settings/integrations', access('N', 'U', 'N'), ['Settings.GetIntegrations'], ['Settings.UpdateIntegrations'], {
    navId: 'settings.integrations',
    protectedRoles: ['ADMIN'],
  }),

  bookSeries: policy('/book-series', access('N', 'N', 'N')),

  catalogCategories: apiPolicy('/catalog/categories', access('R', 'U', 'U'), ['Categories.GetCategories'], [
    'Categories.CreateCategory', 'Categories.UpdateCategory', 'Categories.UpdateCategoryStatus', 'Categories.DeleteCategory',
  ], { navId: 'inventory.categories' }),
  catalogSeries: apiPolicy('/catalog/series', access('R', 'U', 'U'), ['BookSeries.GetBookSeries'], [
    'BookSeries.CreateBookSeries', 'BookSeries.UpdateBookSeries', 'BookSeries.UpdateBookSeriesStatus', 'BookSeries.DeleteBookSeries',
  ], { navId: 'inventory.series' }),
  catalogTitles: apiPolicy('/catalog/titles', access('R', 'U', 'U'), ['BookTitles.GetTitles'], [
    'BookTitles.CreateTitle', 'BookTitles.UpdateTitle', 'BookTitles.DeleteTitle',
  ], { navId: 'inventory.titles' }),
  catalogTitleDetail: apiPolicy('/catalog/titles/:titleId', access('R', 'U', 'U'), ['BookTitles.GetTitleById'], [
    'BookTitles.UpdateTitle', 'Editions.CreateEdition',
  ]),
  catalogEditionDetail: apiPolicy('/catalog/editions/:editionId', access('R', 'U', 'U'), ['Editions.GetEditionById'], [
    'Editions.UpdateEdition', 'Editions.UpdateEditionStatus', 'Editions.DeleteEdition', 'BookCopies.CreateBookCopy',
  ]),
  catalogCopyDetail: apiPolicy('/catalog/copies/:copyId', access('R', 'U', 'U'), ['BookCopies.GetBookCopyById'], [
    'BookCopies.UpdateBookCopy', 'BookCopies.UpdateBookCopyStatus', 'BookCopies.UpdateBookCopyShelf',
    'BookCopies.CreateBookCopyLabel', 'BookCopies.DeleteBookCopy',
  ]),
  suppliers: apiPolicy('/suppliers', access('N', 'U', 'U'), ['Suppliers.GetSuppliers'], [
    'Suppliers.CreateSupplier', 'Suppliers.UpdateSupplier', 'Suppliers.UpdateSupplierStatus', 'Suppliers.DeleteSupplier',
  ], { navId: 'warehouse.suppliers' }),
  stockReceipts: apiPolicy('/stock-receipts', access('N', 'U', 'U'), ['StockReceipts.GetStockReceipts'], [
    'StockReceipts.CreateStockReceipt', 'StockReceipts.UpdateStockReceipt', 'StockReceipts.CompleteStockReceipt',
    'StockReceipts.ActivateReceiptCopies', 'StockReceipts.CancelStockReceipt',
  ], { navId: 'warehouse.stock-receipts' }),
  stockOut: apiPolicy('/stock-out', access('N', 'U', 'U'), ['StockOut.GetStockOuts'], [
    'StockOut.CreateStockOut', 'StockOut.ConfirmStockOut',
  ], { navId: 'warehouse.stock-out' }),
  inventoryCheck: apiPolicy('/inventory-check', access('N', 'U', 'U'), [
    'InventoryAdjustmentRequests.GetRequests', 'InventoryCounts.GetCounts', 'InventoryCounts.GetCountById',
  ], [
    'InventoryAdjustmentRequests.CreateRequest', 'InventoryAdjustmentRequests.UpdateRequestStatus',
    'InventoryCounts.CreateCount', 'InventoryCounts.ScanCopy', 'InventoryCounts.CloseCount', 'InventoryCounts.CancelCount',
  ], { navId: 'warehouse.inventory-check' }),
  stockAlerts: apiPolicy('/stock-alerts', access('N', 'U', 'U'), ['Editions.GetStockAlerts'], ['Editions.UpdateEditionThresholds'], {
    navId: 'warehouse.stock-alerts',
  }),
} as const satisfies Record<string, ScreenPolicy>

export type ScreenId = keyof typeof SCREEN_POLICIES

function isRole(value: AppRole | null): value is AppRole {
  return value === 'ADMIN' || value === 'CASHIER' || value === 'INVENTORY_MANAGER'
}

function maxAccess(levels: readonly AccessLevel[]): AccessLevel {
  if (levels.includes('U')) return 'U'
  if (levels.includes('R')) return 'R'
  return 'N'
}

/** Product default for a role, used before server grants are known. */
export function getBaselineAccess(screenId: ScreenId | string, role: AppRole | null): AccessLevel {
  if (!isRole(role)) return 'N'
  const screenPolicy = SCREEN_POLICIES[screenId as ScreenId]
  return screenPolicy?.access[role] ?? 'N'
}

export function canReadAccess(level: AccessLevel): boolean {
  return level !== 'N'
}

export function canUpdateAccess(level: AccessLevel): boolean {
  return level === 'U'
}

export function getReadableChildIds(parentId: ScreenId | string, role: AppRole): ScreenId[] {
  const children = SCREEN_POLICIES[parentId as ScreenId]?.children ?? []
  return children.filter((childId): childId is ScreenId => canReadAccess(getBaselineAccess(childId, role)))
}

/** Product default including parent aggregation; does not consult server grants. */
export function getEffectiveAccess(screenId: ScreenId | string, role: AppRole | null): AccessLevel {
  const directAccess = getBaselineAccess(screenId, role)
  if (directAccess !== 'N') return directAccess
  if (!isRole(role)) return 'N'

  return maxAccess(getReadableChildIds(screenId, role).map((childId) => getBaselineAccess(childId, role)))
}

function hasPermission(permissionCodes: ReadonlySet<string>, permissions?: readonly string[]): boolean {
  return (permissions ?? []).some((code) => permissionCodes.has(code))
}

/**
 * Access the signed-in user really has. Parent screens aggregate their children; `api` screens
 * follow the server grants once loaded, so the UI never shows a screen or action the backend
 * would reject with 403. While grants are loading or failed, the product default is shown read-only.
 */
export function resolveEffectiveScreenAccess(
  screenId: ScreenId | string,
  role: AppRole | null,
  permissionCodes: ReadonlySet<string>,
  permissionStatus: PermissionStatus,
): AccessLevel {
  if (!isRole(role)) return 'N'
  const screenPolicy: ScreenPolicy | undefined = SCREEN_POLICIES[screenId as ScreenId]
  if (!screenPolicy) return 'N'
  // Admin-only grants are locked server-side (RBAC `AdminOnly`), so never open them to other roles.
  if (screenPolicy.protectedRoles && !screenPolicy.protectedRoles.includes(role)) return 'N'

  if (screenPolicy.children?.length) {
    return maxAccess(screenPolicy.children.map((childId) =>
      resolveEffectiveScreenAccess(childId, role, permissionCodes, permissionStatus)))
  }

  if (screenPolicy.permissionMode === 'static') return getBaselineAccess(screenId, role)

  if (permissionStatus !== 'ready') {
    const baseline = getBaselineAccess(screenId, role)
    return baseline === 'U' ? 'R' : baseline
  }

  if (!hasPermission(permissionCodes, screenPolicy.readPermissions)) return 'N'
  return hasPermission(permissionCodes, screenPolicy.updatePermissions) ? 'U' : 'R'
}
