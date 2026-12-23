import assert from 'node:assert/strict'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { createServer } from 'vite'

const require = createRequire(import.meta.url)

function resolvePlaywrightModule() {
  const explicit = process.env.PLAYWRIGHT_MODULE?.trim()
  if (explicit) {
    return require.resolve(explicit)
  }

  try {
    return require.resolve('playwright')
  } catch {
    // Fall through to local npx and bun caches.
  }

  const home = homedir()
  const npxRoot = path.join(home, '.npm', '_npx')
  if (existsSync(npxRoot)) {
    const candidates = readdirSync(npxRoot)
      .map((entry) => path.join(npxRoot, entry, 'node_modules', 'playwright'))
      .filter((candidate) => existsSync(candidate))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    if (candidates.length > 0) {
      return require.resolve(candidates[0])
    }
  }

  const bunCacheRoot = path.join(home, '.bun', 'install', 'cache')
  if (existsSync(bunCacheRoot)) {
    const candidates = readdirSync(bunCacheRoot)
      .filter((entry) => entry === 'playwright' || entry.startsWith('playwright@'))
      .map((entry) => path.join(bunCacheRoot, entry))
      .filter((candidate) => existsSync(path.join(candidate, 'package.json')))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    if (candidates.length > 0) {
      return require.resolve(candidates[0])
    }
  }

  throw new Error(
    'Playwright module not found. Run `npm install --no-save playwright && npx playwright install chromium` or set PLAYWRIGHT_MODULE (and optionally CHROMIUM_PATH) to run renewal browser regressions.',
  )
}

function resolveChromiumPath() {
  const explicit = process.env.CHROMIUM_PATH?.trim()
  if (explicit) {
    return explicit
  }

  const cacheRoot = path.join(homedir(), '.cache', 'ms-playwright')
  if (!existsSync(cacheRoot)) {
    return undefined
  }

  const chromiumDirs = readdirSync(cacheRoot)
    .filter((entry) => entry.startsWith('chromium-'))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  for (const dir of chromiumDirs) {
    for (const rel of [
      path.join('chrome-linux64', 'chrome'),
      path.join('chrome-linux', 'chrome'),
    ]) {
      const candidate = path.join(cacheRoot, dir, rel)
      if (existsSync(candidate)) {
        return candidate
      }
    }
  }

  const shellDirs = readdirSync(cacheRoot)
    .filter((entry) => entry.startsWith('chromium_headless_shell-'))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  for (const dir of shellDirs) {
    for (const rel of [
      path.join('chrome-headless-shell-linux64', 'chrome-headless-shell'),
      path.join('chrome-linux', 'headless_shell'),
    ]) {
      const candidate = path.join(cacheRoot, dir, rel)
      if (existsSync(candidate)) {
        return candidate
      }
    }
  }

  return undefined
}

const playwrightModulePath = resolvePlaywrightModule()
const { chromium } = require(playwrightModulePath)
const { expect } = createRequire(playwrightModulePath)('playwright/test')

describe('renewal browser regressions', () => {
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
    const executablePath = resolveChromiumPath()
    browser = await chromium.launch(executablePath ? { executablePath } : {})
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
    await expect(panel.first).toContainText('04/02/2030')
    assert.deepEqual(requestBody, { daysAdded: 3, note: 'Confirm this draft' })
    await expect(panel.second).toBeVisible()
    await expect(panel.scanner).toBeEmpty()
    await expect(panel.note).toBeEmpty()
    await expect(panel.note).toBeDisabled()
    await expect(panel.days).toHaveText('1 ngày')
    await expect(panel.days).toBeDisabled()
    await expect(panel.due).toHaveValue('\u2014')
    await expect(panel.submit).toBeDisabled()
    const toast = panel.page.locator('.Toastify__toast')
    await expect(toast).toHaveCount(1)
    await expect(toast).toContainText(/^Đã gia hạn phiếu RENT-FIRST thêm 3 ngày \(hạn mới: .*04\/02\/2030\)\.$/)
    const renewalCard = panel.page.getByRole('heading', { name: 'Gia hạn tại quầy' }).locator('xpath=ancestor::section[1]')
    await expect(renewalCard.getByText(/Đã gia hạn phiếu/)).toHaveCount(0)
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
