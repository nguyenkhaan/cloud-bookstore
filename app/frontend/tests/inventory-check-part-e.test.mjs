import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readSource = (...parts) => readFileSync(path.join(frontendRoot, 'src', ...parts), 'utf8')

let server
let utils

before(async () => {
  server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true },
  })
  utils = await server.ssrLoadModule('/src/features/catalog/components/inventory-check/inventory-check.utils.ts')
})

after(async () => {
  await server?.close()
})

test('addScannedCopy accumulates unique copies with titleName and rejects duplicates case-insensitively', () => {
  const first = utils.addScannedCopy(
    [],
    {
      id: 'c-1',
      copyBarcode: 'BC00000001',
      titleName: 'Doraemon',
      volumeLabel: 'Tập 1',
      status: 'AVAILABLE',
      shelfCode: 'A1',
      sellingPrice: 25000,
    },
    '08:15:00',
  )
  assert.equal(first.added, true)
  assert.equal(first.items.length, 1)
  assert.equal(first.items[0].titleName, 'Doraemon - Tập 1')

  const duplicate = utils.addScannedCopy(
    first.items,
    {
      id: 'c-1',
      copyBarcode: 'bc00000001',
      titleName: 'Doraemon',
      volumeLabel: 'Tập 1',
      status: 'AVAILABLE',
      shelfCode: 'A1',
      sellingPrice: 25000,
    },
    '08:16:00',
  )
  assert.equal(duplicate.added, false)
  assert.equal(duplicate.items.length, 1)
})

test('buildDiscrepancyRowsFromCopies maps scanned copies to adjustment rows with sensible defaults', () => {
  const rows = utils.buildDiscrepancyRowsFromCopies([
    {
      id: 'c-1',
      copyBarcode: 'BC00000001',
      titleName: 'Doraemon - Tập 1',
      status: 'LOST',
      shelfCode: 'A1',
      sellingPrice: 25000,
      scannedAt: '08:15:00',
      selected: true,
    },
    {
      id: 'c-2',
      copyBarcode: 'BC00000002',
      titleName: 'Conan - Tập 2',
      status: 'AVAILABLE',
      shelfCode: 'B2',
      sellingPrice: 30000,
      scannedAt: '08:16:00',
      selected: true,
    },
  ])

  assert.equal(rows.length, 2)
  assert.equal(rows[0].copyBarcode, 'BC00000001')
  assert.equal(rows[0].titleName, 'Doraemon - Tập 1')
  assert.equal(rows[0].varianceType, 'UNEXPECTED_STATUS')
  assert.equal(rows[0].requestedStatus, 'AVAILABLE')

  assert.equal(rows[1].copyBarcode, 'BC00000002')
  assert.equal(rows[1].varianceType, 'DAMAGED')
  assert.equal(rows[1].requestedStatus, 'DAMAGED')
})

test('InventoryCheckPage fixes dead header CTA, raw UUID, redirect interruption, and moves submitted requests to modal', () => {
  const page = readSource('features', 'catalog', 'pages', 'InventoryCheckPage.tsx')
  const modal = readSource('features', 'catalog', 'components', 'inventory-check', 'AdjustmentRequestsModal.tsx')

  assert.match(page, /const currentUserId = session\?\.user\?\.id/)
  assert.match(page, /const currentUserName = session\?\.user\?\.name/)
  assert.doesNotMatch(page, /Người kiểm:\s*\{currentUserId/)
  assert.match(page, /canCreateRequest\s*\?\s*\(/)
  assert.doesNotMatch(page, /Hành động đề nghị điều chỉnh/)
  assert.doesNotMatch(page, /Đang chuyển đến Trung tâm Phê duyệt/)
  assert.match(page, /AdjustmentRequestsModal/)
  assert.match(page, /Đề nghị đã lập/)
  assert.match(modal, /Thử lại/)
  assert.match(modal, /Trang trước/)
  assert.match(modal, /Trang sau/)
})
