import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import axios from 'axios'
import { createServer } from 'vite'

let server
let cashSessions
let client
let adapter

before(async () => {
  server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  cashSessions = await server.ssrLoadModule('/src/features/pos/cash-session.service.ts')
  client = (await server.ssrLoadModule('/src/api/client.ts')).privateClient
  adapter = client.defaults.adapter
})

after(async () => {
  client.defaults.adapter = adapter
  await server?.close()
})

test('cash session service calls every endpoint with the expected HTTP method and path', async () => {
  const requests = []
  client.defaults.adapter = async (config) => {
    requests.push({ method: config.method, url: client.getUri(config) })
    return { config, data: { items: [], adjustments: [] }, headers: {}, status: 200, statusText: 'OK' }
  }
  await cashSessions.getCurrentCashSession()
  await cashSessions.getCashSession('session-1')
  await cashSessions.listCashSessions({ status: 'OPEN' })
  await cashSessions.openCashSession({ openingBalance: 100000, note: null })
  await cashSessions.closeCashSession('session-1', { closingCounted: 100000, varianceNote: null })
  await cashSessions.getCashSessionEntries('session-1', { page: 1 })
  await cashSessions.createCashAdjustment('session-1', { direction: 'IN', amount: 1000, reason: 'Bổ sung' })
  await cashSessions.listCashAdjustments({ status: 'PENDING_APPROVAL' })
  await cashSessions.decideCashAdjustment('session-1', 'adjustment-1', { decision: 'APPROVED', note: 'Đã kiểm tra' })
  await cashSessions.decideCashVariance('session-1', { decision: 'APPROVED', note: 'Đã kiểm tra' })
  assert.deepEqual(requests.map((request) => request.method), ['get', 'get', 'get', 'post', 'post', 'get', 'post', 'get', 'post', 'post'])
  assert.ok(requests.every((request) => new URL(request.url, 'http://localhost').pathname.startsWith('/api/cash-sessions')))
  assert.match(requests[5].url, /session-1\/entries/)
  assert.match(requests[8].url, /adjustment-1\/decision/)
})

test('cash session API maps backend 400 and 403 responses', async () => {
  client.defaults.adapter = async (config) => {
    const status = config.url.endsWith('/current') ? 400 : 403
    throw new axios.AxiosError('request failed', 'ERR_BAD_REQUEST', config, undefined, { data: { message: status === 403 ? 'Không được tự phê duyệt' : 'Dữ liệu không hợp lệ' }, headers: {}, config, status, statusText: 'Error' })
  }
  await assert.rejects(cashSessions.getCurrentCashSession(), (error) => error.name === 'CashSessionApiError' && error.status === 400 && error.message === 'Dữ liệu không hợp lệ')
  await assert.rejects(cashSessions.decideCashVariance('session-1', { decision: 'APPROVED', note: 'x' }), (error) => error.name === 'CashSessionApiError' && error.status === 403 && error.message === 'Không được tự phê duyệt')
})

test('cash session API preserves OQ-008 conflict details', async () => {
  client.defaults.adapter = async (config) => {
    throw new axios.AxiosError('conflict', 'ERR_BAD_REQUEST', config, undefined, { data: { message: 'OQ-008: Số dư két không đủ.' }, headers: {}, config, status: 409, statusText: 'Conflict' })
  }
  await assert.rejects(cashSessions.createCashAdjustment('session-1', { direction: 'OUT', amount: 100000, reason: 'Chi' }), (error) => error.name === 'CashSessionApiError' && error.status === 409 && error.message.includes('OQ-008'))
})
