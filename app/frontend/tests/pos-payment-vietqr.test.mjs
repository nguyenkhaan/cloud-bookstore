import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'features', 'pos')
const read = (...parts) => readFileSync(path.join(root, ...parts), 'utf8')

test('payment service covers the POS payment contract through the cookie and CSRF client', () => {
  const service = read('pos-payment.service.ts')
  assert.match(service, /privateClient\.post<PaymentDetail>\('\/payments'/)
  assert.match(service, /privateClient\.get<PaymentDetail>/)
  assert.match(service, /\/vietqr/)
  assert.match(service, /reconciliations/)
})

test('POS payment panel exposes VietQR, status, regeneration, and customer display hooks', () => {
  const panel = read('components', 'PosPaymentPanel.tsx')
  assert.match(panel, /payment-method-vietqr/)
  assert.match(panel, /generate-vietqr-btn/)
  assert.match(panel, /regenerate-vietqr-btn/)
  assert.match(panel, /payment-status-badge/)
  assert.match(panel, /open-customer-display-link/)
  assert.doesNotMatch(panel, /confirm.*paid|xác nhận.*đã thanh toán/i)
})

test('customer display polls backend payment state and only receives payment IDs over BroadcastChannel', () => {
  const page = read('pages', 'PosCustomerDisplayPage.tsx')
  assert.match(page, /usePaymentDetailQuery\(paymentId\)/)
  assert.match(page, /POS_PAYMENT_SELECTED/)
  assert.match(page, /event\.data\.paymentId/)
  assert.doesNotMatch(page, /event\.data\.status/)
})


test('VietQR SVG encodes standard byte-mode medium error correction vectors locally', async () => {
  const { generateVietQrSvg } = await import('../src/features/pos/vietqr-svg.ts')
  const short = generateVietQrSvg('HELLO WORLD')
  assert.equal(short.size, 29)
  assert.match(short.path, /^M4,4h7v1h-7z/)
  const payload = '00020101021238570010A00000072701270006970436011301234567890120208QRIBFTTA530370454061500005802VN62160812CB261220TEST6304ABCD'
  const larger = generateVietQrSvg(payload)
  assert(larger.size > short.size)
  assert(larger.path.length > short.path.length)
  assert.deepEqual(generateVietQrSvg(payload), larger)
  assert.throws(() => generateVietQrSvg(''), RangeError)
  assert.throws(() => generateVietQrSvg('a'.repeat(2400)), RangeError)
  for (const file of [['components', 'PosPaymentPanel.tsx'], ['pages', 'PosCustomerDisplayPage.tsx']]) {
    const component = read(...file)
    assert.match(component, /<svg data-testid="vietqr-svg"/)
    assert.doesNotMatch(component, /src=\{(?:vietQr|payment)\.qrImageUrl\}/)
  }
})
