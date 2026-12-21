import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readSource = (...parts) => readFileSync(path.join(frontendRoot, 'src', ...parts), 'utf8')

let server
let utils

before(async () => {
  server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true },
  })
  utils = await server.ssrLoadModule('/src/features/catalog/components/stock-alerts/stock-alerts.utils.ts')
})

after(async () => {
  await server?.close()
})

test('paginateAlertItems slices items and clamps out-of-range pages cleanly', () => {
  const items = Array.from({ length: 23 }, (_, idx) => ({ id: `ed-${idx + 1}` }))

  const page1 = utils.paginateAlertItems(items, 1, 10)
  assert.equal(page1.pageItems.length, 10)
  assert.equal(page1.currentPage, 1)
  assert.equal(page1.totalPages, 3)

  const page3 = utils.paginateAlertItems(items, 3, 10)
  assert.equal(page3.pageItems.length, 3)
  assert.equal(page3.currentPage, 3)

  const clamped = utils.paginateAlertItems(items, 9, 10)
  assert.equal(clamped.currentPage, 3)
  assert.equal(clamped.pageItems.length, 3)

  const empty = utils.paginateAlertItems([], 2, 10)
  assert.equal(empty.currentPage, 1)
  assert.equal(empty.totalPages, 1)
  assert.equal(empty.pageItems.length, 0)
})

test('buildRestockReceiptPath passes editionId, suggested quantity, and optional supplierId', () => {
  const withSupplier = utils.buildRestockReceiptPath({
    editionId: 'ed-1',
    suggestedRestockCount: 7,
    preferredSupplierId: 'sup-9',
  })
  assert.equal(withSupplier, '/stock-receipts?editionId=ed-1&quantity=7&supplierId=sup-9')

  const withoutSupplier = utils.buildRestockReceiptPath({
    editionId: 'ed-2',
    suggestedRestockCount: 0,
    preferredSupplierId: null,
  })
  assert.equal(withoutSupplier, '/stock-receipts?editionId=ed-2&quantity=1')
})

test('formatPreferredSupplierDisplay formats clean Vietnamese labels without leftover notes', () => {
  assert.equal(utils.formatPreferredSupplierDisplay('NCC-01', 'NXB Trẻ'), 'NCC-01 - NXB Trẻ')
  assert.equal(utils.formatPreferredSupplierDisplay(null, null), 'Chưa có lịch sử nhập từ NCC')
})

test('StockAlerts UI removes fake supplier select, duplicate channel buttons, misleading POS link, and fake pagination', () => {
  const page = readSource('features', 'catalog', 'pages', 'StockAlertsPage.tsx')
  const table = readSource('features', 'catalog', 'components', 'stock-alerts', 'StockAlertsTableCard.tsx')
  const form = readSource('features', 'catalog', 'components', 'stock-alerts', 'StockAlertThresholdFormCard.tsx')
  const restock = readSource('features', 'catalog', 'components', 'stock-alerts', 'StockAlertRestockSuggestionCard.tsx')
  const receipts = readSource('features', 'catalog', 'pages', 'StockReceiptsPage.tsx')

  assert.doesNotMatch(page, /Cảnh báo Kênh Bán lẻ/)
  assert.doesNotMatch(page, /Cảnh báo Kênh Cho thuê/)
  assert.doesNotMatch(page, /formPreferredSupplier/)
  assert.doesNotMatch(page, /navigate\(['"]\/pos['"]\)/)
  assert.match(page, /alertsQuery\.isError/)
  assert.match(page, /buildRestockReceiptPath/)

  assert.doesNotMatch(form, /SelectBox/)
  assert.match(form, /Nhà cung cấp nhập gần nhất/)

  assert.doesNotMatch(restock, /Thu mua sách cũ theo Bộ/)
  assert.match(restock, /Lập Phiếu Nhập NCC cho ấn bản này/)

  assert.match(table, /Trang trước/)
  assert.match(table, /Trang sau/)

  assert.match(receipts, /searchParams\.get\(['"]editionId['"]\)/)
})
