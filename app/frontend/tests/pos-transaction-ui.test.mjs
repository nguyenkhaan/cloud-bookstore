import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { withPanelParts } from './support/pos-panel-source.mjs'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = (...parts) => path.join(frontendRoot, 'src', ...parts)

function readSource(...parts) {
  return existsSync(src(...parts)) ? withPanelParts(src(...parts), readFileSync(src(...parts), 'utf8')) : ''
}

test('POS transaction feature defines its tabs and customer-display route without internal screen codes', () => {
  const routeSource = readSource('features', 'pos', 'pos.route.ts')
  const pageSource = readSource('features', 'pos', 'pages', 'PosWorkspacePage.tsx')
  const displayPageSource = readSource('features', 'pos', 'pages', 'PosCustomerDisplayPage.tsx')
  const fixtureSource = readSource('features', 'pos', 'pos-tabs.ts')

  assert.match(routeSource, /customerDisplay/)
  assert.match(routeSource, /customerDisplay:\s+`\$\{posRoot\}\/customer-display`/)
  assert.match(`${pageSource}\n${fixtureSource}`, /Bán hàng|Cho thuê|Gia hạn|Trả & quyết toán/)
  assert.doesNotMatch(`${pageSource}\n${displayPageSource}\n${fixtureSource}`, /(?:SCR|MOD)-POS-\d{2}/)
})

test('POS has no local mock fixtures and reads transaction data from the backend', () => {
  assert.equal(existsSync(src('features', 'pos', 'pos-transaction.fixture.ts')), false)
  const typeSource = readSource('features', 'pos', 'pos-transaction.type.ts')
  assert.doesNotMatch(typeSource, /Fixture|MockStates/)
  const workspacePage = readSource('features', 'pos', 'components', 'PosCashBadge.tsx')
  const customerDisplayPage = readSource('features', 'pos', 'pages', 'PosCustomerDisplayPage.tsx')
  assert.match(workspacePage, /useCurrentCashSessionQuery/)
  assert.match(customerDisplayPage, /usePaymentDetailQuery/)
  assert.match(customerDisplayPage, /POS_PAYMENT_SELECTED/)
  assert.doesNotMatch(customerDisplayPage, /customerDisplayFixture/)
})

test('POS transaction UI does not expose internal mock or test controls', () => {
  const uiSource = [
    readSource('features', 'pos', 'components', 'PosRentalPanel.tsx'),
    readSource('features', 'pos', 'components', 'PosRenewalPanel.tsx'),
    readSource('features', 'pos', 'components', 'PosReturnPanel.tsx'),
    readSource('features', 'pos', 'components', 'PosSalePanel.tsx'),
    readSource('features', 'pos', 'components', 'PosPaymentPanel.tsx'),
    readSource('features', 'pos', 'pages', 'PosCustomerDisplayPage.tsx'),
    readSource('features', 'pos', 'components', 'DamageReviewModal.tsx'),
    readSource('features', 'pos', 'pages', 'PosWorkspacePage.tsx'),
  ].join('\n')

  for (const internalCopy of [
    'Trạng thái mock',
    'Trạng thái minh họa',
    'Tình huống kiểm thử',
    'mock UI',
    'QR fixture',
    'Mô phỏng thanh toán',
    'PIN mock',
    'OQ-004',
    'Hoàn tất mock',
    'Phí gia hạn fixture',
    'draft mock',
    'mức minh họa',
  ]) {
    assert.doesNotMatch(uiSource, new RegExp(internalCopy, 'i'), `internal UI copy leaked: ${internalCopy}`)
  }
})

test('rental eligibility warnings are derived from transaction data', () => {
  const rentalSource = readSource('features', 'pos', 'components', 'PosRentalPanel.tsx')
  const paymentSource = readSource('features', 'pos', 'components', 'PosPaymentPanel.tsx')

  assert.match(rentalSource, /rentalWarning/)
  assert.match(rentalSource, /Vượt hạn mức/)
  // Identity requirement comes from the server flags; CCCD/address travel with the deposit (spec A1.9).
  assert.match(rentalSource, /slip\.requiresIdentityVerification && !slip\.hasRequiredIdentity/)
  assert.match(rentalSource, /Nhập CCCD và địa chỉ/)
  assert.match(paymentSource, /disabledReason/)
})

test('POS UI keeps screen identifiers out of rendered components', () => {
  const uiSource = [
    readSource('features', 'pos', 'pages', 'PosWorkspacePage.tsx'),
    readSource('features', 'pos', 'components', 'DamageReviewModal.tsx'),
    readSource('features', 'pos', 'pages', 'PosCustomerDisplayPage.tsx'),
  ].join('\n')

  assert.doesNotMatch(uiSource, /screenCode\s*=/)
  assert.doesNotMatch(uiSource, /(?:SCR|MOD)-POS-\d{2}/)
})

test('payment panel links to hosted PayOS checkout and rental changes its payment action label', () => {
  const paymentSource = readSource('features', 'pos', 'components', 'PosPaymentPanel.tsx')
  const rentalSource = readSource('features', 'pos', 'components', 'PosRentalPanel.tsx')

  assert.match(paymentSource, /<a data-testid="payos-checkout-link"/)
  assert.match(paymentSource, /method === 'cash'/)
  assert.doesNotMatch(paymentSource, /Mã QR thanh toán sẽ hiển thị trên màn hình phụ/)
  assert.doesNotMatch(paymentSource, /Quét mã VietQR|Thanh toán đúng số tiền hiển thị bên trên/)
  assert.match(rentalSource, /paymentMethod === 'payos' \? 'In phiếu thuê' : 'Thu cọc & in phiếu'/)
})
