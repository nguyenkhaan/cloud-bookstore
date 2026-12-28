import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  isLikelyIsbn,
  isValidIsbn10,
  isValidIsbn13,
  metadataSourceLabel,
  normalizeIsbnInput,
} from '../src/features/catalog/isbn-lookup.utils.ts'
import { withPanelParts } from './support/pos-panel-source.mjs'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = (...parts) => withPanelParts(path.join(...parts), readFileSync(path.join(frontendRoot, 'src', ...parts), 'utf8'))

test('isbn lookup utils normalize and validate ISBN-10 and ISBN-13 inputs', () => {
  assert.equal(normalizeIsbnInput('978-0-13-235088-4'), '9780132350884')
  assert.equal(normalizeIsbnInput('0-8044-2957-x'), '080442957X')
  assert.equal(isValidIsbn13('9780132350884'), true)
  assert.equal(isValidIsbn13('9780132350885'), false)
  assert.equal(isValidIsbn13('9770132350884'), false)
  assert.equal(isValidIsbn10('0306406152'), true)
  assert.equal(isValidIsbn10('080442957X'), true)
  assert.equal(isValidIsbn10('0306406153'), false)

  assert.equal(isLikelyIsbn('978-0-13-235088-4'), true)
  assert.equal(isLikelyIsbn('0-8044-2957-x'), true)
  assert.equal(isLikelyIsbn('Doraemon tập 1'), false)
  assert.equal(isLikelyIsbn('12345'), false)

  assert.equal(metadataSourceLabel('GOOGLE_BOOKS'), 'Google Books')
  assert.equal(metadataSourceLabel('OPEN_LIBRARY'), 'Open Library')
  assert.equal(metadataSourceLabel('MANUAL'), 'Nhập thủ công')
  assert.equal(metadataSourceLabel(null), 'Nhập thủ công')
})

test('catalog service and hooks expose ISBN lookup and local ISBN search helpers', () => {
  const catalogService = source('features', 'catalog', 'catalog.service.ts')
  const catalogHook = source('features', 'catalog', 'catalog.hook.ts')

  assert.match(catalogService, /export async function listEditionsByIsbn\b/)
  assert.match(catalogService, /export async function lookupEditionByIsbn\b/)
  assert.match(catalogService, /\/isbn-lookup\/\$\{encodeURIComponent\(isbn\)\}/)
  assert.match(catalogHook, /export function useLookupEditionByIsbnMutation\b/)
})

test('EditionEditorDialog supports ISBN lookup, metadataSource tracking, and manual fallback', () => {
  const dialog = source('features', 'catalog', 'components', 'EditionEditorDialog.tsx')

  assert.match(dialog, /useLookupEditionByIsbnMutation/)
  assert.match(dialog, /listEditionsByIsbn/)
  assert.match(dialog, /IsbnCandidateList/)
  assert.match(dialog, /Áp dụng gợi ý/)
  assert.match(dialog, /metadataSource/)
  assert.match(dialog, /Chuyển về thủ công/)
  assert.match(dialog, /Kiểm tra lại NXB, năm, lần in, định dạng và giá bìa/)
})

test('StockReceiptsPage integrates inline ISBN lookup and registration modal', () => {
  const page = source('features', 'catalog', 'pages', 'StockReceiptsPage.tsx')
  const workflow = source('features', 'catalog', 'components', 'stock-receipts', 'useStockReceiptWorkflow.ts')
  const catalogCard = source('features', 'catalog', 'components', 'stock-receipts', 'StockReceiptCatalogCard.tsx')

  assert.match(page, /IsbnEditionRegisterModal/)
  assert.match(workflow, /isLikelyIsbn/)
  assert.match(catalogCard, /Tra cứu ISBN \/ Google Books/)
  assert.match(page, /canCreateTitle/)
  assert.match(page, /onEditionRegistered=/)
  assert.match(page, /onSelectLocalEdition=/)
})

test('PosBuybackPanel and evaluator card integrate local multi-edition + external lookup with permission-gated registration', () => {
  const panel = source('features', 'pos', 'components', 'PosBuybackPanel.tsx')
  const card = source('features', 'pos', 'components', 'buyback', 'PosBuybackEvaluatorCard.tsx')

  assert.match(panel, /isLikelyIsbn/)
  assert.match(panel, /listEditionsByIsbn/)
  assert.match(panel, /lookupEditionByIsbn/)
  assert.match(panel, /IsbnEditionRegisterModal/)
  assert.match(panel, /can\('Editions\.CreateEdition'\)/)
  assert.match(card, /IsbnCandidateList/)
  assert.match(card, /Áp dụng để định giá/)
  assert.match(card, /Đăng ký vào danh mục/)
  assert.match(card, /canRegisterCatalogEdition/)
  assert.doesNotMatch(panel, /\b(SCR|MOD|DRAWER)-[A-Z0-9-]+/)
  assert.doesNotMatch(card, /\b(SCR|MOD|DRAWER)-[A-Z0-9-]+/)
})
