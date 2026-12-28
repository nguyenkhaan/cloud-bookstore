import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = (...parts) => path.join(frontendRoot, 'src', ...parts)
const featureFiles = [
  ['features', 'pos', 'pos-shift.type.ts'],
  ['features', 'pos', 'pages', 'PosShiftPage.tsx'],
  ['features', 'pos', 'components', 'ShiftStatusHeader.tsx'],
  ['features', 'pos', 'components', 'CashSummaryCards.tsx'],
  ['features', 'pos', 'components', 'CashCountPanel.tsx'],
  ['features', 'pos', 'components', 'CashLedgerTable.tsx'],
  ['features', 'pos', 'components', 'CloseShiftDialog.tsx'],
]

function readFeatureFile(parts) {
  return existsSync(src(...parts)) ? readFileSync(src(...parts), 'utf8') : ''
}

test('cash shift contains the operational states and summary', () => {
  for (const parts of featureFiles) {
    assert.ok(existsSync(src(...parts)), `missing src/${parts.join('/')}`)
  }

  const source = featureFiles.map(readFeatureFile).join('\n')
  for (const label of ['Két tiền', 'Tiền đầu ca', 'Tiền lý thuyết', 'Tiền đã kiểm đếm', 'Chênh lệch', 'Kiểm đếm tiền mặt', 'Sổ quỹ ca làm việc']) {
    assert.match(source, new RegExp(label))
  }

  for (const state of ['not-opened', 'open', 'closed', 'variance', 'empty-ledger']) {
    assert.match(source, new RegExp(state))
  }

  assert.match(source, /Giải trình chênh lệch/)
  assert.match(source, /Admin xử lý|Admin duyệt/)
})

test('POS shift UI uses the live cash session data layer', () => {
  const source = featureFiles.map(readFeatureFile).join('\n')
  assert.match(source, /useCurrentCashSessionQuery|useCashSessionEntriesQuery/)
})

test('only historical selection loads detail; current and last closed shifts follow the polled query', () => {
  const page = readFeatureFile(['features', 'pos', 'pages', 'PosShiftPage.tsx'])
  const hook = readFeatureFile(['features', 'pos', 'cash-session.hook.ts'])
  assert.match(page, /useCashSessionQuery\(selectedId\)/)
  assert.match(page, /selectedId \? detail\.data : current\.data\?\.session \?\? lastClosed/)
  assert.match(hook, /current: \(\) => \[\.\.\.cashSessionRoot, 'current'\]/)
  assert.match(hook, /queryKey: cashSessionKeys\.current\(\)[^\n]+refetchInterval: 15_000/)
  assert.match(hook, /invalidateQueries\(\{ queryKey: cashSessionKeys\.all \}\)/)
})

test('cash adjustment dialog preserves overdraft feedback and input until success', () => {
  const source = readFeatureFile(['features', 'pos', 'components', 'CashAdjustmentModal.tsx'])
  assert.match(source, /<dialog[^>]*role="dialog"[^>]*aria-modal="true"/)
  assert.match(source, /dialog\?\.showModal\(\)/)
  assert.match(source, /mutation\.isError[\s\S]*role="alert"[\s\S]*mutation\.error\.message/)
  assert.match(source, /value=\{amount\}/)
  assert.match(source, /value=\{reason\}/)
  assert.match(source, /onSuccess:[^\n]*onClose\(\)/)
  assert.doesNotMatch(source, /onError:[^\n]*(?:onClose|setAmount|setReason)/)
  assert.match(source, /type="submit" variant="primary"/)
})

test('cash shift primary actions and sale completion invalidate the shared cash session cache', () => {
  for (const file of [
    ['features', 'pos', 'pages', 'PosShiftPage.tsx'],
    ['features', 'pos', 'components', 'CloseShiftDialog.tsx'],
  ]) {
    assert.match(readFeatureFile(file), /variant="primary"|variant=\{requiresExplanation \? 'danger' : 'primary'\}/)
  }
  const hook = readFeatureFile(['features', 'pos', 'pos-sale.hook.ts'])
  assert.match(hook, /invalidateQueries\(\{ queryKey: cashSessionKeys\.all \}\)/)
})

test('POS workspace exposes a permission-aware shift navigation action', () => {
  // PDR-012 §5: the header shows a drawer status badge that links to the cash page (/pos/cash).
  const pageSource = readFeatureFile(['features', 'pos', 'pages', 'PosWorkspacePage.tsx'])
  const badgeSource = readFeatureFile(['features', 'pos', 'components', 'PosCashBadge.tsx'])
  assert.match(pageSource, /resolveEffectiveScreenAccess\(\s*'posShift'/)
  assert.match(pageSource, /<PosCashBadge enabled=\{canOpenCash\} \/>/)
  assert.match(badgeSource, /to=\{posPaths\.cash\}/)
  assert.match(badgeSource, /Két mở từ /)
  assert.match(badgeSource, /Chưa mở két/)
  assert.doesNotMatch(pageSource, /Két lương/, 'the cash drawer is not payroll')
  assert.doesNotMatch(pageSource, /Ưu tiên quét/)
})

test('POS shift page exposes the POS breadcrumb and back action', () => {
  const pageSource = readFeatureFile(['features', 'pos', 'pages', 'PosShiftPage.tsx'])
  assert.match(pageSource, /label: 'Quầy giao dịch', to: posPaths\.root/)
  assert.match(pageSource, /<span>Két tiền<\/span>/)
  assert.doesNotMatch(pageSource, /Ca làm việc & Két tiền mặt/)
  assert.match(pageSource, /navigate\(posPaths\.root\)/)
  assert.match(pageSource, /ArrowLeft/)
  assert.match(pageSource, /pageTitle=\{<span className="flex flex-col items-start gap-1"><Button/)
  assert.doesNotMatch(pageSource, /actionButton=.*Quay lại/)
})
