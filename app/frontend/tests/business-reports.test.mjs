import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

let server, config, policy, service, client
before(async () => {
  server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  config = await server.ssrLoadModule('/src/features/reports/business-reports.config.ts')
  policy = await server.ssrLoadModule('/src/routes/screen-access.policy.ts')
  service = await server.ssrLoadModule('/src/features/reports/reports.service.ts')
  client = await server.ssrLoadModule('/src/api/client.ts')
})
after(async () => server?.close())

test('every business report is Admin-only and follows its API permission', () => {
  for (const [screen, permission] of [
    ['reportsSales', 'Reports.GetSalesReport'], ['reportsRentals', 'Reports.GetRentalsReport'],
    ['reportsInventory', 'Reports.GetInventoryReport'], ['reportsStaffCash', 'Reports.GetStaffCashReport'],
  ]) {
    assert.equal(policy.resolveEffectiveScreenAccess(screen, 'ADMIN', new Set([permission]), 'ready'), 'R')
    assert.equal(policy.resolveEffectiveScreenAccess(screen, 'ADMIN', new Set(), 'ready'), 'N')
    for (const role of ['CASHIER', 'INVENTORY_MANAGER'])
      assert.equal(policy.resolveEffectiveScreenAccess(screen, role, new Set([permission]), 'ready'), 'N')
  }
})

test('report metrics distinguish deposits, fees, paid salaries, cash and missing data', () => {
  const all = Object.values(config.businessReportConfig).flatMap(report => report.views)
  assert.equal(all.length, 11)
  assert.deepEqual(all.filter(view => view.snapshot).map(view => view.value), ['overdue', 'stock'])
  assert.equal(config.formatReportMetric(null, 'money'), '—')
  assert.equal(config.formatReportMetric(0, 'money'), '0đ')
  assert.match(all.find(view => view.value === 'extensions').note, /dự kiến/)
  assert.equal(all.find(view => view.value === 'settlements').metrics.length, 6)
  assert.equal(all.find(view => view.value === 'payroll').metrics[3].label, 'Chưa trả')
})

test('report service sends filters and pages to server and keeps real errors', async () => {
  const original = client.privateClient.get
  let requested
  try {
    client.privateClient.get = async (url, options) => { requested = { url, options }; return { data: { view: 'sales' } } }
    const filters = { from: '2026-12-01', to: '2026-12-22', title: 'Conan', category: 'Truyện', employee: 'Mai', page: 2, pageSize: 20 }
    await service.getBusinessReport('sales', filters)
    assert.equal(requested.url, '/reports/sales')
    assert.deepEqual(requested.options.params, filters)
    client.privateClient.get = async () => { throw new Error('Không có kết nối') }
    await assert.rejects(service.getBusinessReport('sales', filters), /Không có kết nối/)
  } finally { client.privateClient.get = original }
})

test('report page has explicit loading/error/retry, server totals and source detail', () => {
  const source = readFileSync(new URL('../src/features/reports/pages/BusinessReportPage.tsx', import.meta.url), 'utf8')
  assert.match(source, /useBusinessReportQuery/)
  assert.match(source, /Tổng toàn bộ kết quả lọc/)
  assert.match(source, /data\.totals\[metric.key\]/)
  assert.match(source, /onRetry=/)
  assert.match(source, /useReportSourceQuery/)
  assert.match(source, /triggerRef=\{sourceTrigger\}/)
  assert.match(source, /Dữ liệu hiện tại lúc/)
})
