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

test('rendered VietQR modules match Python qrcode 8.2 byte mode, M correction, mask 0 bit-for-bit', async () => {
  const { generateVietQrSvg } = await import('../src/features/pos/vietqr-svg.ts')
  const payload = '00020101021238540010A00000072701240006970436011001234567890208QRIBFTTA5204000053037045405750005802VN5913NHA SACH TEST6005HANOI62200816CB261220A1B2C3D463040112'
  const reference = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAH8cEakdEfwCCgi3zNXIIBdFvigtEl0AulD81Wxq6AXU22fVHxdAIIu0YsqIggH9VVVVVVfwAAfQ2ODNAABVI8/9d1xIA6Ul9TEVFSAU45WRmLqVAIkZrlqI1NAF/d16hHWWQC8GPVzTVVIBbYt39bmrUAOIFGHM7V2AP2vlVXVZZABTNggxA1UADEeTbb9YiwApNGFMyoSQAlMLntVFlUADTzpRRJRSAZd+HxlVvRALkWfUSAkJgCf3nf1nX9QDY2wONRUjIAdcclWZmVUAGNiRjVTY0AB+lJ/5xP5AAGjSjXNRQgC3EABaqYYQCsN60EyNpYBt/vMbRXGoAhbS8FUVZEAEVR1N25hHAHEGhSSsw0AH0stxFHY2QDtBL2lMdxYBDvdpeXWG0AhWpO5syDAAf7+SPXdBVAAWRHFBUREgG+MnUsnYaQBh4dkU8MNAAJuBl8WVfsAAK0riV1YyAfxtlV2plVAIJomIhU2NAF1yXfxed+QC6eEHQXMjgBddeelauVwAgixGkszZUAf1hxSEV9bAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=='
  const { size, path: svgPath } = generateVietQrSvg(payload)
  assert.equal(size, 61)
  const matrix = new Uint8Array(size * size)
  const runs = [...svgPath.matchAll(/M(\d+),(\d+)h(\d+)v1h-\3z/g)]
  assert.equal(runs.map(run => run[0]).join(''), svgPath)
  for (const [, column, row, width] of runs) {
    const start = Number(row) * size + Number(column)
    matrix.fill(1, start, start + Number(width))
  }
  const packedHex = BigInt(`0b${matrix.join('')}`).toString(16).padStart(Math.ceil(matrix.length / 8) * 2, '0')
  assert.deepEqual(Buffer.from(packedHex, 'hex'), Buffer.from(reference, 'base64'))
})
