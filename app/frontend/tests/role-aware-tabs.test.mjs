import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'
import { baselineGrants } from './support/baseline-grants.mjs'

let server
let posFixture
let approvalTabs
let settingsTabs
let catalogWorkspace
let policy

before(async () => {
  server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true },
  })
  posFixture = await server.ssrLoadModule('/src/features/pos/pos-tabs.ts')
  approvalTabs = await server.ssrLoadModule('/src/features/approvals/approvals-tabs.ts')
  settingsTabs = await server.ssrLoadModule('/src/features/settings/settings-tabs.ts')
  catalogWorkspace = await server.ssrLoadModule('/src/features/catalog/catalog-tabs.ts')
  policy = await server.ssrLoadModule('/src/routes/screen-access.policy.ts')
})

after(async () => {
  await server?.close()
})

const grants = (role) => baselineGrants(policy, role)
const without = (role, ...codes) => {
  const set = grants(role)
  for (const code of codes) set.delete(code)
  return set
}

test('POS child policy selects the first allowed tab and hides forbidden tabs', () => {
  assert.deepEqual(posFixture.getVisiblePosTabs('ADMIN', grants('ADMIN')).map((tab) => tab.id), ['sale', 'rental', 'renewal', 'return', 'buyback'])
  assert.deepEqual(posFixture.getVisiblePosTabs('CASHIER', grants('CASHIER')).map((tab) => tab.id), ['sale', 'rental', 'renewal', 'return', 'buyback'])
  assert.deepEqual(posFixture.getVisiblePosTabs('INVENTORY_MANAGER', grants('INVENTORY_MANAGER')).map((tab) => tab.id), ['buyback'])
})

test('POS tabs follow server grants: a revoked permission hides its tab', () => {
  assert.deepEqual(
    posFixture.getVisiblePosTabs('CASHIER', without('CASHIER', 'Sales.CreateSale')).map((tab) => tab.id),
    ['rental', 'renewal', 'return', 'buyback'],
  )
  assert.deepEqual(posFixture.getVisiblePosTabs('ADMIN', new Set(), 'ready'), [])
})

test('Approvals hides inventory adjustment from Employee but keeps it for Admin and Inventory', () => {
  assert.deepEqual(approvalTabs.getVisibleApprovalTabs('CASHIER', grants('CASHIER')).map((tab) => tab.key), ['old-book-price', 'damage-penalty', 'disposal-reversal', 'cash-sessions'])
  assert.equal(approvalTabs.getVisibleApprovalTabs('INVENTORY_MANAGER', grants('INVENTORY_MANAGER')).some((tab) => tab.key === 'inventory-adjustment'), true)
  assert.equal(approvalTabs.getVisibleApprovalTabs('ADMIN', grants('ADMIN')).some((tab) => tab.key === 'inventory-adjustment'), true)
})

test('Settings child policy exposes Rental, Membership and Buyback read-only to non-Admin roles', () => {
  assert.deepEqual(settingsTabs.getVisibleSettingsTabs('CASHIER', grants('CASHIER')).map((tab) => tab.key), ['rental', 'tiers', 'buyback'])
  assert.deepEqual(settingsTabs.getVisibleSettingsTabs('INVENTORY_MANAGER', grants('INVENTORY_MANAGER')).map((tab) => tab.key), ['rental', 'tiers', 'buyback'])
  assert.deepEqual(settingsTabs.getVisibleSettingsTabs('ADMIN', grants('ADMIN')).map((tab) => tab.key), ['rental', 'tiers', 'buyback', 'rbac', 'integrations'])
})

test('Catalog hides each tab whose read permission is unavailable', () => {
  assert.deepEqual(
    catalogWorkspace.getVisibleCatalogTabs('ADMIN', grants('ADMIN'), 'ready').map((tab) => tab.id),
    ['categories', 'series', 'titles'],
  )
  assert.deepEqual(
    catalogWorkspace.getVisibleCatalogTabs('ADMIN', without('ADMIN', 'BookTitles.GetTitles'), 'ready').map((tab) => tab.id),
    ['categories', 'series'],
  )
  assert.deepEqual(
    catalogWorkspace.getVisibleCatalogTabs('ADMIN', new Set(['BookTitles.GetTitles']), 'ready').map((tab) => tab.id),
    ['titles'],
  )
})

test('forbidden child queries are disabled before the inventory tab can render', () => {
  const hookSource = readFileSync(new URL('../src/features/approvals/approvals.hook.ts', import.meta.url), 'utf8')
  const pageSource = readFileSync(new URL('../src/features/approvals/pages/ApprovalsPage.tsx', import.meta.url), 'utf8')
  assert.match(hookSource, /useApprovalsQuery\(query: InventoryAdjustmentQuery, enabled = true\)/)
  assert.match(hookSource, /useApprovalsStatsQuery\(enabled = true\)/)
  assert.match(pageSource, /useApprovalsQuery\(queryParams, canReadInventoryAdjustment\)/)
  assert.match(pageSource, /useApprovalsStatsQuery\(canReadInventoryAdjustment\)/)
  assert.match(pageSource, /useApprovalsOverviewStatsQuery\(visibleTabs\.length > 0\)/)
})
