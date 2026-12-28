import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readSource = (...parts) => readFileSync(path.join(frontendRoot, 'src', ...parts), 'utf8')

test('stock receipts uses the single shared flat header tab bar from WarehouseWorkspace', () => {
  const page = readSource('features', 'catalog', 'pages', 'StockReceiptsPage.tsx')
  const workspace = readSource('features', 'catalog', 'components', 'WarehouseWorkspace.tsx')

  assert.doesNotMatch(page, /pageHeaderContent=/)
  assert.doesNotMatch(page, /StockReceiptStepTabs/)
  assert.doesNotMatch(page, /<Check className=/)
  assert.match(workspace, /aria-label="Điều hướng NCC và Kho"/)
  assert.match(workspace, /border-b-2/)
  assert.match(workspace, /pageHeaderContent=\{headerTabs\}/)
})
