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

test('pos-sale service exposes all 8 /api/sales endpoints', () => {
  const service = readSource('features', 'pos', 'pos-sale.service.ts')

  assert.match(service, /privateClient\.post<SaleInvoiceDetail>\('\/sales'/)
  assert.match(service, /privateClient\.get<SaleInvoiceDetail>\(`\/sales\//)
  assert.match(service, /privateClient\.patch<SaleInvoiceDetail>\(`\/sales\//)
  assert.match(service, /\/lines`/)
  assert.match(service, /\/lines\/\$\{/)
  assert.match(service, /\/cancel`/)
  assert.match(service, /\/quote`/)
  assert.match(service, /\/complete`/)
})

test('PosSalePanel wires directly to pos-sale hooks instead of local saleFixture', () => {
  const panel = readSource('features', 'pos', 'components', 'PosSalePanel.tsx')

  assert.match(panel, /useSaleDetailQuery/)
  assert.match(panel, /useCreateSaleMutation/)
  assert.match(panel, /useAddSaleLineMutation/)
  assert.match(panel, /useRemoveSaleLineMutation/)
  assert.match(panel, /useUpdateSaleCustomerMutation/)
  assert.match(panel, /useQuoteSaleMutation/)
  assert.match(panel, /useCancelSaleMutation/)
  assert.match(panel, /useCompleteSaleMutation/)
  assert.doesNotMatch(panel, /pos-transaction\.fixture/)
  assert.doesNotMatch(panel, /(?:SCR|MOD)-POS-\d{2}/)
})
