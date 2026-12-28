import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readSource = (...parts) => readFileSync(path.join(frontendRoot, 'src', ...parts), 'utf8')

let server
let catalogService

before(async () => {
  server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true },
  })
  catalogService = await server.ssrLoadModule('/src/features/catalog/catalog.service.ts')
})

after(async () => {
  await server?.close()
})

test('catalog service exposes paged supplier helper alongside listSuppliers', () => {
  assert.equal(typeof catalogService.listSuppliersPage, 'function')
  assert.equal(typeof catalogService.normalizePagedResult, 'function')

  const normalized = catalogService.normalizePagedResult(
    { items: [{ id: 's-1' }], totalCount: 25, page: 2, pageSize: 10 },
    2,
    10,
  )
  assert.equal(normalized.items.length, 1)
  assert.equal(normalized.totalCount, 25)
  assert.equal(normalized.page, 2)
  assert.equal(normalized.pageSize, 10)
  assert.equal(normalized.totalPages, 3)
  assert.equal(normalized.hasPreviousPage, true)
  assert.equal(normalized.hasNextPage, true)

  const arrayFallback = catalogService.normalizePagedResult([{ id: 's-1' }, { id: 's-2' }], 1, 10)
  assert.equal(arrayFallback.totalCount, 2)
  assert.equal(arrayFallback.totalPages, 1)
  assert.equal(arrayFallback.hasPreviousPage, false)
  assert.equal(arrayFallback.hasNextPage, false)
})

test('SuppliersPage uses paged supplier query and renders real pagination controls', () => {
  const page = readSource('features', 'catalog', 'pages', 'SuppliersPage.tsx')
  const tableCard = readSource('features', 'catalog', 'components', 'suppliers', 'SuppliersTableCard.tsx')

  assert.match(page, /useSuppliersPageQuery\(/)
  assert.match(page, /pageSize:\s*SUPPLIER_PAGE_SIZE/)
  assert.match(page, /setPage\(1\)/)
  assert.match(tableCard, /Trang trước/)
  assert.match(tableCard, /Trang sau/)
})

test('StockReceiptsPage reads supplierId query param to filter receipts and preselect supplier', () => {
  const page = readSource('features', 'catalog', 'pages', 'StockReceiptsPage.tsx')
  const workflow = readSource('features', 'catalog', 'components', 'stock-receipts', 'useStockReceiptWorkflow.ts')
  const supplierCard = readSource('features', 'catalog', 'components', 'stock-receipts', 'StockReceiptSupplierCard.tsx')

  assert.match(page, /useSearchParams/)
  assert.match(page, /searchParams\.get\(['"]supplierId['"]\)/)
  assert.match(workflow, /useStockReceiptsQuery\(\{[\s\S]*supplierId:/)
  assert.match(supplierCard, /Bỏ lọc/)
})
