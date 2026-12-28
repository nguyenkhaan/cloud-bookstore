import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { withPanelParts } from './support/pos-panel-source.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const readSrc = (...parts) => withPanelParts(path.join(...parts), readFileSync(path.resolve(__dirname, '..', 'src', ...parts), 'utf8'))

test('POS buyback removes ManagerPin bypass and editions[0] fallback (B1, B2)', () => {
  const panel = readSrc('features', 'pos', 'components', 'PosBuybackPanel.tsx')
  const sidebar = readSrc('features', 'pos', 'components', 'buyback', 'PosBuybackSummarySidebar.tsx')
  const api = readSrc('features', 'pos', 'components', 'buyback', 'pos-buyback.api.ts')

  // B1: no fake manager PIN input or payload field
  assert.doesNotMatch(panel, /managerPin|ManagerPin/)
  assert.doesNotMatch(sidebar, /managerPin|ManagerPin|buyback-manager-pin|PIN 4 số/)
  assert.doesNotMatch(api, /managerPin|ManagerPin/)

  // B2: no fallback to editions[0] when selecting or adding a buyback line
  assert.doesNotMatch(panel, /editions\[0\]/)
  assert.match(panel, /if \(!selectedEditionId\)/)
  assert.match(panel, /lines\.some\(\(l\) => !l\.editionId\)/)

  // B4: no 80000 fallback cover price or * 1.4 auto expected selling price fabrication
  assert.doesNotMatch(panel, /:\s*80000\b/)
  assert.doesNotMatch(panel, /\*\s*1\.4\b/)
})
