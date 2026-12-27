import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { withPanelParts } from './support/pos-panel-source.mjs'

// Spec: docs/specs/UX-2026-12-27-counter-ia-overhaul.md — Đợt 2 phần B (A2.6, A2.7) và Đợt 3 (A3.1–A3.8).
const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = (...parts) => withPanelParts(path.join(...parts), readFileSync(path.join(frontendRoot, 'src', ...parts), 'utf8'))

async function vite(t) {
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  t.after(() => server.close())
  return server
}

test('A2.6 inbox service sends type, status and paging to /approvals/inbox', async (t) => {
  const server = await vite(t)
  const { privateClient } = await server.ssrLoadModule('/src/api/client.ts')
  const { approvalsService } = await server.ssrLoadModule('/src/features/approvals/approvals.service.ts')
  const calls = []
  t.mock.method(privateClient, 'get', async (url, config) => {
    calls.push({ url, params: config?.params })
    return { data: { items: [], totalCount: 0, page: 2, pageSize: 20, totalPages: 0, pendingByType: [] } }
  })
  await approvalsService.getInbox({ type: 'HR_REQUEST', status: 'APPROVED', page: 2, pageSize: 20 })
  assert.deepEqual(calls[0], { url: '/approvals/inbox', params: { Type: 'HR_REQUEST', Status: 'APPROVED', Page: 2, PageSize: 20 } })
})

