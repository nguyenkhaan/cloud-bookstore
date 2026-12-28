import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { withPanelParts } from './support/pos-panel-source.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const readSrc = (...parts) => withPanelParts(path.join(...parts), readFileSync(path.resolve(__dirname, '..', 'src', ...parts), 'utf8'))

test('catalog list pages use server-side pagination instead of 20-row truncation (U1)', () => {
  const seriesPage = readSrc('features', 'catalog', 'pages', 'SeriesListPage.tsx')
  const titlePage = readSrc('features', 'catalog', 'pages', 'TitleListPage.tsx')
  const titleDetail = readSrc('features', 'catalog', 'pages', 'TitleDetailPage.tsx')
  const editionDetail = readSrc('features', 'catalog', 'pages', 'EditionDetailPage.tsx')

  assert.match(seriesPage, /useSeriesPageQuery/)
  assert.match(seriesPage, /<CatalogPagination/)

  assert.match(titlePage, /useTitlesPageQuery/)
  assert.match(titlePage, /<CatalogPagination/)
  assert.match(titlePage, /onSearchChange=\{setSeriesSearch\}/)

  assert.match(titleDetail, /useEditionsPageQuery/)
  assert.match(titleDetail, /<CatalogPagination/)

  assert.match(editionDetail, /useBookCopiesPageQuery/)
  assert.match(editionDetail, /<CatalogPagination/)
})

test('SelectBox supports server typeahead and buyback/stock-receipts remove 100-edition cap (U1, U2)', () => {
  const selectBox = readSrc('components', 'common', 'SelectBox', 'SelectBox.tsx')
  const titleEditor = readSrc('features', 'catalog', 'components', 'TitleEditorDialog.tsx')
  const inventoryCheck = readSrc('features', 'catalog', 'pages', 'InventoryCheckPage.tsx')
  const inventoryControls = readSrc('features', 'catalog', 'components', 'inventory-check', 'InventoryCatalogControls.tsx')
  const stockReceipts = readSrc('features', 'catalog', 'pages', 'StockReceiptsPage.tsx')
  const stockReceiptsWorkflow = readSrc('features', 'catalog', 'components', 'stock-receipts', 'useStockReceiptWorkflow.ts')
  const buybackPanel = readSrc('features', 'pos', 'components', 'PosBuybackPanel.tsx')

  assert.match(selectBox, /onSearchChange\?: \(query: string\) => void/)
  assert.match(titleEditor, /onSearchChange=\{setSeriesSearch\}/)
  assert.match(inventoryCheck, /onChangeSeriesSearch=\{catalog\.setSeriesSearch\}/)
  assert.match(inventoryControls, /onSearchChange=\{onChangeSeriesSearch\}/)

  assert.doesNotMatch(stockReceipts, /useAllEditionsQuery/)
  assert.doesNotMatch(stockReceiptsWorkflow, /useAllEditionsQuery/)
  assert.match(stockReceiptsWorkflow, /useEditionsPageQuery/)
  assert.match(stockReceipts, /onChangeEditionSearch=\{workflow\.setEditionSearch\}/)

  assert.doesNotMatch(buybackPanel, /listAllEditions/)
  assert.match(buybackPanel, /useEditionsPageQuery/)
  assert.match(buybackPanel, /onChangeEditionSearch=\{setEditionSearch\}/)
})
