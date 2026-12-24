import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'

let server
let approvals
let client
let adapter

before(async () => {
  server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  approvals = (await server.ssrLoadModule('/src/features/approvals/approvals.service.ts')).approvalsService
  client = (await server.ssrLoadModule('/src/api/client.ts')).privateClient
  adapter = client.defaults.adapter
})

after(async () => {
  client.defaults.adapter = adapter
  await server?.close()
})

test('barcode lookup searches the backend beyond the first book-copy page', async () => {
  let requestedUrl
  client.defaults.adapter = async (config) => {
    requestedUrl = client.getUri(config)
    return { config, data: { items: [{ id: 'copy-101', copyBarcode: 'COPY-101', status: 'AVAILABLE' }] }, headers: {}, status: 200, statusText: 'OK' }
  }
  const copies = await approvals.getAllBookCopies('COPY-101')
  assert.equal(new URL(requestedUrl, 'http://localhost').searchParams.get('copyBarcode'), 'COPY-101')
  assert.equal(copies[0].copyBarcode, 'COPY-101')
})

test('overview request failure remains an error instead of showing fabricated zero totals', async () => {
  client.defaults.adapter = async () => { throw new Error('network unavailable') }
  await assert.rejects(approvals.getOverviewStats(), /network unavailable/)
})

test('updateAdjustmentStatus forwards dto.reason for REJECTED and approval notes', async () => {
  let sentBody
  client.defaults.adapter = async (config) => {
    sentBody = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
    return {
      config,
      data: {
        id: 'adj-1',
        requestCode: 'KK-001',
        copyId: 'c-1',
        copyBarcode: 'BC00000001',
        titleName: 'Doraemon',
        originalStatus: 'AVAILABLE',
        requestedStatus: 'DAMAGED',
        varianceType: 'DAMAGED',
        status: 'REJECTED',
        reason: 'Bìa rách',
        requestedBy: 'u-1',
        requestedAt: '2026-12-24T00:00:00Z',
        auditLogs: [],
      },
      headers: {},
      status: 200,
      statusText: 'OK',
    }
  }

  await approvals.updateAdjustmentStatus('adj-1', {
    status: 'REJECTED',
    reason: 'Chưa đủ ảnh chứng minh hư hỏng',
  })

  assert.deepEqual(sentBody, {
    status: 'REJECTED',
    reason: 'Chưa đủ ảnh chứng minh hư hỏng',
  })
})
