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
let catalogService
let privateClient

before(async () => {
  server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true },
  })
  utils = await server.ssrLoadModule('/src/features/catalog/components/inventory-check/inventory-check.utils.ts')
  catalogService = await server.ssrLoadModule('/src/features/catalog/catalog.service.ts')
  ;({ privateClient } = await server.ssrLoadModule('/src/api/client.ts'))
})

after(async () => {
  await server?.close()
})

test('catalog service exposes listBookCopiesPage for paginated warehouse inventory', () => {
  assert.equal(typeof catalogService.listBookCopiesPage, 'function')
})

test('inventory count service preserves pagination and sends CopyBarcodes at the API boundary', async (t) => {
  const payload = { scopeLabel: 'Kệ A', copyBarcodes: ['BC00000001', 'BC00000002'] }
  t.mock.method(privateClient, 'get', async (url, config) => {
    assert.equal(url, '/inventory-counts')
    assert.deepEqual(config.params, { Page: 2, PageSize: 10 })
    return { data: { items: [{ id: 'older-active-count' }], page: 2, pageSize: 10, totalCount: 11, totalPages: 2, hasPreviousPage: true, hasNextPage: false } }
  })
  t.mock.method(privateClient, 'post', async (url, body) => {
    assert.equal(url, '/inventory-counts')
    assert.deepEqual(body, payload)
    return { data: { id: 'created-count' } }
  })
  const page = await catalogService.listInventoryCounts({ page: 2, pageSize: 10 })
  assert.equal(page.items[0].id, 'older-active-count')
  assert.equal(page.hasPreviousPage, true)
  assert.equal(page.hasNextPage, false)
  assert.equal((await catalogService.createInventoryCount(payload)).id, 'created-count')
})

test('inventory scan preserves a duplicate conflict status and server message', async (t) => {
  t.mock.method(privateClient, 'post', async () => {
    throw { isAxiosError: true, response: { status: 409, data: { message: 'Bản sách đã được quét.' } } }
  })
  await assert.rejects(catalogService.scanInventoryCountCopy('count/1', { copyBarcode: 'BC00000001' }), error => {
    assert.equal(error.status, 409)
    assert.equal(error.message, 'Bản sách đã được quét.')
    return true
  })
})

test('upsertSelectedCopy and toggleSelectedCopy manage cross-page selection cleanly', () => {
  const sample = {
    id: 'c-1',
    copyBarcode: 'BC00000001',
    titleName: 'Doraemon',
    volumeLabel: 'Tập 1',
    status: 'AVAILABLE',
    shelfCode: 'A1',
    sellingPrice: 25000,
    rentalRate: 2000,
    availability: 'BOTH',
    categoryName: 'Thiếu nhi',
    seriesName: 'Doraemon',
  }

  const first = utils.upsertSelectedCopy({}, sample)
  assert.equal(first.alreadySelected, false)
  assert.equal(Object.keys(first.next).length, 1)
  assert.equal(first.next['c-1'].titleName, 'Doraemon - Tập 1')

  const second = utils.upsertSelectedCopy(first.next, sample)
  assert.equal(second.alreadySelected, true)
  assert.equal(Object.keys(second.next).length, 1)

  const toggledOff = utils.toggleSelectedCopy(second.next, sample)
  assert.equal(Object.keys(toggledOff).length, 0)
})

test('calculatePageForIndex computes 1-based page numbers for auto-pagination', () => {
  assert.equal(utils.calculatePageForIndex(0, 15), 1)
  assert.equal(utils.calculatePageForIndex(14, 15), 1)
  assert.equal(utils.calculatePageForIndex(15, 15), 2)
  assert.equal(utils.calculatePageForIndex(31, 15), 3)
})

test('isLikelyBarcodeSearch distinguishes CopyBarcode queries from title names', () => {
  assert.equal(utils.isLikelyBarcodeSearch('BC00000012'), true)
  assert.equal(utils.isLikelyBarcodeSearch('bc-10293'), true)
  assert.equal(utils.isLikelyBarcodeSearch('Doraemon'), false)
  assert.equal(utils.isLikelyBarcodeSearch(''), false)
})

