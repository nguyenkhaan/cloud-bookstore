import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readSource = (...parts) => readFileSync(path.join(frontendRoot, 'src', ...parts), 'utf8')

let server
let warehouseTabs

before(async () => {
  server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true },
  })
  warehouseTabs = await server.ssrLoadModule('/src/features/catalog/warehouse-tabs.ts')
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
    warehouseTabs.getVisibleWarehouseTabs('ADMIN').map((tab) => tab.id),
    expectedIds,
  )
  assert.deepEqual(
    warehouseTabs.getVisibleWarehouseTabs('INVENTORY_MANAGER').map((tab) => tab.id),
    expectedIds,
  )
  assert.deepEqual(
    warehouseTabs.getVisibleWarehouseTabs('CASHIER').map((tab) => tab.id),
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
  assert.match(workspace, /workspacePathFor\(item,\s*roleCode\)/)
})

test('warehouse pages gate write actions via useScreenAccess without nonexistent Suppliers.* permission codes', () => {
  const suppliers = readSource('features', 'catalog', 'pages', 'SuppliersPage.tsx')
  const stockReceipts = readSource('features', 'catalog', 'pages', 'StockReceiptsPage.tsx')
  const stockOut = readSource('features', 'catalog', 'pages', 'StockOutPage.tsx')

  assert.match(suppliers, /useScreenAccess\(['"]suppliers['"]\)/)
  assert.doesNotMatch(suppliers, /can\(['"]Suppliers\./)
  assert.match(stockReceipts, /useScreenAccess\(['"]stockReceipts['"]\)/)
  assert.doesNotMatch(stockReceipts, /pageHeaderContent=/)
  assert.match(stockOut, /useScreenAccess\(['"]stockOut['"]\)/)
})
