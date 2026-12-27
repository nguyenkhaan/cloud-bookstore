import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'
import { withPanelParts } from './support/pos-panel-source.mjs'

// Spec: docs/specs/BOOK-004-BOOK-006-pos-stock-lookup.md
const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = (...parts) => withPanelParts(path.join(...parts), readFileSync(path.join(frontendRoot, 'src', ...parts), 'utf8'))

test('availability services call the copy search and edition availability endpoints', async (t) => {
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  t.after(() => server.close())
  const { privateClient } = await server.ssrLoadModule('/src/api/client.ts')
  const { searchAvailableCopies, getEditionAvailability } = await server.ssrLoadModule('/src/features/catalog/catalog.service.ts')

  const calls = []
  t.mock.method(privateClient, 'get', async (url, config) => {
    calls.push({ url, params: config?.params })
    if (url === '/editions/available-copies') {
      return { data: [{ copyId: 'c1', copyBarcode: 'BC-000003', editionAvailableForSale: 4, editionAvailableForRental: 2 }] }
    }
    return { data: { editionId: 'e1', availableForSale: 1, availableForRental: 2, copies: [] } }
  })

  const copies = await searchAvailableCopies('bc-00', 'SALE')
  assert.deepEqual(calls[0], { url: '/editions/available-copies', params: { Search: 'bc-00', Channel: 'SALE', Limit: 8 } })
  assert.equal(copies[0].copyBarcode, 'BC-000003')

  await getEditionAvailability('e 1', 'RENTAL')
  assert.deepEqual(calls[1], { url: '/editions/e%201/availability', params: { channel: 'RENTAL' } })

  await getEditionAvailability('e1')
  assert.deepEqual(calls[2], { url: '/editions/e1/availability', params: {} })
})

test('scanner becomes a combobox only with a suggest channel and stays plain without providers', async (t) => {
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  t.after(() => server.close())
  const { PosScannerField } = await server.ssrLoadModule('/src/features/pos/components/PosScannerField.tsx')

  const render = (props) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    try {
      // No PermissionsProvider on purpose: return/renewal render the plain scanner without it.
      return renderToStaticMarkup(React.createElement(QueryClientProvider, { client },
        React.createElement(PosScannerField, { label: 'Quét CopyBarcode bản sách', placeholder: 'Quét mã', onScan: () => undefined, ...props })))
    } finally {
      client.clear()
    }
  }

  const combobox = render({ suggestChannel: 'SALE' })
  assert.match(combobox, /role="combobox"/)
  assert.match(combobox, /aria-expanded="false"/)
  assert.match(combobox, /aria-autocomplete="list"/)
  assert.match(combobox, /autoComplete="off"|autocomplete="off"/)

  assert.doesNotMatch(render({}), /role="combobox"/)
  assert.doesNotMatch(render({ suggestChannel: 'RENTAL', disabled: true }), /role="combobox"/)
})

test('combobox lists transactable copies, supports keyboard choice, and refreshes after each add', () => {
  const field = source('features', 'pos', 'components', 'PosScannerField.tsx')

  assert.match(field, /useAvailableCopySearchQuery\(\s*debouncedValue,\s*suggestChannel \?\? 'SALE',\s*suggestionsEnabled && isOpen,\s*\)/)
  assert.match(field, /role="listbox"/)
  assert.match(field, /role="option"/)
  assert.match(field, /aria-selected=\{index === activeIndex\}/)
  assert.match(field, /event\.key === 'ArrowDown' \|\| event\.key === 'ArrowUp'/)
  assert.match(field, /event\.key === 'Escape'/)
  assert.match(field, /if \(activeOption\) chooseOption\(activeOption\)\s*else void submit\(value\)/)
  assert.match(field, /onMouseDown=\{\(event\) => event\.preventDefault\(\)\}/)
  assert.match(field, /Còn \{optionCount\(option\)\} bản \{channelWord\} được/)
  assert.match(field, /Không có bản nào \$\{channelWord\} được khớp/)
  assert.match(field, /invalidateQueries\(\{ queryKey: catalogQueryKeys\.availabilityAll \}\)/)
})

test('sale and rental scanners enable suggestions for their own channel; return/renewal stay plain', () => {
  const sale = source('features', 'pos', 'components', 'PosSalePanel.tsx')
  const rental = source('features', 'pos', 'components', 'PosRentalPanel.tsx')
  const ret = source('features', 'pos', 'components', 'PosReturnPanel.tsx')
  const renewal = source('features', 'pos', 'components', 'PosRenewalPanel.tsx')

  for (const panel of [sale, rental]) {
    assert.match(panel, /const canSuggestCopies = usePermissions\(\)\.can\('Editions\.SearchAvailableCopies'\)/)
  }
  assert.match(sale, /<PosScannerField[\s\S]*?suggestChannel=\{canSuggestCopies \? 'SALE' : undefined\}[\s\S]*?onScan=\{handleScanCopy\}/)
  assert.match(rental, /<PosScannerField[\s\S]*?suggestChannel=\{canSuggestCopies \? 'RENTAL' : undefined\}[\s\S]*?onScan=\{handleScanCopy\}/)
  assert.doesNotMatch(ret + renewal, /suggestChannel/)
  assert.doesNotMatch(sale + rental, /PosStockLookup/)
})

test('edition page shows whole-edition sale and rental counts instead of a per-page count', () => {
  const page = source('features', 'catalog', 'pages', 'EditionDetailPage.tsx')

  assert.match(page, /useEditionAvailabilityQuery\(editionId, undefined, canReadAvailability\)/)
  assert.match(page, /can\('Editions\.GetEditionAvailability'\)/)
  assert.match(page, /Bán được <strong[^>]*>\{availabilityQuery\.data\.availableForSale\}/)
  assert.match(page, /Thuê được <strong[^>]*>\{availabilityQuery\.data\.availableForRental\}/)
  assert.doesNotMatch(page, /sẵn sàng trang này/)
})