test('buildDiscrepancyRowsFromCopies maps selected copies to adjustment rows with sensible defaults', () => {
  const rows = utils.buildDiscrepancyRowsFromCopies([
    {
      id: 'c-1',
      copyBarcode: 'BC00000001',
      titleName: 'Doraemon - Tập 1',
      status: 'LOST',
      shelfCode: 'A1',
      sellingPrice: 25000,
      rentalRate: 2000,
      availability: 'BOTH',
      categoryName: 'Thiếu nhi',
      seriesName: 'Doraemon',
    },
    {
      id: 'c-2',
      copyBarcode: 'BC00000002',
      titleName: 'Conan - Tập 2',
      status: 'AVAILABLE',
      shelfCode: 'B2',
      sellingPrice: 30000,
      rentalRate: 2500,
      availability: 'BOTH',
      categoryName: 'Trinh thám',
      seriesName: 'Conan',
    },
  ])

  assert.equal(rows.length, 2)
  assert.equal(rows[0].copyBarcode, 'BC00000001')
  assert.equal(rows[0].titleName, 'Doraemon - Tập 1')
  assert.equal(rows[0].varianceType, 'UNEXPECTED_STATUS')
  assert.equal(rows[0].requestedStatus, 'AVAILABLE')

  assert.equal(rows[1].copyBarcode, 'BC00000002')
  assert.equal(rows[1].varianceType, 'DAMAGED')
  assert.equal(rows[1].requestedStatus, 'DAMAGED')

  // DAMAGED copy must not pre-fill DAMAGED -> DAMAGED, and SOLD/RENTED/DISPOSED copies are excluded
  const edgeRows = utils.buildDiscrepancyRowsFromCopies([
    {
      id: 'c-dmg',
      copyBarcode: 'BC00000003',
      titleName: 'One Piece',
      status: 'DAMAGED',
      shelfCode: 'A1',
      sellingPrice: 30000,
      rentalRate: 2000,
      availability: 'BOTH',
      categoryName: 'Manga',
      seriesName: 'One Piece',
    },
    {
      id: 'c-sold',
      copyBarcode: 'BC00000004',
      titleName: 'Naruto',
      status: 'SOLD',
      shelfCode: null,
      sellingPrice: 30000,
      rentalRate: 2000,
      availability: 'BOTH',
      categoryName: 'Manga',
      seriesName: 'Naruto',
    },
  ])
  assert.equal(edgeRows.length, 1)
  assert.equal(edgeRows[0].copyBarcode, 'BC00000003')
  assert.equal(edgeRows[0].varianceType, 'UNEXPECTED_STATUS')
  assert.equal(edgeRows[0].requestedStatus, 'AVAILABLE')
})

test('InventoryCheckPage unifies full warehouse inventory with barcode auto-select, auto-pagination, and no row delete icon', () => {
  const page = readSource('features', 'catalog', 'pages', 'InventoryCheckPage.tsx')
  const hook = readSource('features', 'catalog', 'components', 'inventory-check', 'useInventoryCheckCatalog.ts')
  const controls = readSource('features', 'catalog', 'components', 'inventory-check', 'InventoryCatalogControls.tsx')
  const table = readSource('features', 'catalog', 'components', 'inventory-check', 'InventoryCatalogTable.tsx')
  const modal = readSource('features', 'catalog', 'components', 'inventory-check', 'AdjustmentRequestsModal.tsx')

  assert.match(page, /const currentUserId = session\?\.user\?\.id/)
  assert.match(page, /const currentUserName = session\?\.user\?\.name/)
  assert.doesNotMatch(page, /Người kiểm:\s*\{currentUserId/)
  assert.doesNotMatch(controls, /Người kiểm:\s*\{currentUserId/)
  // Spec A3.6: the count session is the only flow here; one-off adjustments moved to the copy detail page.
  assert.match(page, /canCreateRequest=\{false\}/)
  assert.doesNotMatch(page, /CreateAdjustmentModal/)
  const copyPage = readSource('features', 'catalog', 'pages', 'CopyDetailPage.tsx')
  assert.match(copyPage, /Lập đề nghị điều chỉnh/)
  assert.match(copyPage, /<CreateAdjustmentModal/)
  assert.doesNotMatch(page, /Trash2/)
  assert.doesNotMatch(table, /Trash2/)
  assert.match(hook, /useBookCopiesPageQuery/)
  assert.match(hook, /useCategoriesQuery/)
  assert.match(hook, /useSeriesQuery/)
  assert.match(page, /InventoryCatalogTable/)
  assert.match(page, /AdjustmentRequestsModal/)
  assert.match(page, /BookCopyLifecycleDrawer/)
  assert.match(table, /highlightedRowRef/)
  assert.match(table, /Lập đề nghị/)
  assert.match(table, /Lịch sử/)
  assert.match(table, /Trang trước/)
  assert.match(table, /Trang sau/)
  assert.match(modal, /Thử lại/)
})

test('catalog service and InventoryCheckPage wire scoped inventory count APIs', () => {
  assert.equal(typeof catalogService.listInventoryCounts, 'function')
  assert.equal(typeof catalogService.getInventoryCount, 'function')
  assert.equal(typeof catalogService.createInventoryCount, 'function')
  assert.equal(typeof catalogService.scanInventoryCountCopy, 'function')
  assert.equal(typeof catalogService.closeInventoryCount, 'function')
  assert.equal(typeof catalogService.cancelInventoryCount, 'function')

  const page = readSource('features', 'catalog', 'pages', 'InventoryCheckPage.tsx')
  const panel = readSource('features', 'catalog', 'components', 'inventory-check', 'InventoryCountPanel.tsx')

  assert.match(page, /InventoryCountPanel/)
  assert.match(panel, /useInventoryCountsQuery/)
  assert.match(panel, /useInventoryCountDetailQuery/)
  assert.match(panel, /useCreateInventoryCountMutation/)
  assert.match(panel, /useScanInventoryCountCopyMutation/)
  assert.match(panel, /useCloseInventoryCountMutation/)
  assert.match(panel, /useCancelInventoryCountMutation/)
})
