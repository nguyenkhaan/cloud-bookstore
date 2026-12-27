import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { withPanelParts } from './support/pos-panel-source.mjs'

const read = (path) => withPanelParts(path, readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8'))

test('stock-out screen can approve, reject and cancel slips directly', () => {
  const page = read('features/catalog/pages/StockOutPage.tsx')
  const workflow = read('features/catalog/components/stock-out/useStockOutWorkflow.ts')
  for (const hook of ['useApproveStockOutMutation', 'useRejectStockOutMutation', 'useCancelStockOutMutation']) assert.match(workflow, new RegExp(hook))
  assert.match(page, /onCancelStockOut=/)
  assert.match(page, /onRejectStockOut=/)
})

test('a completed buyback can be sent for reversal with a typed reason', () => {
  const panel = read('features/pos/components/PosBuybackPanel.tsx')
  assert.match(panel, /requestBuybackReversal\(activeBuybackId, trimmed\)/)
  assert.match(panel, /approvalStatus === 'COMPLETED' \? \(\) => setIsReversalDialogOpen\(true\)/)
  assert.match(read('features/pos/components/buyback/pos-buyback.api.ts'), /\/buybacks\/\$\{encodeURIComponent\(buybackId\)\}\/reversal-requests/)
})

test('POS history page lists payments and requests a payment reversal', () => {
  // PDR-012 §5: payments moved from a header drawer to the history page (/pos/history?tab=payments).
  const page = read('features/pos/pages/PosHistoryPage.tsx')
  assert.match(page, /<PosPaymentHistoryDrawer variant="page" \/>/)
  assert.match(page, /Payments\.GetPayments/)
  const drawer = read('features/pos/components/PosPaymentHistoryDrawer.tsx')
  assert.match(drawer, /usePaymentsListQuery/)
  assert.match(drawer, /useRequestPaymentReversalMutation/)
  assert.match(drawer, /payment\.status === 'SUCCEEDED' && !payment\.isReversed/)
})
