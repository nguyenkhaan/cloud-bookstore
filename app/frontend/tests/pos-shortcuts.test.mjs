import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

// Spec UX-2026-12-27 A4.5: F2 scan, F4 customer, F9 pay, Esc closes, ? lists shortcuts.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = (...parts) => readFileSync(path.join(root, 'src', ...parts), 'utf8')

test('shortcut keys map to counter actions; ? never fires while typing', async (t) => {
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  t.after(() => server.close())
  const { posShortcutFor, isTypingTarget, POS_SHORTCUTS } = await server.ssrLoadModule('/src/features/pos/hooks/pos-shortcuts.ts')
  assert.equal(posShortcutFor({ key: 'F2' }, false), 'scan')
  assert.equal(posShortcutFor({ key: 'F4' }, true), 'customer', 'F-keys type nothing, so they work from a field')
  assert.equal(posShortcutFor({ key: 'F9' }, true), 'pay')
  assert.equal(posShortcutFor({ key: '?' }, false), 'help')
  assert.equal(posShortcutFor({ key: '?' }, true), null)
  assert.equal(posShortcutFor({ key: 'F2', ctrlKey: true }, false), null)
  assert.equal(posShortcutFor({ key: 'F5' }, false), null, 'reload stays the browser’s')
  assert.equal(posShortcutFor({ key: 'a' }, false), null)
  assert.equal(isTypingTarget(null), false)
  assert.equal(isTypingTarget({ isContentEditable: false, closest: (sel) => (sel.includes('input') ? {} : null) }), true)
  assert.deepEqual(POS_SHORTCUTS.map((s) => s.key), ['F2', 'F4', 'F9', 'Esc', '?'])
})

test('panels mark their scan field, customer field and pay button; the page wires the hook', () => {
  assert.match(source('features', 'pos', 'components', 'PosScannerField.tsx'), /data-pos-shortcut="scan"/)
  assert.match(source('features', 'pos', 'components', 'PosCustomerCombobox.tsx'), /data-pos-shortcut="customer"/)
  assert.match(source('features', 'pos', 'components', 'PosPaymentPanel.tsx'), /data-pos-shortcut="pay"\s+disabled=\{disabled \|\| busy\}/)
  assert.match(source('features', 'pos', 'components', 'buyback', 'PosBuybackSummarySidebar.tsx'), /data-pos-shortcut="pay"/)
  const hook = source('features', 'pos', 'hooks', 'usePosShortcuts.ts')
  assert.match(hook, /!el\.hasAttribute\('disabled'\)/, 'F9 never presses a disabled pay button')
  assert.match(hook, /\[role="dialog"\]\[aria-modal="true"\]/, 'an open dialog blocks shortcuts')
  const page = source('features', 'pos', 'pages', 'PosWorkspacePage.tsx')
  assert.match(page, /usePosShortcuts\(\(\) => setShowShortcuts\(true\)\)/)
  assert.match(page, /\{showShortcuts && <PosShortcutsDialog/)
})
