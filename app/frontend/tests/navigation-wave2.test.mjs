import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

// Spec: docs/specs/UX-2026-12-27-counter-ia-overhaul.md — Đợt 2 phần A (A2.1–A2.5), PDR-012 §5.
const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = (...parts) => readFileSync(path.join(frontendRoot, 'src', ...parts), 'utf8')

async function loadNavigation(t) {
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  t.after(() => server.close())
  return server.ssrLoadModule('/src/components/layout/Sidebar/navigation.ts')
}

test('A2.3 sidebar groups workspaces by task, worded for the role', async (t) => {
  const nav = await loadNavigation(t)
  const sectionIds = (role) => nav.visibleNavSectionsFor(role).map((section) => section.id)

  assert.deepEqual(sectionIds('ADMIN'), ['main', 'counter', 'stock', 'customers', 'admin'])
  assert.deepEqual(sectionIds('CASHIER'), ['main', 'counter', 'stock', 'customers', 'mine', 'reference'])
  assert.deepEqual(sectionIds('INVENTORY_MANAGER'), ['main', 'counter', 'stock', 'customers', 'mine', 'reference'])

  const admin = nav.visibleNavSectionsFor('ADMIN').find((section) => section.id === 'admin')
  assert.equal(admin.label, 'Quản trị')
  assert.deepEqual(admin.entries.map((entry) => entry.label ?? entry.item), ['Việc cần duyệt', 'Nhân sự & lương', 'reports', 'audit', 'settings'])

  const mine = nav.visibleNavSectionsFor('CASHIER').find((section) => section.id === 'mine')
  assert.deepEqual(mine.entries.map((entry) => entry.label), ['Ca làm & lương', 'Yêu cầu đã gửi'])
  assert.deepEqual(mine.entries[0].children.map((child) => child.label), ['Lịch ca', 'Chấm công', 'Đơn từ', 'Phiếu lương'])

  // Visibility still follows screen access: the cashier never sees warehouse or admin-only screens.
  const cashierItems = nav.visibleNavSectionsFor('CASHIER').flatMap((section) => section.entries.map((entry) => entry.item))
  assert.equal(cashierItems.includes('warehouse'), false)
  assert.equal(cashierItems.includes('audit'), false)
})

test('A2.3/A2.4 counter children are real URLs and respect each task permission', async (t) => {
  const nav = await loadNavigation(t)
  const counterChildren = (role) => nav.visibleNavSectionsFor(role)
    .find((section) => section.id === 'counter').entries[0].children.map((child) => child.href)

  assert.deepEqual(counterChildren('CASHIER'), [
    '/pos/sale', '/pos/rental', '/pos/rentals', '/pos/buyback', '/pos/cash', '/pos/history', '/pos/customer-display',
  ])
  // The warehouse role only buys back used books at the counter.
  assert.deepEqual(counterChildren('INVENTORY_MANAGER'), ['/pos/buyback'])
  const sidebar = source('components', 'layout', 'Sidebar', 'Sidebar.tsx')
  assert.match(sidebar, /target="_blank" rel="noopener noreferrer"/)
  assert.match(sidebar, /\(mở cửa sổ mới\)/)
  assert.doesNotMatch(sidebar, /Không gian làm việc|bg-linear-to-b/)
})

test('A2.1/A2.2 each counter task has a URL; /pos and /pos/shift redirect without loops', () => {
  const routes = source('routes', 'AppRoutes.tsx')
  assert.match(routes, /path="\/pos\/:tab" element=\{<RequireSession><RoleGuard screenId="pos"><PosPage \/>/)
  assert.match(routes, /path="\/pos\/cash" element=\{<RequireSession><RoleGuard screenId="posShift"><PosShiftPage \/>/)
  assert.match(routes, /path="\/pos\/history" element=\{<RequireSession><RoleGuard screenId="posHistory"><PosHistoryPage \/>/)
  const page = source('features', 'pos', 'pages', 'PosPage.tsx')
  // PayOS returns to /pos?paymentId=…; the query must survive the redirect.
  assert.match(page, /to=\{first \? `\$\{posPaths\.tab\(first\)\}\$\{search\}` : fallback\}/)
  assert.match(page, /canRead\('posShift'\) \? posPaths\.cash : canRead\('posHistory'\) \? posPaths\.history : workspacePaths\.overview/)
  assert.match(page, /if \(!isPosTab\(tab\)\)/)
  const policy = source('routes', 'screen-access.policy.ts')
  for (const tab of ['sale', 'rental', 'buyback']) {
    assert.match(policy, new RegExp(`apiPolicy\\('/pos/${tab}'`))
  }
  // Spec A3.4: renewal and return share /pos/rentals.
  assert.match(policy, /posRentals: policy\('\/pos\/rentals'/)
  assert.match(policy, /posShift: apiPolicy\('\/pos\/cash'/)
})

test('A2.4/A2.5 counter header keeps two actions; history and cash drawer have their own pages', () => {
  const workspace = source('features', 'pos', 'pages', 'PosWorkspacePage.tsx')
  for (const moved of ['PosSalesHistoryDrawer', 'PosPaymentHistoryDrawer', 'PaymentReconciliationDrawer', 'customerDisplay', 'Hóa đơn bán', 'Giao dịch thanh toán']) {
    assert.doesNotMatch(workspace, new RegExp(moved), `${moved} is still in the counter header`)
  }
  assert.match(workspace, /<PosCashBadge enabled=\{canOpenCash\} \/>/)
  assert.match(workspace, />\s*Giao dịch mới\s*</)
  assert.match(workspace, /pageHeaderContent=\{\s*<PosWorkspaceTabs/)

  const history = source('features', 'pos', 'pages', 'PosHistoryPage.tsx')
  assert.match(history, /<PosSalesHistoryDrawer variant="page" \/>/)
  assert.match(history, /<PosPaymentHistoryDrawer variant="page" \/>/)
  assert.match(history, /Đối soát PayOS/)

  const cash = source('features', 'pos', 'pages', 'PosShiftPage.tsx')
  assert.match(cash, /<span>Két tiền<\/span>/)
  for (const file of ['PosShiftPage.tsx', 'PosWorkspacePage.tsx', 'PosHistoryPage.tsx']) {
    assert.doesNotMatch(source('features', 'pos', 'pages', file), /Ca làm việc & Két tiền mặt/)
  }
})

test('A2.1 tabs on approvals, customer detail and HR requests are read from the URL', async (t) => {
  for (const file of [
    ['features', 'approvals', 'pages', 'ApprovalsPage.tsx'],
    ['features', 'customers', 'pages', 'CustomerDetailPage.tsx'],
    ['features', 'hr', 'pages', 'HrRequestsPage.tsx'],
  ]) {
    assert.match(source(...file), /useSearchParamState\('tab'\)/, file.join('/'))
  }

  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  t.after(() => server.close())
  const { useSearchParamState } = await server.ssrLoadModule('/src/hooks/useSearchParamState.ts')
  const { MemoryRouter } = await import('react-router-dom')
  function Probe() {
    const [tab] = useSearchParamState('tab')
    return React.createElement('output', null, tab ?? 'none')
  }
  const render = (url) => renderToStaticMarkup(
    React.createElement(MemoryRouter, { initialEntries: [url] }, React.createElement(Probe)))
  assert.equal(render('/approvals?tab=cash-sessions&page=2'), '<output>cash-sessions</output>')
  assert.equal(render('/approvals'), '<output>none</output>')
})
