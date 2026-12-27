import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

// Spec UX-2026-12-27 A4.6: one source for shared counter parts; no POS panel over 400 lines.
const pos = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'features', 'pos')
const read = (...parts) => readFileSync(path.join(pos, ...parts), 'utf8')

test('no POS panel is longer than 400 lines; logic lives in its hook', () => {
  for (const [panel, hook] of [
    ['PosSalePanel.tsx', 'usePosSale'], ['PosRentalPanel.tsx', 'usePosRental'], ['PosBuybackPanel.tsx', 'usePosBuyback'],
    ['PosReturnPanel.tsx', 'usePosReturn'], ['PosRenewalPanel.tsx', null],
  ]) {
    const source = read('components', panel)
    const lines = source.split('\n').length
    assert.ok(lines <= 400, `${panel} has ${lines} lines`)
    if (hook) assert.match(source, new RegExp(`= ${hook}\\(`), `${panel} reads its state from ${hook}`)
  }
})

test('sale and rental share the customer picker, cart group, copy picker and checkout panel', () => {
  for (const panel of ['PosSalePanel.tsx', 'PosRentalPanel.tsx']) {
    const source = read('components', panel)
    assert.match(source, /<CartLineGroup\b/, `${panel} uses CartLineGroup`)
    assert.match(source, /<PosCustomerCombobox\b/, `${panel} uses the shared customer picker`)
    assert.match(source, /<PosPaymentPanel\b/, `${panel} uses the shared checkout summary`)
    assert.doesNotMatch(source, /<EditionCopyPicker\b|<GroupQuantityActions\b/, `${panel} leaves copy picking to CartLineGroup`)
  }
  const group = read('components', 'shared', 'CartLineGroup.tsx')
  assert.match(group, /<EditionCopyPicker\b/)
  assert.match(group, /<GroupQuantityActions\b/)
})
