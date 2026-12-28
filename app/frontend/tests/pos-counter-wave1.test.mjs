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

// Spec: docs/specs/UX-2026-12-27-counter-ia-overhaul.md — Đợt 1 (A1.1–A1.9), PDR-012 §1–§2.
const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = (...parts) => withPanelParts(path.join(...parts), readFileSync(path.join(frontendRoot, 'src', ...parts), 'utf8'))
const sale = () => source('features', 'pos', 'components', 'PosSalePanel.tsx')
const rental = () => source('features', 'pos', 'components', 'PosRentalPanel.tsx')

test('A1.1/A1.2 sale customer change shows at once, syncs in the background and rolls back on failure', () => {
  const panel = sale()
  // The pick is applied before any request, and the request is not awaited by the handler.
  assert.match(panel, /pendingCustomerRef\.current = selected\s+setPendingCustomer\(selected\)\s+if \(invoice\?\.status === 'DRAFT'\) syncCustomerToServer/)
  assert.match(panel, /setCustomerSync\(\{ status: 'saving', optimistic: selected, previous \}\)/)
  assert.match(panel, /void updateCustomerMutation\.mutateAsync/)
  // Failure restores the previous customer and reports beside the customer field.
  assert.match(panel, /pendingCustomerRef\.current = previous\s+setPendingCustomer\(previous\)/)
  assert.match(panel, /setCustomerError\(toErrorMessage\(error, 'Không đổi được khách\. Đã giữ khách cũ\.'\)\)/)
  assert.match(panel, /\{customerError && <p className="text-\[11px\] text-rose-700" role="alert">/)
  // A stale response for an older pick is ignored.
  assert.match(panel, /if \(\(pendingCustomerRef\.current\?\.id \?\? null\) !== \(selected\?\.id \?\? null\)\) return/)
})

test('A1.1/A1.3 only money and cancellation lock the whole sale panel', () => {
  const panel = sale()
  const busy = panel.match(/const isBusy =([\s\S]*?)\n  const isSavingCustomer/)?.[1] ?? ''
  for (const allowed of ['cancelSaleMutation', 'completeSaleMutation', 'createPaymentMutation', 'createPayOsLinkMutation']) {
    assert.match(busy, new RegExp(allowed))
  }
  for (const removed of ['updateCustomerMutation', 'addLineMutation', 'removeLineMutation', 'createSaleMutation', 'quoteSaleMutation']) {
    assert.doesNotMatch(busy, new RegExp(removed))
  }
})

test('A1.3 scans show a holding row immediately, run in order, and block payment until confirmed', () => {
  const panel = sale()
  assert.match(panel, /const handleScanCopy = \(barcode: string\): string \| undefined =>/)
  assert.match(panel, /setPendingLines\(\(lines\) => \[\.\.\.lines\.filter[\s\S]*?status: 'holding' \}\]\)/)
  assert.match(panel, /void ensureDraftSale\(\)\s+\.then\(\(saleId\) => enqueueLineChange\(\(\) => addLineMutation\.mutateAsync/)
  assert.match(panel, /Đang giữ…/)
  assert.match(panel, /status: 'error', message/)
  assert.match(panel, /if \(holdingLineCount > 0\) return 'Đang giữ sách, chờ một chút\.'/)
  // One draft is created even when several scans arrive first; a late customer pick is synced to it.
  assert.match(panel, /if \(draftPromiseRef\.current\) return draftPromiseRef\.current/)
  assert.match(panel, /syncCustomerToServer\(created\.id, latest, requestedCustomer\)/)
  // Removing a line locks only that row (the shared CartLineGroup disables the chip being removed).
  assert.match(panel, /disabled=\{isBusy\}\s+removingIds=\{removingLineIds\}/)
  assert.match(panel, /disabled=\{disabled \|\| removingIds\?\.has\(line\.id\)\}/)
})

test('A1.4/A1.5 no draft or price-check buttons, automatic price check, one amount due', () => {
  const panel = sale()
  for (const gone of ['Tạo hóa đơn nháp', 'Kiểm tra giá', 'Xem trước hóa đơn', 'Tổng thanh toán', '· Tổng tiền hàng']) {
    assert.doesNotMatch(panel, new RegExp(gone), `still renders "${gone}"`)
  }
  assert.match(panel, /const AUTO_QUOTE_DEBOUNCE_MS = 400/)
  assert.match(panel, /window\.setTimeout\(\(\) => void quoteRef\.current\(false\), AUTO_QUOTE_DEBOUNCE_MS\)/)
  assert.match(panel, /\}, \[cartSignature\]\)/)
  assert.match(panel, /if \(quoteError\) return 'Chưa kiểm tra được giá\. Bấm “Thử lại”\.'/)
  const payment = source('features', 'pos', 'components', 'PosPaymentPanel.tsx')
  assert.match(payment, />Cần thu</)
  assert.doesNotMatch(payment, /text-\[10px\]|text-indigo-600">\{formatVnd\(total\)\}/)
})

test('customer combobox renders as an ARIA combobox and blocks flagged renters', async (t) => {
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  t.after(() => server.close())
  const { PosCustomerCombobox } = await server.ssrLoadModule('/src/features/pos/components/PosCustomerCombobox.tsx')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  try {
    const html = renderToStaticMarkup(React.createElement(QueryClientProvider, { client },
      React.createElement(PosCustomerCombobox, { onSelect: () => undefined, blockFlagged: true })))
    assert.match(html, /role="combobox"/)
    assert.match(html, /aria-expanded="false"/)
    assert.match(html, /aria-autocomplete="list"/)
    assert.match(html, /<label[^>]*>Tìm khách \(SĐT hoặc tên\)<\/label>/)
  } finally {
    client.clear()
  }
  const combobox = source('features', 'pos', 'components', 'PosCustomerCombobox.tsx')
  assert.match(combobox, /if \(blockFlagged && customer\.isFlagged\) return/)
  assert.match(combobox, /Đang bị chặn thuê/)
  assert.match(sale(), /<PosCustomerCombobox label="Đổi khách \(SĐT hoặc tên\)"/)
  assert.doesNotMatch(sale(), /Chọn khách hàng'|Đóng tìm khách/)
})

test('A1.6 rentable check mirrors the server rules for copies scanned before a customer', async (t) => {
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  t.after(() => server.close())
  const { rentableProblem } = await server.ssrLoadModule('/src/features/pos/pos-rental.utils.ts')
  const ok = { status: 'AVAILABLE', availability: 'BOTH', sellingPrice: 50_000, rentalRate: 2_000 }
  assert.equal(rentableProblem(ok), null)
  assert.equal(rentableProblem({ ...ok, availability: 'RENTAL_ONLY' }), null)
  assert.match(rentableProblem({ ...ok, availability: 'SALE_ONLY' }), /chỉ để bán/)
  assert.match(rentableProblem({ ...ok, status: 'RENTED' }), /không sẵn sàng/)
  assert.match(rentableProblem({ ...ok, sellingPrice: null }), /giá bán/)
  assert.match(rentableProblem({ ...ok, rentalRate: 0 }), /giá thuê/)
})

test('A1.6/A1.7 rental scans before a customer and holds every queued copy when the customer is picked', () => {
  const panel = rental()
  // The scanner is not gated on an existing slip any more.
  assert.match(panel, /disabled=\{Boolean\(slip && !isDraft\) \|\| addLineMutation\.isPending \|\| createMutation\.isPending\}/)
  assert.match(panel, /if \(!slip\) return queueCopy\(barcode\)/)
  assert.match(panel, /Chưa giữ\. Chọn khách để giữ\./)
  assert.match(panel, /copyBarcodes: toHold\.map\(\(item\) => item\.barcode\)/)
  assert.match(panel, /\.\.\.\(created\.rejectedLines \?\? \[\]\)/)
  assert.match(panel, /Không giữ được \{rejected\.length\} bản/)
  assert.doesNotMatch(panel, /Lập phiếu\s*<\/Button>/)
  assert.match(panel, /<PosCustomerCombobox\s+blockFlagged/)
})

test('A1.8 day changes preview after a pause and keep the same slip on screen', () => {
  const panel = rental()
  assert.match(panel, /const DAYS_DEBOUNCE_MS = 300/)
  assert.match(panel, /window\.setTimeout\(\(\) => setPreviewDays\(rentalDays\), DAYS_DEBOUNCE_MS\)/)
  assert.match(panel, /useRentalDetailQuery\(activeSlipId, previewDays > 0 \? previewDays : undefined/)
  assert.match(source('features', 'pos', 'pos-rental.hook.ts'), /placeholderData: \(previous\) => \(previous\?\.id === id \? previous : undefined\)/)
})

test('A1.9 CCCD and address go with the deposit; there is no separate identity save', () => {
  const panel = rental()
  assert.doesNotMatch(panel, /Lưu CCCD|handleSaveIdentity/)
  assert.match(panel, /\.\.\.identityPayload\(\),/)
  assert.match(panel, /\? \{ nationalId: identityNationalId\.trim\(\), address: identityAddress\.trim\(\) \}/)
  // PayOS settles by webhook, so its path stores identity before creating the link.
  assert.match(panel, /if \(needsIdentity\) \{\s+setIsSavingIdentity\(true\)/)
})

test('rental create service passes copyBarcodes through unchanged', async (t) => {
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  t.after(() => server.close())
  const { privateClient } = await server.ssrLoadModule('/src/api/client.ts')
  const { createRentalDraft } = await server.ssrLoadModule('/src/features/pos/pos-rental.service.ts')
  const calls = []
  t.mock.method(privateClient, 'post', async (url, body) => {
    calls.push({ url, body })
    return { data: { id: 'slip-1', lines: [], rejectedLines: [{ copyBarcode: 'BC-1', reason: 'x' }] } }
  })
  const created = await createRentalDraft({ customerId: 'c1', rentalDays: 5, copyBarcodes: ['BC-1', 'BC-2'] })
  assert.deepEqual(calls[0], { url: '/rentals', body: { customerId: 'c1', rentalDays: 5, copyBarcodes: ['BC-1', 'BC-2'] } })
  assert.equal(created.rejectedLines[0].copyBarcode, 'BC-1')
})
