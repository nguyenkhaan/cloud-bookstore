import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const source = new URL('../src/', import.meta.url)
const read = (file) => readFileSync(new URL(file, source), 'utf8')
const contract = read('contract/api-contract.ts')
const pos = 'features/pos/'

const routes = [
  ['/api/settings/integrations', ['get', 'put']],
  ['/api/settings/history/{group}', ['get']],
  ['/api/payments', ['post']],
  ['/api/payments/{id}', ['get']],
  ['/api/payments/{id}/payos-link', ['post']],
  ['/api/payment-webhooks/payos', ['post']],
  ['/api/payments/reconciliations', ['get']],
  ['/api/payments/reconciliations/{eventId}/resolve', ['post']],
  ['/api/sales/{id}/complete', ['post']],
  ['/api/sales/{id}/cancel', ['post']],
  ['/api/reports/overview', ['get']],
  ['/api/reports/revenue-expense', ['get']],
]

for (const [route, verbs] of routes) {
  test(`generated contract exposes ${verbs.join(', ')} ${route}`, () => {
    const start = contract.indexOf(`    "${route}": {`)
    assert.notEqual(start, -1, `Missing OpenAPI path ${route}`)
    const end = contract.indexOf('\n    };', start)
    assert.notEqual(end, -1, `Could not isolate OpenAPI path ${route}`)
    for (const verb of verbs) {
      assert.match(contract.slice(start, end), new RegExp(`^        ${verb}: \\{`, 'm'))
    }
  })
}

for (const route of ['{provider}', 'sepay', 'casso', 'generic']) {
  test(`generated contract removes the old webhook path ${route}`, () => {
    assert.ok(!contract.includes(`"/api/payment-webhooks/${route}":`))
  })
}

test('generated contract removes the offline VietQR payment link', () => {
  assert.ok(!contract.includes('"/api/payments/{id}/vietqr":'))
})

for (const field of ['payOsOrderCode', 'payOsPaymentLinkId', 'checkoutUrl', 'payOsExpiresAt', 'payOsSuccessRatePct', 'payOsPendingOrFailedCount']) {
  test(`generated contract includes PayOS field ${field}`, () => {
    assert.ok(new RegExp(`^ +${field}\\??:`, 'm').test(contract), `Missing OpenAPI field ${field}`)
  })
}

const uiHooks = [
  [`${pos}components/PosPaymentPanel.tsx`, ['payment-method-payos', 'create-payos-link-btn', 'regenerate-payos-link-btn', 'payos-checkout-link', 'open-customer-display-link', 'payment-status-badge']],
  [`${pos}pages/PosCustomerDisplayPage.tsx`, ['payos-checkout-link', 'payos-return-notice']],
  [`${pos}components/PaymentReconciliationDrawer.tsx`, ['resolve-reconciliation-submit']],
]

for (const [file, hooks] of uiHooks) {
  for (const hook of hooks) {
    test(`${file} exposes the ${hook} UI contract`, () => {
      assert.ok(read(file).includes(`data-testid="${hook}"`), `Missing agreed UI hook ${hook}`)
    })
  }
}

test('PayOS settings exposes only payment wait timeout and hides credential/URL inputs', () => {
  const settings = read('features/settings/components/ScrSys04Integrations.tsx')
  assert.ok(settings.includes('"payos-expire"'))
  assert.ok(settings.includes('Thời gian chờ thanh toán (phút)'))
  for (const field of ['client-id', 'api-key', 'checksum-key', 'webhook', 'return-url', 'cancel-url']) {
    assert.ok(!settings.includes(`"payos-${field}"`), `Unexpected exposed PayOS setting field payos-${field}`)
  }
})

test('frontend ships no offline VietQR SVG generator or inline QR hook', () => {
  const files = readdirSync(source, { recursive: true })
  assert.ok(!files.some((file) => file.endsWith('/vietqr-svg.ts')), 'The offline VietQR renderer is still shipped')
  const inlineQrFiles = files.filter((file) => file.endsWith('.tsx') && read(file).includes('data-testid="vietqr-svg"'))
  assert.deepEqual(inlineQrFiles, [])
})

test('cashier and customer display cannot manually confirm PayOS payment', () => {
  const cashier = read(`${pos}components/PosPaymentPanel.tsx`)
  const display = read(`${pos}pages/PosCustomerDisplayPage.tsx`)
  assert.doesNotMatch(cashier, /confirm.*paid|xác nhận.*đã thanh toán/i)
  assert.doesNotMatch(display, /confirm.*paid|xác nhận.*đã thanh toán/i)
})