test('A2.6 decided requests stay reviewable: inbox and cash tab filter by status', () => {
  const inbox = source('features', 'approvals', 'components', 'ApprovalsInboxTable.tsx')
  assert.match(inbox, /useState<ApprovalInboxStatus>\('PENDING'\)/)
  for (const option of ["value: 'APPROVED', label: 'Đã duyệt'", "value: 'REJECTED', label: 'Từ chối'", "value: 'ALL', label: 'Tất cả trạng thái'"]) {
    assert.ok(inbox.includes(option), option)
  }
  assert.match(inbox, /label="Loại yêu cầu"/)
  assert.match(inbox, /item\.decidedByName/)

  const cash = source('features', 'approvals', 'components', 'CashSessionApprovalsTable.tsx')
  assert.doesNotMatch(cash, /useCashSessionsQuery\(\{ status: 'PENDING_VARIANCE_APPROVAL'/, 'variance list must not be hard-wired to pending')
  assert.match(cash, /useCashSessionsQuery\(\{ status: varianceFilter/)
  assert.match(cash, /useCashAdjustmentsQuery\(\{ status: adjustmentFilter \|\| undefined/)
  assert.match(cash, /Đã duyệt chênh lệch/)

  const page = source('features', 'approvals', 'pages', 'ApprovalsPage.tsx')
  for (const [type, opener] of [['BUYBACK', 'setSelectedBuybackId'], ['DAMAGE_PENALTY', 'setSelectedDamageId'], ['INVENTORY_ADJUSTMENT', 'setSelectedRequestId'], ['REVERSAL', 'setSelectedDisposalId'], ['CASH_VARIANCE', 'setCashSelection']]) {
    assert.match(page, new RegExp(`case '${type}': ${opener}\\(`), type)
  }
  assert.match(page, /setCashSelection\(\{ sessionId: item\.parentId, adjustmentId: item\.sourceId \}\)/)
  assert.match(source('features', 'approvals', 'approvals-tabs.ts'), /\{ key: 'inbox', label: 'Tất cả', screenId: 'approvalsInbox' \}/)
})

test('A2.7 bulk approve only touches low-risk kinds and reports each failure', () => {
  const inbox = source('features', 'approvals', 'components', 'ApprovalsInboxTable.tsx')
  assert.match(inbox, /items\.filter\(\(item\) => item\.bulkApprovable\)/)
  assert.match(inbox, /reviewHrRequest\(\{ requestId: item\.sourceId, decision: 'approved', note: trimmed \}\)/)
  assert.match(inbox, /approvalsService\.updateAdjustmentStatus\(item\.sourceId, \{ status: 'APPROVED', note: trimmed \}\)/)
  assert.match(inbox, /result\.failed\.push/)
  assert.match(inbox, /disabled=\{!note\.trim\(\)\}/)
})

test('filter audit: recent receipts and stock-outs can be searched and filtered by status', () => {
  const receipts = source('features', 'catalog', 'components', 'stock-receipts', 'RecentStockReceiptsModal.tsx')
  const stockOuts = source('features', 'catalog', 'components', 'stock-out', 'RecentStockOutsModal.tsx')
  for (const modal of [receipts, stockOuts]) {
    assert.match(modal, /<SearchInput label="Tìm phiếu/)
    assert.match(modal, /label="Trạng thái"/)
  }
  assert.match(source('features', 'catalog', 'components', 'stock-receipts', 'useStockReceiptWorkflow.ts'), /status: recentReceiptsStatus \|\| undefined/)
  assert.match(source('features', 'catalog', 'components', 'stock-out', 'useStockOutWorkflow.ts'), /status: recentSlipsStatus \|\| undefined/)
})

test('A3.1 lines of the same edition group into × N, keeping each CopyBarcode', async (t) => {
  const server = await vite(t)
  const { groupLinesByEdition } = await server.ssrLoadModule('/src/features/pos/pos-transaction.utils.ts')
  const groups = groupLinesByEdition([
    { id: '1', editionId: 'e1', titleName: 'Conan', volumeLabel: 'Tập 1', copyBarcode: 'BC-1' },
    { id: '2', editionId: 'e2', titleName: 'Doraemon', volumeLabel: null, copyBarcode: 'BC-2' },
    { id: '3', editionId: 'e1', titleName: 'Conan', volumeLabel: 'Tập 1', copyBarcode: 'BC-3' },
    { id: '4', editionId: null, titleName: 'Sách cũ', volumeLabel: null, copyBarcode: 'BC-4' },
  ])
  assert.deepEqual(groups.map((group) => [group.key, group.lines.map((line) => line.copyBarcode)]), [
    ['e1', ['BC-1', 'BC-3']],
    ['e2', ['BC-2']],
    ['title:Sách cũ|', ['BC-4']],
  ])
})

test('A3.2/A3.3 quantity reads "+ Thêm cuốn" (or "Hết bản"); the picker scans or lists copies of that edition', () => {
  const actions = source('features', 'pos', 'components', 'GroupQuantityActions.tsx')
  assert.match(actions, /\{isPickerOpen \? 'Đóng' : soldOut \? 'Hết bản' : 'Thêm cuốn'\}/)
  assert.match(actions, /const soldOut = remaining === 0 && !isPickerOpen/)
  assert.match(actions, /\{count > 1 && \(/)
  assert.doesNotMatch(actions, /<input/, 'there is no typed quantity field')

  const picker = source('features', 'pos', 'components', 'EditionCopyPicker.tsx')
  assert.match(picker, /useEditionAvailabilityQuery\(editionId, channel\)/)
  assert.match(picker, /label="Quét cuốn đang cầm"/)
  assert.match(picker, /ref\.current\?\.scrollIntoView\(/)
  assert.match(picker, /\.focus\(\)/)
  assert.match(picker, /event\.key === 'Escape'/)
  assert.match(picker, /Hết bản để \{channelWord\}\./)
  // Sold out shows only that sentence: no heading, no scan field.
  assert.match(picker, /\{!soldOut && \(\s*<form/)

  // Sale and rental render each edition through the one shared CartLineGroup (A4.6).
  const group = source('features', 'pos', 'components', 'shared', 'CartLineGroup.tsx')
  assert.match(group, /<GroupQuantityActions[\s\S]*?channel=\{channel\}[\s\S]*?onRemoveLast=\{\(\) => onRemove\(lastLine\.id\)\}/)
  assert.match(group, /<EditionCopyPicker editionId=\{editionId\} channel=\{channel\} titleLabel=\{label\} onClose=\{onClosePicker\} onPick=\{onPick\} \/>/)
  assert.match(group, /× \{lines\.length\}/)
  const sale = source('features', 'pos', 'components', 'PosSalePanel.tsx')
  assert.match(sale, /<CartLineGroup[\s\S]*?channel="SALE"[\s\S]*?onRemove=\{handleRemoveLine\}[\s\S]*?const error = handleScanCopy\(barcode\)/)
  assert.match(sale, /groupLinesByEdition\(activeLines\)/)
  const rental = source('features', 'pos', 'components', 'PosRentalPanel.tsx')
  assert.match(rental, /<CartLineGroup[\s\S]*?channel="RENTAL"[\s\S]*?handleScanCopy\(barcode\)/)
  assert.match(rental, /groupLinesByEdition\(lines\)/)
  // Counts refresh after every add/remove so "Hết bản" stays truthful.
  for (const panel of [sale, rental]) {
    assert.ok((panel.match(/invalidateQueries\(\{ queryKey: catalogQueryKeys\.availabilityAll \}\)/g) ?? []).length >= 2)
  }
})

test('A3.4 one "Phiếu thuê" screen: look up once, then return or extend', () => {
  const panel = source('features', 'pos', 'components', 'PosRentalsPanel.tsx')
  assert.match(panel, /label="Mã phiếu \/ SĐT khách \/ CopyBarcode đang thuê"/)
  assert.match(panel, /<PosReturnPanel key=\{`return-\$\{slipId\}`\} initialSlipId=\{slipId\}/)
  assert.match(panel, /<PosRenewalPanel key=\{`renew-\$\{slipId\}`\} initialSlipId=\{slipId\}/)
  assert.match(panel, /useSearchParamState\('action'\)/)
  assert.match(source('features', 'pos', 'pos-tabs.ts'), /\{ id: 'rentals', label: 'Phiếu thuê', screenId: 'posRentals' \}/)
  assert.match(source('features', 'pos', 'pages', 'PosPage.tsx'), /if \(tab === 'renewal' \|\| tab === 'return'\)/)
  for (const file of ['PosReturnPanel.tsx', 'PosRenewalPanel.tsx']) {
    assert.match(source('features', 'pos', 'components', file), /\{!isEmbedded && <Card/)
  }
})

test('A3.5 a new customer can be created from the customer search and is selected at once', () => {
  const combobox = source('features', 'pos', 'components', 'PosCustomerCombobox.tsx')
  assert.match(combobox, /Tạo khách “\{value\.trim\(\)\}”/)
  assert.match(combobox, /const created = await createMutation\.mutateAsync\(\{ fullName, phone \}\)/)
  assert.match(combobox, /onSelect\(created\)/)
  assert.match(combobox, /else if \(event\.key === 'Enter' && isCreateActive\)/)
})

test('A3.7 completing a supplier receipt puts its priced copies on sale in one step', () => {
  const workflow = source('features', 'catalog', 'components', 'stock-receipts', 'useStockReceiptWorkflow.ts')
  assert.match(workflow, /activateImmediately: true,/)
  assert.doesNotMatch(workflow, /activateImmediately: false/)
  assert.match(source('features', 'catalog', 'components', 'stock-receipts', 'StockReceiptPricingCard.tsx'), /Hoàn tất nhập kho & mở bán/)
})

test('A3.8 copies are reachable from the title page and from one header search', () => {
  const title = source('features', 'catalog', 'pages', 'TitleDetailPage.tsx')
  assert.match(title, /<EditionInlineCopies editionId=\{edition\.id\} \/>/)
  assert.match(title, /aria-expanded=\{isExpanded\}/)
  const inline = source('features', 'catalog', 'components', 'EditionInlineCopies.tsx')
  assert.match(inline, /to=\{catalogPaths\.copyDetail\(copy\.id\)\}/)
  const search = source('features', 'catalog', 'components', 'GlobalBookSearch.tsx')
  assert.match(search, /navigate\(catalogPaths\.copyDetail\(copy\.id\)\)/)
  assert.match(search, /navigate\(catalogPaths\.editionDetail\(editions\[0\]\.id\)\)/)
  assert.match(search, /navigate\(`\$\{catalogPaths\.titleList\}\?q=\$\{encodeURIComponent\(term\)\}`\)/)
  assert.match(source('components', 'layout', 'Header', 'Header.tsx'), /<GlobalBookSearch \/>/)
  assert.match(source('features', 'catalog', 'pages', 'TitleListPage.tsx'), /useState\(\(\) => searchParams\.get\('q'\) \?\? ''\)/)
})

test('counter copy uses plain sentences, not "·" separators', () => {
  for (const file of [
    ['features', 'pos', 'components', 'EditionCopyPicker.tsx'],
    ['features', 'pos', 'components', 'GroupQuantityActions.tsx'],
    ['features', 'pos', 'components', 'PosScannerField.tsx'],
    ['features', 'pos', 'components', 'PosCustomerCombobox.tsx'],
    ['features', 'pos', 'components', 'PosRentalsPanel.tsx'],
    ['features', 'pos', 'components', 'PosRentalPanel.tsx'],
    ['features', 'pos', 'components', 'PosSalePanel.tsx'],
    ['features', 'pos', 'components', 'PosCashBadge.tsx'],
    ['features', 'pos', 'components', 'PosReturnPanel.tsx'],
    ['features', 'pos', 'components', 'PosRenewalPanel.tsx'],
    ['features', 'pos', 'components', 'shared', 'CartLineGroup.tsx'],
    ['features', 'approvals', 'components', 'ApprovalsInboxTable.tsx'],
    ['features', 'catalog', 'components', 'EditionInlineCopies.tsx'],
  ]) {
    assert.doesNotMatch(source(...file), /·/, file.join('/'))
  }
})
