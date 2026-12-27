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
  utils = await server.ssrLoadModule('/src/features/catalog/components/stock-out/stock-out.utils.ts')
})

after(async () => {
  await server?.close()
})

test('resolveStockOutStage maps REJECTED, CANCELLED, APPROVED, COMPLETED, and PENDING_APPROVAL accurately', () => {
  assert.equal(utils.resolveStockOutStage('COMPLETED'), 'COMPLETED')
  assert.equal(utils.resolveStockOutStage('APPROVED'), 'APPROVED')
  assert.equal(utils.resolveStockOutStage('REJECTED'), 'REJECTED')
  assert.equal(utils.resolveStockOutStage('CANCELLED'), 'CANCELLED')
  assert.equal(utils.resolveStockOutStage('PENDING_APPROVAL'), 'PENDING_APPROVAL')
  assert.equal(utils.resolveStockOutStage('DRAFT'), 'DRAFT')
})

test('canConfirmStockOut is enabled strictly for APPROVED slips with update access', () => {
  assert.equal(utils.canConfirmStockOut('DRAFT', true), false)
  assert.equal(utils.canConfirmStockOut('PENDING_APPROVAL', true), false)
  assert.equal(utils.canConfirmStockOut('REJECTED', true), false)
  assert.equal(utils.canConfirmStockOut('COMPLETED', true), false)
  assert.equal(utils.canConfirmStockOut('APPROVED', false), false)
  assert.equal(utils.canConfirmStockOut('APPROVED', true), true)
})

test('stockOutStatusBadgeMeta renders Vietnamese label for REJECTED and all workflow states', () => {
  assert.equal(utils.stockOutStatusBadgeMeta('COMPLETED').label, 'Đã xuất kho')
  assert.equal(utils.stockOutStatusBadgeMeta('APPROVED').label, 'Đã duyệt - Chờ xuất')
  assert.equal(utils.stockOutStatusBadgeMeta('PENDING_APPROVAL').label, 'Chờ duyệt')
  assert.equal(utils.stockOutStatusBadgeMeta('REJECTED').label, 'Đã từ chối')
})

test('resolveCopyCostPrice uses real costPrice before falling back to sellingPrice without 0.65 heuristic', () => {
  assert.equal(utils.resolveCopyCostPrice({ costPrice: 42000, sellingPrice: 80000 }), 42000)
  assert.equal(utils.resolveCopyCostPrice({ costPrice: 0, sellingPrice: 80000 }), 80000)
  assert.equal(utils.resolveCopyCostPrice({ costPrice: null, sellingPrice: null }), 0)
})

test('isEvidenceImageUrl distinguishes real uploaded image URLs from plain filenames', () => {
  assert.equal(utils.isEvidenceImageUrl('https://res.cloudinary.com/demo/image/upload/v1/copy.jpg'), true)
  assert.equal(utils.isEvidenceImageUrl('http://localhost:4000/img.png'), true)
  assert.equal(utils.isEvidenceImageUrl('bien-ban.jpg'), false)
  assert.equal(utils.isEvidenceImageUrl(''), false)
})

test('isBlockedStockOutStatus blocks PENDING_RECEIPT, LOST, and DISCONTINUED to prevent double write-off', () => {
  for (const blocked of ['RENTED', 'SOLD', 'DISPOSED', 'INVENTORY_LOCKED', 'PENDING_RECEIPT', 'LOST', 'DISCONTINUED']) {
    assert.equal(utils.isBlockedStockOutStatus(blocked), true, `${blocked} must be blocked`)
  }
  assert.equal(utils.isBlockedStockOutStatus('AVAILABLE'), false)
  assert.equal(utils.isBlockedStockOutStatus('DAMAGED'), false)
})

test('StockOutPage removes fake draft/mock data and wires backend barcode lookup, Cloudinary upload, and recent modal', () => {
  const page = readSource('features', 'catalog', 'pages', 'StockOutPage.tsx')
  const workflow = readSource('features', 'catalog', 'components', 'stock-out', 'useStockOutWorkflow.ts')
  const sidebar = readSource('features', 'catalog', 'components', 'stock-out', 'StockOutApprovalSidebar.tsx')

  assert.doesNotMatch(page, /Lưu nháp/)
  assert.doesNotMatch(workflow, /defaultLines/)
  assert.doesNotMatch(page, /defaultLines/)
  assert.doesNotMatch(page, /kệ B1/)
  assert.doesNotMatch(page, /hien-trang-ke-B1/)
  assert.doesNotMatch(workflow, /URL\.createObjectURL/)
  assert.doesNotMatch(page, /URL\.createObjectURL/)
  assert.doesNotMatch(sidebar, /Ảnh hiện trạng kệ B1/)
  assert.match(workflow, /getCopyByBarcode/)
  assert.match(workflow, /uploadImage/)
  assert.match(page, /RecentStockOutsModal/)
  assert.match(page, /ConfirmationDialog/)
  assert.match(sidebar, /Đã từ chối/)
})
