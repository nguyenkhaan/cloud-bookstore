import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { test } from 'node:test'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourcePath = (...parts) => path.join(frontendRoot, 'src', ...parts)
const readSource = (...parts) => readFileSync(sourcePath(...parts), 'utf8')
const contains = (source, expected, description) => assert.equal(source.includes(expected), true, description)

test('cash session shift route is wired to live session and ledger queries', () => {
  const servicePath = ['features', 'pos', 'cash-session.service.ts']
  const hookPath = ['features', 'pos', 'cash-session.hook.ts']
  const pagePath = ['features', 'pos', 'pages', 'PosShiftPage.tsx']

  assert.ok(existsSync(sourcePath(...servicePath)))
  assert.ok(existsSync(sourcePath(...hookPath)))

  const page = readSource(...pagePath)
  const service = readSource(...servicePath)
  const hooks = readSource(...hookPath)

  contains(service, '/api/cash-sessions', 'cash session service must call the cash session API')
  contains(hooks, 'cashSessionKeys', 'cash session queries must share cache keys')
  contains(page, 'useCurrentCashSessionQuery', 'shift page must load the current session')
  contains(page, 'useCashSessionEntriesQuery', 'shift page must load cash ledger entries')
  contains(page, 'CashAdjustmentModal', 'shift page must expose audited adjustments')
  contains(page, 'CloseShiftDialog', 'shift page must expose the close workflow')
})

test('POS workspace displays the live cash session and sales invalidate its cache', () => {
  // The header shows the live drawer status through PosCashBadge (spec A2.4).
  const workspace = readSource('features', 'pos', 'pages', 'PosWorkspacePage.tsx') + readSource('features', 'pos', 'components', 'PosCashBadge.tsx')
  const saleHook = readSource('features', 'pos', 'pos-sale.hook.ts')

  assert.equal(workspace.includes('<PosCashBadge'), true, 'POS header must show the cash drawer badge')
  assert.equal(workspace.includes('useCurrentCashSessionQuery'), true, 'POS banner must read the current cash session')
  assert.equal(workspace.includes('Ca đang mở · 08:00 · 18/10/2026'), false, 'POS banner must not show the static shift fixture')
  assert.equal(saleHook.includes('cashSessionKeys.all'), true, 'sale completion must invalidate cash session queries')
})

test('approvals exposes the cash sessions tab and detail review surface', () => {
  const tabPath = ['features', 'approvals', 'components', 'CashSessionApprovalsTable.tsx']
  const drawerPath = ['features', 'approvals', 'components', 'CashSessionApprovalDetailDrawer.tsx']
  const page = readSource('features', 'approvals', 'pages', 'ApprovalsPage.tsx')
  const policy = readSource('features', 'approvals', 'approvals.type.ts')

  assert.ok(existsSync(sourcePath(...tabPath)))
  assert.ok(existsSync(sourcePath(...drawerPath)))
  contains(page, 'Ca két & Chênh lệch', 'approvals page must expose the cash sessions tab')
  contains(policy, 'approvalsCashSessions', 'cash session approvals must have a screen permission')
  contains(readSource(...tabPath), 'Phê duyệt', 'cash session approvals must expose review actions')
  contains(readSource(...drawerPath), 'requestedBy', 'cash adjustment drawer must enforce requester separation')
  contains(readSource(...drawerPath), 'closedBy', 'variance drawer must enforce closer separation')
})
