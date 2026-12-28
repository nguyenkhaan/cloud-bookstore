import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { AxiosError, isAxiosError } from 'axios'
import { createServer } from 'vite'

let server
let payroll
let privateClient
before(async () => {
  server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  payroll = await server.ssrLoadModule('/src/features/hr/hr-payroll.service.ts')
  ;({ privateClient } = await server.ssrLoadModule('/src/api/client.ts'))
})
after(() => server?.close())

test('payroll errors translate validation details without losing HTTP status or error identity', async (t) => {
  const error = new AxiosError('Request failed with status code 400', 'ERR_BAD_REQUEST', undefined, undefined,
    { status: 400, data: { errors: { Reason: ['Lý do không được để trống.'] } } })
  t.mock.method(privateClient, 'post', async () => { throw error })
  await assert.rejects(payroll.approveAndLockPayroll('10/2026'), (actual) => {
    assert.equal(actual.message, 'Lý do không được để trống.')
    assert.equal(isAxiosError(actual), true)
    assert.equal(actual.response.status, 400)
    assert.equal(actual, error)
    return true
  })
})

test('payroll network errors show the Vietnamese fallback while preserving HTTP status', async (t) => {
  const error = new AxiosError('Request failed with status code 503', 'ERR_BAD_RESPONSE', undefined, undefined,
    { status: 503, data: {} })
  t.mock.method(privateClient, 'get', async () => { throw error })
  await assert.rejects(payroll.getEmployeePayslipDetail('employee', '10/2026'), (actual) => {
    assert.equal(actual.message, 'Không thể tải phiếu lương nhân viên.')
    assert.equal(actual.response.status, 503)
    return true
  })
})
