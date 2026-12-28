import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'
import { withPanelParts } from './support/pos-panel-source.mjs'

const src = (path) => new URL(`../src/${path}`, import.meta.url)
const read = (path) => withPanelParts(src(path), readFileSync(src(path), 'utf8'))

let server
let utils

before(async () => {
  server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  utils = await server.ssrLoadModule('/src/features/pos/components/buyback/pos-buyback.utils.ts')
})

after(async () => {
  await server?.close()
})

const policy = {
  singleItemApprovalLimit: 200_000,
  slipTotalApprovalLimit: 1_000_000,
  grades: [
    { grade: 'A', minPctOfCover: 35, maxPctOfCover: 45, warnReject: false },
    { grade: 'B', minPctOfCover: 20, maxPctOfCover: 30, warnReject: false },
    { grade: 'C', minPctOfCover: 10, maxPctOfCover: 15, warnReject: false },
    { grade: 'D', minPctOfCover: 0, maxPctOfCover: 0, warnReject: true },
  ],
}

test('buyback price suggestion comes from the backend grade policy', () => {
  assert.equal(utils.suggestBuyPrice(100_000, utils.gradePriceRange(policy, 'A')), 40_000)
  assert.equal(utils.suggestedRangeLabel(100_000, utils.gradePriceRange(policy, 'B')), '20.000–30.000đ')
  assert.equal(utils.suggestBuyPrice(0, utils.gradePriceRange(policy, 'A')), 0, 'no cover price, no invented suggestion')
  assert.equal(utils.suggestBuyPrice(100_000, utils.gradePriceRange(policy, 'D')), 0, 'grade D warns to reject')
  assert.equal(utils.suggestBuyPrice(100_000, utils.gradePriceRange(undefined, 'A')), 0, 'policy not loaded yet')
})

test('approval limits come from the policy and a missing limit never flags', () => {
  assert.equal(utils.exceedsLimit(250_000, policy.singleItemApprovalLimit), true)
  assert.equal(utils.exceedsLimit(150_000, policy.singleItemApprovalLimit), false)
  assert.equal(utils.exceedsLimit(5_000_000, undefined), false)
})

test('only completed buybacks expose real barcodes and preserve the line grade', () => {
  const lines = [
    { barcodePreview: 'Chờ chi tiền → Sinh mã', titleName: 'Sách A', expectedSellingPrice: 50_000, grade: 'A' },
    { barcodePreview: 'BC-PREVIEW-0001', titleName: 'Sách B', expectedSellingPrice: 60_000, grade: 'B' },
    { barcodePreview: 'BC-000123', titleName: 'Sách C', expectedSellingPrice: 70_000, grade: 'C' },
  ]
  assert.deepEqual(utils.printableBuybackLabels(lines, 'DRAFT'), [])
  assert.deepEqual(utils.printableBuybackLabels(lines, 'PENDING'), [])
  assert.deepEqual(utils.printableBuybackLabels(lines, 'COMPLETED'), [
    { barcode: 'BC-000123', titleName: 'Sách C', sellingPrice: 70_000, grade: 'C', subtitle: 'Đã sinh trong kho' },
  ])
})

test('no fabricated cash drawer, limits, quick-pick fixture or volume matrix remain', () => {
  const buybackUtils = read('features/pos/components/buyback/pos-buyback.utils.ts')
  assert.doesNotMatch(buybackUtils, /CASH_DRAWER_BEFORE|APPROVAL_LIMIT|6065000|200000|1000000/)
  const panel = read('features/pos/components/PosBuybackPanel.tsx')
  assert.match(panel, /useBuybackPolicy\(/)
  assert.match(panel, /theoreticalBalance/)
  assert.doesNotMatch(panel, /80000|quickPicker/i)

  assert.equal(existsSync(src('features/pos/components/QuickSeriesPickerModal.tsx')), false)
  assert.equal(existsSync(src('features/pos/pos-transaction.fixture.ts')), false, 'POS mock fixtures are removed')
  assert.doesNotMatch(read('features/pos/components/PosSalePanel.tsx'), /Chọn nhanh theo bộ truyện/)

  assert.equal(existsSync(src('features/catalog/components/SeriesVolumeMatrixPanel.tsx')), false)
  const seriesPage = read('features/catalog/pages/SeriesListPage.tsx')
  assert.doesNotMatch(seriesPage, /Combo|Tỷ lệ đủ bộ|Math\.max\(item\.titleCount \?\? 0, 10\)/)
})

test('settings page resolves tabs from live permissions and exposes the buyback policy tab', () => {
  const page = read('features/settings/pages/SettingsPage.tsx')
  assert.match(page, /getVisibleSettingsTabs\(roleCode, permissions\.permissionCodes, permissionStatus\)/)
  assert.match(page, /<BuybackPolicySettings/)
  const component = read('features/settings/components/BuybackPolicySettings.tsx')
  assert.match(component, /can\('Settings\.UpdateBuybackPolicy'\)/)
})

test('approval screens read the buyback limit from the policy instead of hard-coding it', () => {
  const table = read('features/approvals/components/BuybackApprovalsTable.tsx')
  const drawer = read('features/approvals/components/BuybackDetailDrawer.tsx')
  for (const source of [table, drawer]) assert.doesNotMatch(source, /200\.000|200000|200_000/)
  assert.match(drawer, /useBuybackPolicy\(/)
  assert.match(drawer, /singleItemApprovalLimit/)
})
