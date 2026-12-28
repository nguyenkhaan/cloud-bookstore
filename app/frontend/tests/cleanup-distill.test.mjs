import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = (...parts) => path.join(frontendRoot, 'src', ...parts)
const read = (...parts) => readFileSync(src(...parts), 'utf8')

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : full.endsWith('.tsx') ? [full] : []
  })
}

test('Y2: no hard-coded fallback staff names stand in for the signed-in user', () => {
  for (const file of walk(src('features')).filter((f) => !f.includes(`${path.sep}auth${path.sep}`) && !f.includes(`${path.sep}catalog${path.sep}components${path.sep}CatalogWorkspace`))) {
    const source = readFileSync(file, 'utf8')
    assert.doesNotMatch(source, /session\?\.user \?\? \{ name: '/, `${path.relative(frontendRoot, file)} invents a fallback user`)
    assert.doesNotMatch(source, /Nguyễn Minh Anh/, `${path.relative(frontendRoot, file)} hard-codes a staff name`)
  }
})

test('Y1: emoji and unicode glyphs are not used as interface icons', () => {
  const glyphs = /[\u{1F300}-\u{1FAFF}⚠ⓘ✓✔]/u
  for (const file of walk(src('features')).filter((f) => !/[\\/](auth|landing)[\\/]/.test(f))) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), glyphs, `${path.relative(frontendRoot, file)} uses an emoji/glyph icon`)
  }
})

test('M6: settings show real update info and require a typed change reason', () => {
  const rental = read('features', 'settings', 'components', 'RentalPolicySettings.tsx')
  const tiers = read('features', 'settings', 'components', 'MembershipTierSettings.tsx')
  const integrations = read('features', 'settings', 'components', 'IntegrationSettings.tsx')
  for (const source of [rental, tiers, integrations]) {
    assert.doesNotMatch(source, /01\/10\/2026|18\/10\/2026|Nguyễn Minh Anh/)
    assert.match(source, /useState\(''\)/, 'the change reason starts empty')
  }
  assert.match(rental, /Chưa thay đổi/)
})

test('integrations never show demo IDs, masked fake secrets or fake connection tests', () => {
  const integrations = read('features', 'settings', 'components', 'IntegrationSettings.tsx')
  assert.doesNotMatch(integrations, /DEMO|smtp\.example\.com|comicpos\.example|••••|minh họa|lỗi mẫu/)
  // Connection tests must call the backend; a toast that only claims success is a fake action.
  assert.doesNotMatch(integrations, /Môi trường DEMO|đáp ứng tiêu chuẩn kết nối/)
})

test('Y5/U4/Y3: screen-code file names, the dead bookseries feature and HR mock components are gone', () => {
  assert.equal(existsSync(src('features', 'bookseries')), false)
  for (const name of ['ScrSys01RentalPolicy', 'ScrSys02MembershipTiers', 'ScrSys03RbacMatrix', 'ScrSys04Integrations']) {
    assert.equal(existsSync(src('features', 'settings', 'components', `${name}.tsx`)), false)
  }
  for (const name of ['AdminAttendanceSection', 'ShiftRecordDrawer', 'ShiftDateToolbar', 'ShiftSummaryCards', 'TodayAttendanceCard']) {
    assert.equal(existsSync(src('features', 'hr', 'components', `${name}.tsx`)), false)
  }
  assert.equal(existsSync(src('features', 'hr', 'attendance.data.ts')), false)
})

test('secondary panels open on demand in a dialog instead of occupying the page', () => {
  const alerts = read('features', 'catalog', 'pages', 'StockAlertsPage.tsx')
  assert.match(alerts, /items\.find\(\(i\) => i\.editionId === selectedId\) \?\? null/, 'no edition is pre-selected')
  assert.match(alerts, /<Dialog/)

  const requests = read('features', 'hr', 'pages', 'HrRequestsPage.tsx')
  assert.match(requests, /setIsCreateOpen\(true\)/)
  assert.match(requests, /\{isCreateOpen && \(\s*<CreateHrRequestDialog/)
  assert.match(read('features', 'hr', 'components', 'CreateHrRequestDialog.tsx'), /<Dialog /)
})

test('M8: POS shows no invented policy numbers before the real policy loads', () => {
  assert.doesNotMatch(read('features', 'pos', 'components', 'PosRentalPanel.tsx'), /maxRentalDays \?\? 14/)
  assert.doesNotMatch(read('features', 'pos', 'components', 'PosRenewalPanel.tsx'), /\?\? 7\b/)
  assert.doesNotMatch(read('features', 'pos', 'components', 'PosReturnPanel.tsx'), /gracePeriodHours \?\? 2|latePenaltyRatePct \?\? 150/)
})
