import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

// Bug: counter boxes (rental days, note counts…) re-filled "1" the moment the field was cleared,
// so typing 7 meant "17" then deleting the 1. useNumberDraft keeps the raw text while typing.
function mountHook(options) {
  const code = ts.transpileModule(
    readFileSync(new URL('../src/components/common/NumberInput/useNumberDraft.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText
  const slots = []
  let cursor = 0
  const React = {
    useState(initial) {
      const i = cursor++
      if (!(i in slots)) slots[i] = initial
      return [slots[i], (next) => { slots[i] = next }]
    },
  }
  const exports = {}
  vm.runInNewContext(code, { exports, require: () => React })
  const state = { value: options.value, calls: [] }
  const render = () => {
    cursor = 0
    return exports.useNumberDraft({ ...options, value: state.value, onValueChange: (v) => { state.calls.push(v); state.value = v } })
  }
  const type = (raw) => render().onChange({ target: { value: raw } })
  const blur = () => render().onBlur()
  return { state, type, blur, shown: () => render().value }
}

test('a number field can be cleared and retyped without the old value coming back', () => {
  const field = mountHook({ value: 1, min: 1, max: 14 })
  field.type('')
  assert.equal(field.shown(), '')
  assert.deepEqual(field.state.calls, [], 'an empty field is not committed while typing')
  field.type('7')
  assert.equal(field.shown(), '7')
  assert.equal(field.state.value, 7)
})

test('typing past the max commits the max; blur redraws the committed value', () => {
  const field = mountHook({ value: 3, min: 1, max: 14 })
  field.type('20')
  assert.equal(field.state.value, 14)
  assert.equal(field.shown(), '20', 'what was typed stays until focus leaves')
  field.blur()
  assert.equal(field.shown(), '14')
})

test('leaving the field empty or below min falls back to min on blur', () => {
  const empty = mountHook({ value: 5, min: 1 })
  empty.type('')
  empty.blur()
  assert.equal(empty.state.value, 1)
  assert.equal(empty.shown(), '1')

  const notes = mountHook({ value: 4, min: 0 })
  notes.type('')
  notes.blur()
  assert.equal(notes.state.value, 0)
})

test('integer fields drop decimals; decimal fields keep them', () => {
  const days = mountHook({ value: 1, min: 1 })
  days.type('2.7')
  assert.equal(days.state.value, 2)
  const pct = mountHook({ value: 10, min: 0, max: 100, integer: false })
  pct.type('12.5')
  assert.equal(pct.state.value, 12.5)
})

test('counter boxes that used to clamp while typing now use NumberInput/NumberField', () => {
  const read = (p) => readFileSync(new URL(`../src/features/${p}`, import.meta.url), 'utf8')
  assert.match(read('pos/components/PosRentalPanel.tsx'), /<NumberField\s+label=\{maxRentalDays/)
  assert.match(read('pos/components/CashCountPanel.tsx'), /<NumberInput\s+aria-label=\{`Số tờ mệnh giá/)
  assert.match(read('pos/components/DamageReviewModal.tsx'), /<NumberField\s+label="Tỷ lệ bồi thường/)
  assert.match(read("pos/components/buyback/PosBuybackEvaluatorCard.tsx"), /<MoneyField\s+label="Giá bìa tham chiếu/)
  assert.match(read('catalog/components/stock-receipts/StockReceiptCatalogCard.tsx'), /onValueChange=\{\(quantity\) =>/)
  for (const file of ['RentalPolicySettings', 'MembershipTierSettings', 'IntegrationSettings']) {
    assert.doesNotMatch(read(`settings/components/${file}.tsx`), /Number\((e|event)\.target\.value\)/, file)
  }
})
