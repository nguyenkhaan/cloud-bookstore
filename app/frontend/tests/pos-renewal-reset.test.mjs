import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

let viteServer
let PosRenewalPanel
let renewalUtils

before(async () => {
  viteServer = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true },
  })
  ;({ PosRenewalPanel } = await viteServer.ssrLoadModule('/src/features/pos/components/PosRenewalPanel.tsx'))
  renewalUtils = await viteServer.ssrLoadModule('/src/features/pos/pos-rental.utils.ts')
})

after(async () => {
  await viteServer?.close()
})

test('the renewal form starts disabled with a valid one-day value and no draft', () => {
  const html = renderToStaticMarkup(
    createElement(QueryClientProvider, { client: new QueryClient() }, createElement(PosRenewalPanel)),
  )

  assert.match(html, /<button[^>]*disabled=""[^>]*>\s*<span[^>]*>1 ngày<\/span>/)
  assert.match(html, /<input(?=[^>]*readOnly="")(?=[^>]*value="\u2014")[^>]*>/i)
  assert.match(html, /<input(?=[^>]*placeholder="VD: Khách gia hạn trực tiếp tại quầy")(?=[^>]*disabled="")(?=[^>]*value="")[^>]*>/)
  assert.match(html, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*Xác nhận gia hạn/)
})

test('the default renewal duration is at most seven days and never exceeds the policy', () => {
  const { resolveDefaultRenewalDays } = renewalUtils

  assert.equal(resolveDefaultRenewalDays(), 1)
  assert.equal(resolveDefaultRenewalDays(0), 1)
  assert.equal(resolveDefaultRenewalDays(-2), 1)
  assert.equal(resolveDefaultRenewalDays(4), 4)
  assert.equal(resolveDefaultRenewalDays(7), 7)
  assert.equal(resolveDefaultRenewalDays(10), 7)
})

test('the chosen duration is preserved within the policy and clamped otherwise', () => {
  const { clampRenewalDays } = renewalUtils

  assert.equal(clampRenewalDays(3, 7), 3)
  assert.equal(clampRenewalDays(7, 4), 4)
  assert.equal(clampRenewalDays(0, 7), 1)
  assert.equal(clampRenewalDays(3), 1)
  assert.equal(clampRenewalDays(3, 0), 1)
  assert.equal(clampRenewalDays(3, -2), 1)
  assert.equal(clampRenewalDays(NaN, 7), 1)
  assert.equal(clampRenewalDays(Infinity, 7), 1)
})
