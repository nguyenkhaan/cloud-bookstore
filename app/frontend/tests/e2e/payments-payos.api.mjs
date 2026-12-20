import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import net from 'node:net'
import { after, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { client, employeeRow, expectStatus, login, request, sql, sqlLiteral, stack } from './auth-fixture.mjs'

const webhook = '/api/payment-webhooks/payos'
const reconciliation = '/api/payments/reconciliations'
const settings = '/api/settings/integrations'
const mock = new URL(process.env.CLOUDBOOK_PAYOS_TEST_MOCK_URL ?? stack.mockPayosUrl)
assert.equal(mock.hostname, '127.0.0.1')
assert.ok(Number(mock.port) >= 10000)
const payOs = {
  clientId: process.env.CLOUDBOOK_PAYOS_CLIENT_ID ?? 'isolated-hosted-checkout-client',
  apiKey: process.env.CLOUDBOOK_PAYOS_API_KEY ?? 'isolated-hosted-checkout-api',
  checksumKey: process.env.CLOUDBOOK_PAYOS_CHECKSUM_KEY ?? 'isolated-hosted-checkout-checksum',
  expireMinutes: 15,
}
const backendDir = fileURLToPath(new URL('../../../backend', import.meta.url))
const backendDll = ['Release', 'Debug']
  .map((cfg) => `${backendDir}/bin/${cfg}/net10.0/backend.dll`)
  .find((candidate) => existsSync(candidate))

const sessions = new Map()
const openContexts = []
after(async () => Promise.all(openContexts.map((context) => context.dispose())))
async function actor(_context, role = 'admin') {
  if (!sessions.has(role)) {
    const context = await request.newContext({ baseURL: stack.beUrl, extraHTTPHeaders: { Origin: stack.feUrl } })
    openContexts.push(context)
    sessions.set(role, login(context, stack.accounts[role]))
  }
  return sessions.get(role)
}

async function call({ context, headers }, method, path, data, status) {
  const response = await context.fetch(path, { method, headers, data })
  expectStatus(response, status, `${method} ${path}`)
  return response
}

async function configured(context, role = 'cashier') {
  const admin = await actor(context)
  const saved = await call(admin, 'PUT', settings, { payOs: { expireMinutes: payOs.expireMinutes }, changeReason: 'Isolated PayOS acceptance fixture' }, 200)
  const body = await saved.json()
  assert.equal(body.payOs?.isConfigured, true, 'PayOS backend config is ready')
  assert.equal(body.payOs?.checksumKey, undefined, 'PayOS credentials must not be exposed via settings API')
  return role === 'admin' ? admin : actor(context, role)
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

async function withBackendPayOsEnv(overrides, run) {
  assert.ok(backendDll, 'Built backend.dll not found for isolated PayOS option verification')
  const port = await getFreePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const feOriginLocalhost = `http://localhost:${stack.fePort}`
  const env = {
    ...process.env,
    ASPNETCORE_ENVIRONMENT: 'Development',
    ASPNETCORE_URLS: baseUrl,
    ConnectionStrings__DefaultConnection: `Host=127.0.0.1;Port=${stack.pgPort};Database=cloud_bookstore;Username=postgres;Password=postgrespassword`,
    UpstashRedis__RestUrl: `http://127.0.0.1:${stack.redisRestPort}`,
    UpstashRedis__RestToken: 'verify_redis_token',
    ApiSettings__Issuer: 'CloudianAPI',
    ApiSettings__Audience: 'CloudianClient',
    AppSettings__AllowedEmailDomains: '@cloud.io,@cloud.bookstore.io',
    Jwt__AccessSecret__Key: 'verify-only-access-secret-key-at-least-32-chars',
    Jwt__RefreshSecret__Key: 'verify-only-refresh-secret-key-at-least-32-chars',
    Jwt__VerifyRegisterSecret__Key: 'verify-only-verify-secret-key-at-least-32-chars',
    Jwt__ResetPasswordSecret__Key: 'verify-only-reset-secret-key-at-least-32-chars',
    AuthCookies__RequireSecure: 'false',
    AuthCookies__AllowedOrigins__0: stack.feUrl,
    AuthCookies__AllowedOrigins__1: feOriginLocalhost,
    Email__FromAddress: 'no-reply@cloud.bookstore.io',
    Email__FromName: 'Cloud Bookstore Verify',
    Email__SmtpHost: '127.0.0.1',
    Email__SmtpPort: String(stack.mailpitSmtpPort),
    Email__UseStartTls: 'false',
    Email__FrontendBaseUrl: stack.feUrl,
    PayOS__BaseUrl: mock.origin,
    PayOS__ClientId: payOs.clientId,
    PayOS__ApiKey: payOs.apiKey,
    PayOS__ChecksumKey: payOs.checksumKey,
    PayOS__ReturnUrl: `${stack.feUrl}/pos/customer-display`,
    PayOS__CancelUrl: `${stack.feUrl}/pos/customer-display`,
    ...overrides,
  }
  const child = spawn('dotnet', [backendDll, '--urls', baseUrl], { cwd: backendDir, env, stdio: 'ignore' })
  try {
    for (let i = 0; i < 40; i++) {
      if (child.exitCode !== null) throw new Error(`Isolated backend exited with code ${child.exitCode}`)
      try {
        const res = await fetch(`${baseUrl}/api/health/liveness`)
        if (res.ok) break
      } catch {}
      await delay(250)
    }
    const ready = await fetch(`${baseUrl}/api/health/readiness`)
    assert.equal(ready.status, 200)
    await run(baseUrl)
  } finally {
    child.kill('SIGTERM')
    await delay(200)
    if (child.exitCode === null) child.kill('SIGKILL')
  }
}

async function cashSession(session) {
  const current = await (await call(session, 'GET', '/api/cash-sessions/current', undefined, 200)).json()
  if (current.hasActiveSession) return current.session
  return (await call(session, 'POST', '/api/cash-sessions', { openingBalance: 200_000 }, 201)).json()
}

function availableCopy() {
  const copyId = randomUUID()
  const barcode = `QA-${copyId.slice(0, 24).toUpperCase()}`
  const copied = sql(`INSERT INTO book_copies
    SELECT (jsonb_populate_record(NULL::book_copies, to_jsonb(template) ||
      jsonb_build_object('Id', ${sqlLiteral(copyId)}, 'CopyBarcode', ${sqlLiteral(barcode)}))).*
    FROM book_copies template WHERE "Status" = 'AVAILABLE' AND "Availability" = 'BOTH'
    AND "CopyBarcode" NOT LIKE 'QA-%' ORDER BY "Id" LIMIT 1 RETURNING "Id"`)
  assert.equal(copied, copyId)
  return { copyId, barcode }
}

async function draft(_context, session, customerId) {
  const { copyId, barcode } = availableCopy()
  const invoice = await (await call(session, 'POST', '/api/sales', { customerId }, 201)).json()
  const added = await (await call(session, 'POST', `/api/sales/${invoice.id}/lines`, { copyBarcode: barcode }, 200)).json()
  assert.ok(added.totalPayable > 0)
  return { ...added, copyId }
}

function paymentRequest(invoice, overrides = {}) {
  return { idempotencyKey: randomUUID(), direction: 'IN', method: 'BANK_TRANSFER', paymentType: 'SALE', amount: invoice.totalPayable,
    saleInvoiceId: invoice.id, ...overrides }
}

async function pending(context, session, customerId) {
  const invoice = await draft(context, session, customerId)
  const payment = await (await call(session, 'POST', '/api/payments', paymentRequest(invoice), 201)).json()
  return { invoice, payment, path: `/api/payments/${payment.id}` }
}

async function createLink(session, path, extra = {}, status = 200) {
  return call(session, 'POST', `${path}/payos-link`, extra, status)
}

async function linked(context, session, customerId) {
  const fixture = await pending(context, session, customerId)
  return { ...fixture, link: await (await createLink(session, fixture.path)).json() }
}

async function resetMock(body = {}) {
  const response = await fetch(new URL('/fixture', mock), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  assert.equal(response.status, 200)
}

async function mockCalls() {
  const response = await fetch(new URL('/fixture', mock))
  assert.equal(response.status, 200)
  return (await response.json()).calls
}

function sign(value) {
  return createHmac('sha256', payOs.checksumKey).update(value).digest('hex')
}

function packet(link = { payOsOrderCode: 123, payOsPaymentLinkId: '124c33293c43417ab7879e14c8d9eb18', amount: 12000 }, override = {}, outer = {}) {
  const data = { orderCode: link.payOsOrderCode, paymentLinkId: link.payOsPaymentLinkId, amount: link.amount, reference: randomUUID(),
    description: 'BOOK-TEST', accountNumber: '0000000001', transactionDateTime: '2026-12-01 12:00:00', code: '00', ...override }
  const signature = sign(Object.keys(data).sort().map((key) => `${key}=${data[key] ?? ''}`).join('&'))
  return { code: '00', desc: 'success', success: true, data, signature, ...outer }
}

async function deliver(context, input, expected = 200) {
  const response = await context.post(webhook, { data: input, headers: { 'Content-Type': 'application/json' } })
  expectStatus(response, expected, `POST ${webhook}`)
  return response
}

const events = () => Number(sql('SELECT count(*) FROM payment_webhook_events'))

test('unconfigured webhook fails closed without mutating reconciliation', async (context) => {
  await withBackendPayOsEnv({ PayOS__ClientId: '', PayOS__ApiKey: '', PayOS__ChecksumKey: '' }, async (beUrl) => {
    const anon = await request.newContext({ baseURL: beUrl, extraHTTPHeaders: { Origin: stack.feUrl } })
    context.after(() => anon.dispose())
    const before = events()
    const response = await anon.post(webhook, { data: packet(), headers: { 'Content-Type': 'application/json' } })
    expectStatus(response, 503, `POST ${webhook} unconfigured`)
    assert.equal(events(), before)
  })
})

test('missing PayOS credentials fail link creation without changing the pending payment', async (context) => {
  await withBackendPayOsEnv({ PayOS__ClientId: '', PayOS__ApiKey: '', PayOS__ChecksumKey: '' }, async (beUrl) => {
    const ctx = await request.newContext({ baseURL: beUrl, extraHTTPHeaders: { Origin: stack.feUrl } })
    context.after(() => ctx.dispose())
    const cashier = await login(ctx, stack.accounts.cashier)
    const { path } = await pending(context, cashier)
    await resetMock()
    await createLink(cashier, path, {}, 503)
    assert.deepEqual(await mockCalls(), [])
  })
})

test('settings GET, PUT, and history expose only expireMinutes and hide all PayOS credentials', async (context) => {
  const admin = await configured(context, 'admin')
  const result = await (await call(admin, 'GET', settings, undefined, 200)).json()
  assert.equal(result.payOs.isConfigured, true)
  assert.equal(result.payOs.expireMinutes, payOs.expireMinutes)
  for (const field of ['clientId', 'apiKey', 'checksumKey', 'webhookUrl', 'returnUrl', 'cancelUrl']) {
    assert.equal(result.payOs[field], undefined, `Unexpected field ${field} on payOs DTO`)
  }
  const history = await (await call(admin, 'GET', '/api/settings/history/integrations', undefined, 200)).text()
  for (const key of ['clientId', 'apiKey', 'checksumKey']) assert.ok(!history.includes(payOs[key]))
})

test('bank transfer ledger: 201 then 200 replay, server-owned status, no cash movement', async (context) => {
  const cashier = await actor(context, 'cashier')
  const before = (await cashSession(cashier)).theoreticalBalance
  const invoice = await draft(context, cashier)
  const request = paymentRequest(invoice)
  const first = await (await call(cashier, 'POST', '/api/payments', request, 201)).json()
  const replay = await (await call(cashier, 'POST', '/api/payments', request, 200)).json()
  const detail = await (await call(cashier, 'GET', `/api/payments/${first.id}`, undefined, 200)).json()
  assert.equal(first.id, replay.id)
  for (const record of [first, replay, detail]) {
    assert.equal(record.status, 'PENDING')
    assert.equal(record.paidAt, null)
    assert.equal(record.bankReference, null)
    assert.equal(record.cashSessionId, null)
  }
  assert.equal((await cashSession(cashier)).theoreticalBalance, before)
})

for (const field of ['amount', 'saleInvoiceId', 'method']) {
  test(`reusing a key with only ${field} changed conflicts`, async (context) => {
    const cashier = await actor(context, 'cashier')
    await cashSession(cashier)
    const invoice = await draft(context, cashier)
    const alternative = field === 'saleInvoiceId' ? await draft(context, cashier) : undefined
    const request = paymentRequest(invoice)
    const changed = { amount: request.amount + 1, saleInvoiceId: alternative?.id, method: 'CASH' }[field]
    await call(cashier, 'POST', '/api/payments', request, 201)
    await call(cashier, 'POST', '/api/payments', { ...request, [field]: changed }, 409)
  })
}

test('cash payroll payout one unit above the theoretical balance is rejected', async (context) => {
  const cashier = await actor(context, 'cashier')
  const before = (await cashSession(cashier)).theoreticalBalance
  const employee = employeeRow(stack.accounts.cashier.email)
  const amount = before + 1
  const work = sql(`INSERT INTO employee_work_records ("Id", "EmployeeId", "WorkDate", "ShiftSalary")
    SELECT gen_random_uuid(), ${sqlLiteral(employee.Id)}, COALESCE(max("WorkDate"), DATE '2000-01-01') + 1, ${amount}
    FROM employee_work_records WHERE "EmployeeId" = ${sqlLiteral(employee.Id)} RETURNING "Id"`)
  await call(cashier, 'POST', '/api/payments', { idempotencyKey: randomUUID(), direction: 'OUT', paymentType: 'PAYROLL',
    method: 'CASH', amount, workRecordId: work }, 409)
  assert.equal((await cashSession(cashier)).theoreticalBalance, before)
})

test('create link signs the outbound request, caches the link and rotates it after lazy expiry', async (context) => {
  const cashier = await configured(context)
  await resetMock()
  const { path, link, payment } = await linked(context, cashier)
  assert.equal(link.paymentId, payment.id)
  assert.ok(Number.isSafeInteger(link.payOsOrderCode) && link.payOsOrderCode > 0)
  assert.equal(new URL(link.checkoutUrl).origin, mock.origin)
  assert.ok(Date.parse(link.payOsExpiresAt) > Date.now())
  const [created] = await mockCalls()
  assert.equal(created.pathname, '/v2/payment-requests')
  assert.equal(created.clientId, payOs.clientId)
  assert.equal(created.apiKey, payOs.apiKey)
  const { amount, cancelUrl, description, orderCode, returnUrl, signature } = created.body
  assert.equal(amount, link.amount)
  assert.equal(orderCode, link.payOsOrderCode)
  assert.match(description, /^[A-Z0-9]{1,9}$/, 'The gateway receives a bank-compatible transfer description')
  assert.equal(signature, sign(`amount=${amount}&cancelUrl=${cancelUrl}&description=${description}&orderCode=${orderCode}&returnUrl=${returnUrl}`))
  assert.deepEqual(await (await createLink(cashier, path)).json(), link)
  assert.equal((await mockCalls()).length, 1)
  const saved = await (await call(cashier, 'GET', path, undefined, 200)).json()
  assert.equal(saved.payOsExpiresAt, link.payOsExpiresAt)
  assert.equal(saved.payOsPaymentLinkId, link.payOsPaymentLinkId)
  sql(`UPDATE payments SET "PayOsExpiresAt" = now() - interval '1 minute' WHERE "Id" = ${sqlLiteral(payment.id)}`)
  const expired = await (await call(cashier, 'GET', path, undefined, 200)).json()
  assert.equal(expired.status, 'EXPIRED')
  assert.equal(expired.isExpired, true)
  const replacement = await (await createLink(cashier, path, { forceRegenerate: true })).json()
  assert.equal(replacement.status, 'PENDING')
  assert.notEqual(replacement.payOsOrderCode, link.payOsOrderCode)
  assert.notEqual(replacement.checkoutUrl, link.checkoutUrl)
  assert.deepEqual((await mockCalls()).map(({ pathname }) => pathname.split('/').at(-1)), ['payment-requests', 'cancel', 'payment-requests'])
})

for (const field of ['returnUrl', 'cancelUrl']) {
  test(`create link rejects only the untrusted ${field}`, async (context) => {
    const cashier = await configured(context)
    const { path } = await pending(context, cashier)
    await resetMock()
    await createLink(cashier, path, { [field]: 'https://untrusted.example/pos' }, 400)
    assert.deepEqual(await mockCalls(), [])
  })
}

for (const [field, value] of [['TotalPayable', '"TotalPayable" + 1'], ['Status', "'CANCELLED'"]]) {
  test(`create link rejects a sale invoice with only ${field} changed`, async (context) => {
    const cashier = await configured(context)
    const { path, invoice } = await pending(context, cashier)
    await resetMock()
    sql(`UPDATE sale_invoices SET "${field}" = ${value} WHERE "Id" = ${sqlLiteral(invoice.id)}`)
    await createLink(cashier, path, {}, 409)
    assert.deepEqual(await mockCalls(), [])
  })
}

for (const [field, value] of [['Method', 'CASH'], ['Direction', 'OUT'], ['Status', 'SUCCEEDED'], ['Status', 'CANCELLED']]) {
  test(`create link rejects a payment with only ${field} changed to ${value}`, async (context) => {
    const cashier = await configured(context)
    const { path, payment } = await pending(context, cashier)
    await resetMock()
    sql(`UPDATE payments SET "${field}" = ${sqlLiteral(value)} WHERE "Id" = ${sqlLiteral(payment.id)}`)
    const response = await cashier.context.post(`${path}/payos-link`, { headers: cashier.headers, data: {} })
    assert.ok([400, 409].includes(response.status()))
    assert.deepEqual(await mockCalls(), [])
  })
}

for (const fault of ['http', 'network', 'non-success', 'unsafe-url']) {
  test(`create link handles only the ${fault} upstream failure`, async (context) => {
    const cashier = await configured(context)
    const { path } = await pending(context, cashier)
    context.after(() => resetMock())
    await resetMock({ create: fault })
    const error = await (await createLink(cashier, path, {}, 503)).text()
    for (const key of ['clientId', 'apiKey', 'checksumKey']) assert.ok(!error.includes(payOs[key]))
    assert.ok((await mockCalls()).length >= 1)
    assert.equal((await (await call(cashier, 'GET', path, undefined, 200)).json()).checkoutUrl, null)
  })
}

for (const fault of ['http', 'unsafe-url']) {
  test(`failed rotation retires the cancelled checkout and allows normal retry (${fault})`, async (context) => {
    const cashier = await configured(context)
    const { path, link } = await linked(context, cashier)
    assert.equal((await fetch(link.checkoutUrl)).status, 200)
    context.after(() => resetMock())
    await resetMock({ create: fault })
    await createLink(cashier, path, { forceRegenerate: true }, 503)
    assert.deepEqual((await mockCalls()).map(({ pathname }) => pathname.split('/').at(-1)), ['cancel', 'payment-requests'])
    assert.equal((await fetch(link.checkoutUrl)).status, 410)
    const retired = await (await call(cashier, 'GET', path, undefined, 200)).json()
    assert.equal(retired.status, 'EXPIRED')
    assert.equal(retired.checkoutUrl, null)
    assert.equal(retired.payOsPaymentLinkId, null)
    assert.equal(retired.payOsOrderCode, null)
    await resetMock()
    const replacement = await (await createLink(cashier, path)).json()
    assert.equal(replacement.status, 'PENDING')
    assert.notEqual(replacement.payOsOrderCode, link.payOsOrderCode)
    assert.notEqual(replacement.checkoutUrl, link.checkoutUrl)
    assert.equal((await fetch(replacement.checkoutUrl)).status, 200)
    assert.deepEqual((await mockCalls()).map(({ pathname }) => pathname), ['/v2/payment-requests'])
  })
}

test('a same-total line replacement retires the prior checkout and reconciles its late webhook', async (context) => {
  const cashier = await configured(context)
  const { invoice, path, link } = await linked(context, cashier)
  const salePath = `/api/sales/${invoice.id}`
  const original = invoice.lines.find(line => line.copyId === invoice.copyId)
  const replacement = availableCopy()
  assert.equal((await fetch(link.checkoutUrl)).status, 200)
  await call(cashier, 'POST', `${salePath}/lines`, { copyBarcode: replacement.barcode }, 200)
  const edited = await (await call(cashier, 'DELETE', `${salePath}/lines/${original.id}`, undefined, 200)).json()
  assert.equal(edited.totalPayable, link.amount)
  assert.deepEqual(edited.lines.filter(line => line.status === 'ACTIVE').map(line => line.copyId), [replacement.copyId])
  assert.equal((await fetch(link.checkoutUrl)).status, 410)
  const retired = await (await call(cashier, 'GET', path, undefined, 200)).json()
  assert.equal(retired.status, 'CANCELLED')
  await resetMock()
  await createLink(cashier, path, {}, 409)
  assert.deepEqual(await mockCalls(), [])
  const ack = await (await deliver(await client(context), packet(link))).json()
  assert.equal(ack.outcome, 'RECONCILIATION_REQUIRED')
  assert.equal(sql(`SELECT "MismatchReason" FROM payment_webhook_events WHERE "Id" = ${sqlLiteral(ack.eventId)}`), 'INVALID_PAYMENT_STATE')
  assert.equal((await (await call(cashier, 'GET', salePath, undefined, 200)).json()).status, 'DRAFT')
  assert.equal((await (await call(cashier, 'GET', path, undefined, 200)).json()).status, 'CANCELLED')
  const fresh = await (await call(cashier, 'POST', '/api/payments', paymentRequest(edited), 201)).json()
  const freshLink = await (await createLink(cashier, `/api/payments/${fresh.id}`)).json()
  assert.notEqual(freshLink.checkoutUrl, link.checkoutUrl)
  assert.equal((await fetch(freshLink.checkoutUrl)).status, 200)
})

for (const [missingKey, envName] of [['clientId', 'PayOS__ClientId'], ['apiKey', 'PayOS__ApiKey'], ['checksumKey', 'PayOS__ChecksumKey']]) {
  test(`webhook fails closed with only ${missingKey} missing`, async (context) => {
    const admin = await configured(context, 'admin')
    const { invoice, path, link } = await linked(context, admin)
    const salePath = `/api/sales/${invoice.id}`
    await withBackendPayOsEnv({ [envName]: '' }, async (beUrl) => {
      const isoCtx = await request.newContext({ baseURL: beUrl, extraHTTPHeaders: { Origin: stack.feUrl } })
      context.after(() => isoCtx.dispose())
      const isoAdmin = await login(isoCtx, stack.accounts.admin)
      const { payOs: partial } = await (await call(isoAdmin, 'GET', settings, undefined, 200)).json()
      assert.equal(partial.isConfigured, false)
      const before = events()
      const paymentBefore = await (await call(isoAdmin, 'GET', path, undefined, 200)).json()
      const draftBefore = await (await call(isoAdmin, 'GET', salePath, undefined, 200)).json()
      const isoAnon = await request.newContext({ baseURL: beUrl, extraHTTPHeaders: { Origin: stack.feUrl } })
      context.after(() => isoAnon.dispose())
      const response = await isoAnon.post(webhook, { data: packet(link), headers: { 'Content-Type': 'application/json' } })
      expectStatus(response, 503, `POST ${webhook} missing ${missingKey}`)
      assert.equal(events(), before)
      assert.deepEqual(await (await call(isoAdmin, 'GET', path, undefined, 200)).json(), paymentBefore)
      assert.deepEqual(await (await call(isoAdmin, 'GET', salePath, undefined, 200)).json(), draftBefore)
    })
  })
}

for (const [fault, corrupt, code] of [
  ['missing signature', (value) => { delete value.signature; return value }, 401],
  ['invalid signature', (value) => ({ ...value, signature: '0'.repeat(64) }), 401],
  ['malformed JSON', (value) => JSON.stringify(value).slice(0, -1), 400],
  ['invalid UTF-8', (value) => {
    const json = Buffer.from(JSON.stringify(value))
    json[json.indexOf('BOOK-TEST')] = 0xff
    return json
  }, 400],
  ['excessive body size', (value) => JSON.stringify(value) + ' '.repeat(256 * 1024), 413],
]) {
  test(`webhook rejects only ${fault} without reconciliation mutations`, async (context) => {
    await configured(context, 'admin')
    const before = events()
    await deliver(await client(context), corrupt(packet()), code)
    assert.equal(events(), before)
  })
}

test('dashboard verification ping accepts BOM and authenticated cookies without CSRF', async (context) => {
  const admin = await configured(context, 'admin')
  const before = events()
  const result = await deliver(admin.context, Buffer.from(`\uFEFF${JSON.stringify(packet())}`))
  assert.equal((await result.json()).outcome, 'WEBHOOK_VERIFIED')
  assert.equal(events(), before)
})

for (const [fault, data, outer] of [
  ['unsuccessful flag', {}, { success: false }], ['unsuccessful envelope code', {}, { code: '07' }],
  ['unsuccessful data code', { code: '07' }, {}], ['zero amount', { amount: 0 }, {}], ['negative amount', { amount: -1 }, {}],
]) {
  test(`valid signed webhook ignores ${fault} without settling`, async (context) => {
    const cashier = await configured(context)
    const { link, path } = await linked(context, cashier)
    const result = await deliver(await client(context), packet(link, data, outer))
    assert.equal((await result.json()).outcome, 'IGNORED_OUTBOUND')
    assert.equal((await (await call(cashier, 'GET', path, undefined, 200)).json()).status, 'PENDING')
  })
}

test('exact payment webhook settles the draft, sale copy and event once, without affecting cash', async (context) => {
  const cashier = await configured(context)
  const before = (await cashSession(cashier)).theoreticalBalance
  const member = JSON.parse(sql(`WITH fixture AS (
    SELECT customer."Id", current_tier."Id" AS tier, next_tier."Id" AS "nextTier", next_tier."MinSpend" - 1 AS "spend"
    FROM customers customer CROSS JOIN membership_tiers current_tier CROSS JOIN membership_tiers next_tier
    WHERE current_tier."RankOrder" = (SELECT min("RankOrder") FROM membership_tiers)
    AND next_tier."RankOrder" = current_tier."RankOrder" + 1 ORDER BY customer."Id" LIMIT 1
    ), updated AS (
    UPDATE customers SET "EligibleSpend" = fixture."spend", "TierId" = fixture.tier FROM fixture
    WHERE customers."Id" = fixture."Id" RETURNING fixture.*
    ) SELECT row_to_json(updated) FROM updated`))
  const { link, path, invoice } = await linked(context, cashier, member.Id)
  const message = packet(link)
  const anonymous = await client(context)
  const eventCount = events()
  assert.equal((await (await deliver(anonymous, message)).json()).outcome, 'MATCHED')
  const settled = await (await call(cashier, 'GET', path, undefined, 200)).json()
  const sale = await (await call(cashier, 'GET', `/api/sales/${invoice.id}`, undefined, 200)).json()
  assert.equal(settled.status, 'SUCCEEDED')
  assert.ok(settled.paidAt)
  assert.equal(settled.bankReference, message.data.reference)
  assert.equal(sale.status, 'PAID')
  assert.match(sale.invoiceNo, /^HD-\d{6}$/)
  assert.equal(sql(`SELECT "Status" FROM book_copies WHERE "Id" = ${sqlLiteral(invoice.copyId)}`), 'SOLD')
  assert.equal((await (await deliver(anonymous, message)).json()).duplicate, true)
  assert.equal(events(), eventCount + 1)
  const settledMember = JSON.parse(sql(`SELECT row_to_json(member) FROM (
    SELECT "EligibleSpend", "TierId" FROM customers WHERE "Id" = ${sqlLiteral(member.Id)}
    ) member`))
  assert.equal(settledMember.EligibleSpend, member.spend + link.amount)
  assert.equal(settledMember.TierId, member.nextTier)
  assert.equal((await cashSession(cashier)).theoreticalBalance, before)
})

for (const reason of ['REFERENCE_NOT_FOUND', 'PAYMENT_LINK_MISMATCH', 'UNDERPAID', 'OVERPAID', 'EXPIRED_LATE', 'INVALID_PAYMENT_STATE', 'ALREADY_SETTLED']) {
  test(`signed webhook isolates ${reason} and stores an unprocessed reconciliation`, async (context) => {
    const admin = await configured(context, 'admin')
    const { link, path, payment } = await linked(context, admin)
    const anonymous = await client(context)
    const overrides = {}
    let expected = 'PENDING'
    if (reason === 'REFERENCE_NOT_FOUND') overrides.orderCode = 123
    if (reason === 'PAYMENT_LINK_MISMATCH') overrides.paymentLinkId = 'unrelated-payment-link-id'
    if (reason === 'UNDERPAID') overrides.amount = link.amount - 1
    if (reason === 'OVERPAID') overrides.amount = link.amount + 1
    if (reason === 'EXPIRED_LATE') {
      sql(`UPDATE payments SET "PayOsExpiresAt" = now() - interval '1 minute' WHERE "Id" = ${sqlLiteral(payment.id)}`)
      expected = 'EXPIRED'
    }
    if (reason === 'INVALID_PAYMENT_STATE') {
      sql(`UPDATE payments SET "Status" = 'CANCELLED' WHERE "Id" = ${sqlLiteral(payment.id)}`)
      expected = 'CANCELLED'
    }
    if (reason === 'ALREADY_SETTLED') {
      assert.equal((await (await deliver(anonymous, packet(link))).json()).outcome, 'MATCHED')
      expected = 'SUCCEEDED'
    }
    const result = await (await deliver(anonymous, packet(link, overrides))).json()
    assert.equal(result.outcome, 'RECONCILIATION_REQUIRED')
    const stored = JSON.parse(sql(`SELECT row_to_json(event) FROM payment_webhook_events event WHERE "Id" = ${sqlLiteral(result.eventId)}`))
    assert.equal(stored.Provider, 'payos')
    assert.equal(stored.MismatchReason, reason)
    assert.equal(stored.ReconciliationStatus, 'PENDING')
    assert.ok(Number(sql(`SELECT count(*) FROM audit_logs WHERE "EntityId" = ${sqlLiteral(result.eventId)} AND "ActorId" IS NULL`)) > 0)
    assert.equal((await (await call(admin, 'GET', path, undefined, 200)).json()).status, expected)
  })
}

for (const role of ['cashier', 'inventory']) {
  for (const action of ['list', 'resolve']) {
    test(`reconciliation ${action} returns 403 for ${role}`, async (context) => {
      const admin = await configured(context, 'admin')
      const { link } = await linked(context, admin)
      const ack = await (await deliver(await client(context), packet(link, { amount: link.amount + 1 }))).json()
      assert.equal(ack.outcome, 'RECONCILIATION_REQUIRED')
      const assignee = await actor(context, role)
      if (action === 'list') await call(assignee, 'GET', reconciliation, undefined, 403)
      else await call(assignee, 'POST', `${reconciliation}/${ack.eventId}/resolve`, { action: 'IGNORE', reason: 'Fixture review reason' }, 403)
    })
  }
}

for (const action of ['APPROVE_AND_SETTLE', 'MARK_RESOLVED', 'IGNORE', 'blank reason']) {
  test(`admin reconciliation handles ${action}`, async (context) => {
    const admin = await configured(context, 'admin')
    const { invoice, link, path, payment } = await linked(context, admin)
    const ack = await (await deliver(await client(context), packet(link, { amount: link.amount + 1 }))).json()
    assert.equal(ack.outcome, 'RECONCILIATION_REQUIRED')
    const listing = await (await call(admin, 'GET', reconciliation, undefined, 200)).json()
    assert.ok(JSON.stringify(listing).includes(ack.eventId))
    const blank = action === 'blank reason'
    await call(admin, 'POST', `${reconciliation}/${ack.eventId}/resolve`, {
      action: blank ? 'IGNORE' : action, targetPaymentId: payment.id, reason: blank ? ' ' : 'Fixture review reason',
    }, blank ? 400 : 200)
    const expected = action === 'APPROVE_AND_SETTLE'
    assert.equal((await (await call(admin, 'GET', path, undefined, 200)).json()).status, expected ? 'SUCCEEDED' : 'PENDING')
    assert.equal((await (await call(admin, 'GET', `/api/sales/${invoice.id}`, undefined, 200)).json()).status, expected ? 'PAID' : 'DRAFT')
    assert.equal(sql(`SELECT "ReconciliationStatus" FROM payment_webhook_events WHERE "Id" = ${sqlLiteral(ack.eventId)}`),
      blank ? 'PENDING' : action === 'IGNORE' ? 'IGNORED' : 'RESOLVED')
  })
}

for (const action of ['complete', 'cancel']) {
  test(`sale ${action} verifies link cancellation is best-effort`, async (context) => {
    const cashier = await configured(context)
    await cashSession(cashier)
    const { invoice, path } = await linked(context, cashier)
    await resetMock({ cancel: 'http' })
    const data = action === 'complete' ? { method: 'CASH', idempotencyKey: randomUUID(), cashReceived: invoice.totalPayable }
      : { reason: 'Fixture cancel' }
    await call(cashier, 'POST', `/api/sales/${invoice.id}/${action}`, data, 200)
    assert.equal((await (await call(cashier, 'GET', path, undefined, 200)).json()).status, 'CANCELLED')
    assert.ok((await mockCalls()).some(({ pathname }) => pathname.endsWith('/cancel')))
  })
}

for (const provider of ['sepay', 'casso', 'generic']) {
  test(`legacy ${provider} webhook route is not routable`, async (context) => {
    const response = await (await client(context)).post(`/api/payment-webhooks/${provider}`, { data: packet() })
    assert.ok([404, 405].includes(response.status()), `Expected retired route but received HTTP ${response.status()}`)
  })
}

test('legacy VietQR payment link is not routable', async (context) => {
  const cashier = await actor(context, 'cashier')
  const { path } = await pending(context, cashier)
  const response = await cashier.context.post(`${path}/vietqr`, { headers: cashier.headers, data: {} })
  assert.ok([404, 405].includes(response.status()), `Expected retired route but received HTTP ${response.status()}`)
})

test('overview entrypoint returns PayOS KPI fields', async (context) => {
  const admin = await actor(context)
  const overview = await (await call(admin, 'GET', '/api/reports/overview', undefined, 200)).json()
  assert.equal(typeof overview.payOsSuccessRatePct, 'number')
  assert.equal(typeof overview.attention.payOsPendingOrFailedCount, 'number')
})

test('revenue/expense entrypoint returns PayOS channel labels', async (context) => {
  const admin = await actor(context)
  const report = await (await call(admin, 'GET', '/api/reports/revenue-expense', undefined, 200)).text()
  assert.ok(/PayOS/.test(report), 'Revenue/expense source channel labels must include PayOS')
  assert.doesNotMatch(report, /VietQR/i)
})
