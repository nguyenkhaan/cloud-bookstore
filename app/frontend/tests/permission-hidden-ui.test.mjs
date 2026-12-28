import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
let server
let workspace

before(async () => {
  server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  workspace = await server.ssrLoadModule('/src/features/workspace/workspace.route.ts')
})
after(async () => { await server?.close() })

test('a workspace opens on the first screen the user can read, never on a forbidden default', () => {
  const alertsOnly = new Set(['Editions.GetStockAlerts'])
  assert.equal(workspace.workspacePathFor('warehouse', 'CASHIER', alertsOnly, 'ready'), '/stock-alerts')
  assert.equal(workspace.readableSiblingPathFor('suppliers', 'CASHIER', alertsOnly, 'ready'), '/stock-alerts')
  assert.equal(workspace.workspacePathFor('warehouse', 'CASHIER', new Set(), 'ready'), undefined)
  assert.equal(workspace.readableSiblingPathFor('suppliers', 'CASHIER', new Set(), 'ready'), undefined)
  const full = new Set(['Suppliers.GetSuppliers', 'Editions.GetStockAlerts'])
  assert.equal(workspace.workspacePathFor('warehouse', 'INVENTORY_MANAGER', full, 'ready'), '/suppliers')
  assert.equal(workspace.getFirstAllowedWorkspacePath('INVENTORY_MANAGER', full, 'ready'), '/suppliers')
})

test('actions the user has no grant for are not rendered (not merely disabled)', () => {
  const supplierProfile = read('features/catalog/components/suppliers/SupplierProfileCard.tsx')
  assert.match(supplierProfile, /\{canUpdateStatus && \(/)
  assert.match(supplierProfile, /\{canViewReceipts && \(/)
  const alerts = read('features/catalog/pages/StockAlertsPage.tsx')
  assert.match(alerts, /action=\{canCreateReceipt \?/)
  assert.match(alerts, /onCreateRestockReceipt=\{canCreateReceipt \?/)
  assert.match(read('features/catalog/components/stock-receipts/StockReceiptPricingCard.tsx'), /\{canActivate && \(/)
  assert.match(read('features/catalog/pages/CategoryTreePage.tsx'), /\{canUpdateStatus && \(/)
  assert.match(read('features/settings/components/RentalPolicySettings.tsx'), /\{canEdit && \(/)
  assert.match(read('features/settings/components/MembershipTierSettings.tsx'), /\{canEdit && \(/)
  const attendance = read('features/hr/components/IntegratedAttendanceWorkspace.tsx')
  assert.doesNotMatch(attendance, /Bạn chưa có quyền (chấm công|xem bảng chấm công)/)
  assert.match(attendance, /\{\(attendance\.allowed \|\| attendance\.resolving\) && <Card title="Bảng chấm công tổng thể">/)
})
