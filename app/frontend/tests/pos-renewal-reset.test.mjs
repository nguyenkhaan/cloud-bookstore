import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { after, before, describe, test } from 'node:test'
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

const playwrightModule = process.env.PLAYWRIGHT_MODULE

if (playwrightModule) describe('renewal browser regressions', () => {
  const require = createRequire(import.meta.url)
  const { chromium } = require(playwrightModule)
  const { expect } = createRequire(require.resolve(playwrightModule))('playwright/test')
  let server
  let browser
  let origin

  before(async () => {
    server = await createServer({
      appType: 'custom',
      define: { 'import.meta.env.VITE_BASE_URL': '""' },
      server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
      plugins: [{
        name: 'renewal-test-page',
        configureServer(testServer) {
          testServer.middlewares.use('/__renewal', async (_request, response, next) => {
            try {
              const html = await testServer.transformIndexHtml('/__renewal', `
                <div id="root"></div>
                <script type="module">
                  import { createElement } from 'react'
                  import { createRoot } from 'react-dom/client'
                  import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
                  import { PosRenewalPanel } from '/src/features/pos/components/PosRenewalPanel.tsx'
                  import { AppToast } from '/src/components/common/Toast/AppToast.tsx'
                  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
                  window.renewalClient = client
                  createRoot(document.getElementById('root')).render(
                    createElement(QueryClientProvider, { client }, createElement(PosRenewalPanel), createElement(AppToast)),
                  )
                </script>`)
              response.setHeader('Content-Type', 'text/html; charset=utf-8')
              response.end(html)
            } catch (error) {
              next(error)
            }
          })
        },
      }],
    })
    await server.listen()
    origin = `http://127.0.0.1:${server.httpServer.address().port}`
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  })

  after(async () => {
    await browser?.close()
    await server?.close()
  })

  const slips = [
    { id: 'first', slipNo: 'RENT-FIRST', maxDays: 7 },
    { id: 'second', slipNo: 'RENT-SECOND', maxDays: 4 },
  ].map((slip) => ({
    ...slip, customerName: 'Khách thử', customerPhone: '0900000000', bookCount: 1,
    isOverdue: false, maxExtensionCountUsed: 0, maxExtensionsAllowed: 2,
    latestDueAt: '2030-02-01T00:00:00Z',
  }))

  function rentalDetail(slip, preview, maxDays = slip.maxDays) {
    return {
      id: slip.id, slipNo: slip.slipNo, status: 'ACTIVE', isOverdue: false, rentDate: '2030-01-24',
      customer: { fullName: slip.customerName, phone: slip.customerPhone, isFlagged: false },
      tier: { name: 'SILVER' }, policy: { extensionDaysPerTime: maxDays, maxExtensions: 2 },
      lines: [{ id: `${slip.id}-line`, copyBarcode: `COPY-${slip.id}`, titleName: 'Sách thử',
        dueAt: slip.latestDueAt, dailyRate: 1000, depositAmount: 100000, totalDays: 7,
        extensionCount: slip.maxExtensionCountUsed }],
      extensions: [], estimatedRentFee: 7000, estimatedExtensionFee: 0,
      previewFeeForRequestedDays: preview == null ? null : preview * 1000,
    }
  }

  async function openPanel(context, { beforeList, extend } = {}) {
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    context.after(() => page.close())
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    let items = slips
    await page.route('**/api/rentals**', async (route) => {
      const url = new URL(route.request().url())
      if (url.pathname === '/api/rentals') {
        const search = url.searchParams.get('Search')
        await beforeList?.(search)
        return route.fulfill({ json: { items: search ? items.filter((item) => item.slipNo === search) : items } })
      }
      const slip = items.find((item) => item.id === url.pathname.split('/')[3])
      if (url.pathname.endsWith('/extensions')) {
        const failure = await extend?.(route.request())
        if (failure) return route.fulfill({ status: 409, json: { message: failure } })
        const updated = { ...slip, maxExtensionCountUsed: 1, latestDueAt: '2030-02-04T00:00:00Z' }
        items = items.map((item) => item.id === updated.id ? updated : item)
        return route.fulfill({ status: 201, json: rentalDetail(updated) })
      }
      const preview = url.searchParams.get('previewDays')
      return route.fulfill({ json: rentalDetail(slip, preview) })
    })
    await page.goto(`${origin}/__renewal`)

    const days = page.getByRole('button', { name: /^Số ngày gia hạn thêm/ })
    return {
      page, errors, days,
      first: page.getByRole('button', { name: /^RENT-FIRST/ }),
      second: page.getByRole('button', { name: /^RENT-SECOND/ }),
      scanner: page.getByRole('textbox', { name: 'Mã phiếu thuê / CopyBarcode / SĐT khách' }),
      note: page.getByRole('textbox', { name: /^Ghi chú gia hạn/ }),
      due: page.getByRole('textbox', { name: 'Hạn trả mới (dự kiến)' }),
      submit: page.getByRole('button', { name: 'Xác nhận gia hạn' }),
      pending: page.getByRole('button', { name: /^Đang xử lý gia hạn/ }),
      async chooseDays(value) {
        await days.click()
        await page.getByRole('option', { name: `${value} ngày`, exact: true }).click()
      },
    }
  }

  test('switches drafts by card and scanner, and resets after a successful extension', async (context) => {
    let requestBody
    const panel = await openPanel(context, { extend: (request) => { requestBody = request.postDataJSON() } })
    await panel.first.click()
    await panel.chooseDays(3)
    await panel.note.fill('Draft for first slip')
    await panel.scanner.fill('Unsubmitted scan')
    await panel.second.click()
    await expect(panel.scanner).toBeEmpty()
    await expect(panel.note).toBeEmpty()
    await expect(panel.days).toHaveText('4 ngày')
    await panel.note.fill('Draft for second slip')
    await panel.scanner.fill('RENT-FIRST')
    await panel.scanner.press('Enter')
    await expect(panel.scanner).toBeEmpty()
    await expect(panel.note).toBeEmpty()
    await expect(panel.days).toHaveText('7 ngày')
    await expect(panel.second).toHaveCount(0)
    await panel.chooseDays(3)
    await panel.note.fill('Confirm this draft')
    await panel.scanner.fill('Leftover scan')
    await panel.submit.click()

    await expect(panel.first).toContainText('Gia hạn 1/2')
    assert.deepEqual(requestBody, { daysAdded: 3, note: 'Confirm this draft' })
    await expect(panel.second).toBeVisible()
    await expect(panel.scanner).toBeEmpty()
    await expect(panel.note).toBeEmpty()
    await expect(panel.note).toBeDisabled()
    await expect(panel.days).toHaveText('1 ngày')
    await expect(panel.days).toBeDisabled()
    await expect(panel.due).toHaveValue('\u2014')
    await expect(panel.submit).toBeDisabled()
    await expect(panel.page.getByText(/^Đã gia hạn phiếu RENT-FIRST thêm 3 ngày/)).toHaveCount(1)
    assert.deepEqual(panel.errors, [])
  })

  test('uses only the stable detail policy when cached fee previews disagree', async (context) => {
    const panel = await openPanel(context)
    const slip = slips[0]
    await panel.page.evaluate(({ id, stable, four, seven }) => {
      const key = ['rentals', 'detail', id]
      window.renewalClient.setQueryData([...key, null], stable)
      window.renewalClient.setQueryData([...key, 4], four)
      window.renewalClient.setQueryData([...key, 7], seven)
    }, { id: slip.id, stable: rentalDetail(slip, null, 4), four: rentalDetail(slip, 4, 7), seven: rentalDetail(slip, 7, 4) })
    await panel.first.click()
    await expect(panel.days).toHaveText('4 ngày')
    await panel.days.click()
    await expect(panel.page.getByRole('option')).toHaveCount(4)
    await panel.page.getByRole('option', { name: '3 ngày', exact: true }).click()
    await expect(panel.days).toHaveText('3 ngày')
    await expect(panel.submit).toBeEnabled()
    assert.deepEqual(panel.errors, [])
  })

  test('locks the current draft during a POST and ignores a lookup that resolves after it fails', { timeout: 15_000 }, async (context) => {
    const scanStarted = Promise.withResolvers()
    const finishScan = Promise.withResolvers()
    const postStarted = Promise.withResolvers()
    const finishPost = Promise.withResolvers()
    const message = 'Gia hạn không thành công.'
    context.after(() => {
      finishPost.resolve()
      finishScan.resolve()
    })
    const panel = await openPanel(context, {
      async beforeList(search) {
        if (search !== 'RENT-SECOND') return
        scanStarted.resolve()
        await finishScan.promise
      },
      async extend(request) {
        postStarted.resolve(request)
        await finishPost.promise
        return message
      },
    })
    await panel.first.click()
    await panel.chooseDays(3)
    await panel.note.fill('Keep this draft')
    await panel.scanner.fill('RENT-SECOND')
    await panel.scanner.press('Enter')
    await scanStarted.promise
    await panel.submit.click()
    const request = await postStarted.promise
    assert.match(request.url(), /\/first\/extensions$/)
    assert.deepEqual(request.postDataJSON(), { daysAdded: 3, note: 'Keep this draft' })
    await expect(panel.pending).toBeDisabled()
    await expect(panel.scanner).toBeDisabled()
    await expect(panel.days).toBeDisabled()
    await expect(panel.note).toBeDisabled()
    await panel.page.evaluate((items) => {
      window.renewalClient.setQueryData(['rentals', 'list', { search: 'RENT-SECOND', status: 'ACTIVE', page: 1, pageSize: 10 }], { items })
    }, [slips[1]])
    await expect(panel.second).toBeDisabled()

    finishPost.resolve()
    await expect(panel.submit).toBeEnabled()
    await expect(panel.page.getByText(message, { exact: true })).toHaveCount(2)
    finishScan.resolve()
    await expect(panel.scanner).toBeEnabled()
    await expect(panel.days).toHaveText('3 ngày')
    await expect(panel.note).toHaveValue('Keep this draft')
    await expect(panel.page.getByText('COPY-first')).toBeVisible()
    await expect(panel.page.getByText(message, { exact: true })).toHaveCount(2)
    assert.deepEqual(panel.errors, [])
  })
})
