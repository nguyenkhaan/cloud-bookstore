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
  assert.equal(
    utils.resolveReceiptStage({
      status: 'COMPLETED',
      lines: [{ generatedCopyCount: 3, copyStatus: 'SOLD' }],
    }),
    'AVAILABLE',
  )
  assert.equal(
    utils.resolveReceiptStage({
      status: 'PENDING_APPROVAL',
      sourceType: 'CUSTOMER_BUYBACK',
      lines: [{ generatedCopyCount: 0, copyStatus: null }],
    }),
    'BUYBACK_PENDING',
  )
  assert.equal(utils.canEditReceiptDraft('BUYBACK_PENDING', true), false)
  assert.equal(utils.canEditReceiptPricing('BUYBACK_PENDING', true), false)
})

test('resolveSavedLineIdMatchesByEditionEvenWhenOrderDiffers', () => {
  const savedLines = [
    { id: 'saved-b', editionId: 'ed-b' },
    { id: 'saved-a', editionId: 'ed-a' },
  ]
  const used = new Set()
  assert.equal(utils.matchSavedLineIdForEdition(savedLines, 'ed-a', used), 'saved-a')
  assert.equal(utils.matchSavedLineIdForEdition(savedLines, 'ed-b', used), 'saved-b')
})

test('buildLineFromEdition uses edition.titleName fallback and preserveDraftPricing keeps entered prices on draft save', () => {
  const line = utils.buildLineFromEdition(
    { id: 'ed-101', titleId: 't-101', titleName: 'Thám tử lừng danh Conan', coverPrice: 25000 },
    undefined,
    'line-101',
    2,
  )
  assert.equal(line.titleName, 'Thám tử lừng danh Conan')

  const preserved = utils.preserveDraftPricing(
    [{ id: 'saved-1', editionId: 'ed-101', sellingPrice: 0, rentalRate: 0 }],
    [{ id: 'line-101', editionId: 'ed-101', sellingPrice: 45000, rentalRate: 3000 }],
  )
  assert.equal(preserved[0].sellingPrice, 45000)
  assert.equal(preserved[0].rentalRate, 3000)

  assert.equal(utils.canEditReceiptPricing('BARCODE_READY', false, true), true)
  assert.equal(utils.canEditReceiptPricing('BARCODE_READY', true, false), false)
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
  assert.match(supplierCard, /Phiếu nhập \(\{recentReceiptCount\}\)/)
  assert.match(workflow, /activeReceiptsSupplierId/)
  assert.match(recentModal, /Chỉ NCC đang chọn/)
  assert.match(recentModal, /Tất cả NCC/)
  assert.match(recentModal, /Thu mua từ khách/)
  assert.match(page, /ConfirmationDialog/)
  assert.match(page, /Hủy phiếu nháp/)
  assert.match(pricingCard, /disabled=\{!canEditPricing\}/)
  assert.match(pricingCard, /disabled=\{!canPrintBarcodes\}/)
})

test('stock receipt utils never fabricate 50k/60k cover prices or default selling/rental prices (M2, B3, P3)', () => {
  const fromMissingCover = utils.buildLineFromEdition(
    { id: 'ed-1', titleId: 't-1', isbn: '9781234567890', coverPrice: 0 },
    { id: 't-1', name: 'Sách cũ không giá bìa' },
    'line-1',
    2,
  )
  assert.equal(fromMissingCover.coverPrice, 0)
  assert.equal(fromMissingCover.unitCost, 0)
  assert.equal(fromMissingCover.sellingPrice, 0)
  assert.equal(fromMissingCover.rentalRate, 0)

  const mappedDraft = utils.mapReceiptDetailToDraftLines({
    id: 'rec-1',
    code: 'PN-000001',
    sourceType: 'SUPPLIER',
    status: 'DRAFT',
    totalAmount: 0,
    lineCount: 1,
    totalCopies: 1,
    generatedCopyCount: 0,
    createdBy: 'u-1',
    createdAt: '2026-12-22T00:00:00Z',
    lines: [
      {
        id: 'l-1',
        editionId: 'ed-1',
        titleId: 't-1',
        titleName: 'Sách cũ',
        coverPrice: 0,
        quantity: 1,
        unitCost: 20000,
        conditionGrade: 'B',
        availability: 'BOTH',
        sellingPrice: null,
        rentalRate: null,
        generatedCopyCount: 0,
        barcodes: [],
        copyStatus: null,
      },
    ],
  })
  assert.equal(mappedDraft[0].coverPrice, 0)
  assert.equal(mappedDraft[0].sellingPrice, 0)
  assert.equal(mappedDraft[0].rentalRate, 0)
  assert.equal(mappedDraft[0].conditionGrade, 'B', 'tem và bản nháp phải giữ Grade của dòng thu mua')

  // P3: explicit suggestion only fills empty lines and never overrides entered values or SALE_ONLY rental rates
  const suggested = utils.applyPricingSuggestion(
    [
      { ...mappedDraft[0], id: 'a', coverPrice: 100000, sellingPrice: 0, rentalRate: 0, availability: 'BOTH' },
      { ...mappedDraft[0], id: 'b', coverPrice: 100000, sellingPrice: 85000, rentalRate: 0, availability: 'SALE_ONLY' },
      { ...mappedDraft[0], id: 'c', coverPrice: 0, sellingPrice: 0, rentalRate: 0, availability: 'BOTH' },
    ],
    { sellingPctOfCover: 80, rentalPctOfSelling: 5 },
  )
  assert.equal(suggested[0].sellingPrice, 80000)
  assert.equal(suggested[0].rentalRate, 4000)
  assert.equal(suggested[1].sellingPrice, 85000)
  assert.equal(suggested[1].rentalRate, 0)
  assert.equal(suggested[2].sellingPrice, 0)
  assert.equal(suggested[2].rentalRate, 0)
})
