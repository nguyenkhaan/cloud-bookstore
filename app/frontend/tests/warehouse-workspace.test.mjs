import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { baselineGrants } from './support/baseline-grants.mjs'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readSource = (...parts) => readFileSync(path.join(frontendRoot, 'src', ...parts), 'utf8')

let server
let warehouseTabs
let policy

before(async () => {
  server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true },
  })
  warehouseTabs = await server.ssrLoadModule('/src/features/catalog/warehouse-tabs.ts')
  policy = await server.ssrLoadModule('/src/routes/screen-access.policy.ts')
})

after(async () => {
  await server?.close()
})

test('warehouse sub-tabs are visible to Admin and Inventory Manager and hidden from Cashier', () => {
  const expectedIds = [
    'suppliers',
    'stock-receipts',
    'stock-out',
    'inventory-check',
    'stock-alerts',
  ]

  assert.deepEqual(
    warehouseTabs.getVisibleWarehouseTabs('ADMIN', baselineGrants(policy, 'ADMIN')).map((tab) => tab.id),
    expectedIds,
  )
  assert.deepEqual(
    warehouseTabs.getVisibleWarehouseTabs('INVENTORY_MANAGER', baselineGrants(policy, 'INVENTORY_MANAGER')).map((tab) => tab.id),
    expectedIds,
  )
  assert.deepEqual(
    warehouseTabs.getVisibleWarehouseTabs('CASHIER', baselineGrants(policy, 'CASHIER')).map((tab) => tab.id),
    [],
  )
})

test('WarehouseWorkspace renders one flat header tab bar and passes roleCode to sidebar navigation', () => {
  const workspace = readSource('features', 'catalog', 'components', 'WarehouseWorkspace.tsx')

  assert.match(workspace, /getVisibleWarehouseTabs\(/)
  assert.match(workspace, /pageHeaderContent=\{/)
  assert.match(workspace, /border-b-2/)
  assert.doesNotMatch(workspace, /pageHeaderContent\?:\s*ReactNode/)
  assert.doesNotMatch(workspace, /bg-indigo-600 text-white/)
  assert.match(workspace, /workspacePathFor\(item,\s*roleCode,\s*permissions\.permissionCodes,\s*permissionStatus\)/)
})

test('warehouse pages gate each write action by its backend permission code', () => {
  const suppliers = readSource('features', 'catalog', 'pages', 'SuppliersPage.tsx')
  const stockReceipts = readSource('features', 'catalog', 'pages', 'StockReceiptsPage.tsx')
  const stockOut = readSource('features', 'catalog', 'pages', 'StockOutPage.tsx')

  assert.match(suppliers, /can\(['"]Suppliers\.CreateSupplier['"]\)/)
  assert.match(suppliers, /can\(['"]Suppliers\.DeleteSupplier['"]\)/)
  assert.match(stockReceipts, /can\(['"]StockReceipts\.ActivateReceiptCopies['"]\)/)
  assert.doesNotMatch(stockReceipts, /pageHeaderContent=/)
  assert.match(stockOut, /can\(['"]StockOut\.ConfirmStockOut['"]\)/)
  for (const content of [suppliers, stockReceipts, stockOut]) assert.doesNotMatch(content, /useScreenAccess\(/)
})
