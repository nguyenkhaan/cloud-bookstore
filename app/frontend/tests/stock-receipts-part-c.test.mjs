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
  utils = await server.ssrLoadModule('/src/features/catalog/components/stock-receipts/stock-receipts.utils.ts')
})

after(async () => {
  await server?.close()
})

test('resolveReceiptStage distinguishes CANCELLED, AVAILABLE, BARCODE_READY, and DRAFT', () => {
  assert.equal(utils.resolveReceiptStage({ status: 'CANCELLED', lines: [] }), 'CANCELLED')
  assert.equal(utils.resolveReceiptStage({ status: 'REJECTED', lines: [] }), 'CANCELLED')
  assert.equal(utils.resolveReceiptStage({ status: 'DRAFT', lines: [] }), 'DRAFT')
  assert.equal(
    utils.resolveReceiptStage({
      status: 'COMPLETED',
      lines: [{ generatedCopyCount: 3, copyStatus: 'PENDING_RECEIPT' }],
    }),
    'BARCODE_READY',
  )
  assert.equal(
    utils.resolveReceiptStage({
      status: 'COMPLETED',
      lines: [{ generatedCopyCount: 3, copyStatus: 'AVAILABLE' }],
    }),
    'AVAILABLE',
  )
})

test('receiptStatusBadgeMeta formats Vietnamese labels including CANCELLED', () => {
  assert.equal(utils.receiptStatusBadgeMeta('DRAFT').label, 'Bản nháp')
  assert.equal(utils.receiptStatusBadgeMeta('COMPLETED').label, 'Hoàn tất')
  assert.equal(utils.receiptStatusBadgeMeta('CANCELLED').label, 'Đã hủy')
})

test('selectSeriesEditionsForRange never falls back to unrelated editions and filters by volume range', () => {
  const titles = [
    { id: 't-1', name: 'Doraemon', seriesId: 's-1', volumeLabel: 'Tập 1' },
    { id: 't-2', name: 'Doraemon', seriesId: 's-1', volumeLabel: 'Tập 2' },
    { id: 't-3', name: 'Doraemon', seriesId: 's-1', volumeLabel: 'Tập 3' },
    { id: 't-other', name: 'Conan', seriesId: 's-2', volumeLabel: 'Tập 1' },
  ]
  const editions = [
    { id: 'e-3', titleId: 't-3' },
    { id: 'e-1', titleId: 't-1' },
    { id: 'e-2', titleId: 't-2' },
    { id: 'e-other', titleId: 't-other' },
  ]

  // Empty series must return [] instead of picking unrelated catalog editions
  assert.deepEqual(
    utils.selectSeriesEditionsForRange('s-empty', 1, 5, titles, editions),
    [],
  )

  // Volume range 2..3 returns sorted editions for Tập 2 and Tập 3 only
  assert.deepEqual(
    utils.selectSeriesEditionsForRange('s-1', 2, 3, titles, editions).map((ed) => ed.id),
    ['e-2', 'e-3'],
  )
})

test('mergeReceiptLines increments existing edition quantity instead of duplicating rows', () => {
  const existing = [{ id: 'l-1', editionId: 'ed-1', quantity: 2, unitCost: 30000, coverPrice: 50000, discountPct: 40 }]
  const incoming = [
    { id: 'l-2', editionId: 'ed-1', quantity: 3, unitCost: 30000, coverPrice: 50000, discountPct: 40 },
    { id: 'l-3', editionId: 'ed-2', quantity: 4, unitCost: 40000, coverPrice: 60000, discountPct: 33.33 },
  ]

  const merged = utils.mergeReceiptLines(existing, incoming)
  assert.equal(merged.length, 2)
  assert.equal(merged[0].quantity, 5)
  assert.equal(merged[1].editionId, 'ed-2')
  assert.equal(merged[1].quantity, 4)
})

test('canPrintReceiptBarcodes only permits printing after real barcodes exist', () => {
  assert.equal(utils.canPrintReceiptBarcodes('DRAFT', [{ barcodes: [] }]), false)
  assert.equal(utils.canPrintReceiptBarcodes('CANCELLED', [{ barcodes: ['BC00000001'] }]), false)
  assert.equal(utils.canPrintReceiptBarcodes('BARCODE_READY', [{ barcodes: [] }]), false)
  assert.equal(utils.canPrintReceiptBarcodes('BARCODE_READY', [{ barcodes: ['BC00000001'] }]), true)
  assert.equal(utils.canPrintReceiptBarcodes('AVAILABLE', [{ barcodes: ['BC00000001'] }]), true)
})

test('StockReceiptsPage removes fake debt/default lines and wires cancel, quick supplier, and edit locks', () => {
  const page = readSource('features', 'catalog', 'pages', 'StockReceiptsPage.tsx')
  const workflow = readSource('features', 'catalog', 'components', 'stock-receipts', 'useStockReceiptWorkflow.ts')
  const quickSupplier = readSource('features', 'catalog', 'components', 'stock-receipts', 'QuickSupplierModal.tsx')
  const recentModal = readSource('features', 'catalog', 'components', 'stock-receipts', 'RecentStockReceiptsModal.tsx')
  const supplierCard = readSource('features', 'catalog', 'components', 'stock-receipts', 'StockReceiptSupplierCard.tsx')
  const pricingCard = readSource('features', 'catalog', 'components', 'stock-receipts', 'StockReceiptPricingCard.tsx')

  assert.doesNotMatch(page, /defaultLines/)
  assert.doesNotMatch(workflow, /defaultLines/)
  assert.doesNotMatch(page, /PAYMENT_STATUS_OPTIONS/)
  assert.doesNotMatch(page, /paidAmount/)
  assert.doesNotMatch(page, /dueDate/)
  assert.match(workflow, /useCancelStockReceiptMutation/)
  assert.match(page, /QuickSupplierModal/)
  assert.match(quickSupplier, /useCreateSupplierMutation/)
  assert.match(page, /RecentStockReceiptsModal/)
  assert.match(supplierCard, /Phiếu nhập gần đây \(\{recentReceiptCount\}\)/)
  assert.match(workflow, /activeReceiptsSupplierId/)
  assert.match(recentModal, /Chỉ NCC đang chọn/)
  assert.match(recentModal, /Tất cả NCC/)
  assert.match(page, /ConfirmationDialog/)
  assert.match(page, /Hủy phiếu nháp/)
  assert.match(pricingCard, /disabled=\{!canEditPricing\}/)
  assert.match(pricingCard, /disabled=\{!canPrintBarcodes\}/)
})
