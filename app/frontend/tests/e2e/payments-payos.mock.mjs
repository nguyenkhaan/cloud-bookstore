import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

let nextCreate = 'success'
let nextCancel = 'success'
const calls = []
const links = new Map()

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://127.0.0.1')
  const send = (status, payload) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(payload))
  }
  if (req.method === 'GET' && pathname === '/fixture') return send(200, { calls })

  if (req.method === 'POST') {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    let body
    try {
      body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}
    } catch {
      return send(400, { code: '99' })
    }
    if (pathname === '/fixture') {
      nextCreate = body.create ?? 'success'
      nextCancel = body.cancel ?? 'success'
      calls.length = 0
      return send(200, { ready: true })
    }
    calls.push({ pathname, body, clientId: req.headers['x-client-id'], apiKey: req.headers['x-api-key'] })
    if (pathname === '/v2/payment-requests') {
      if (typeof body.description !== 'string' || body.description.length === 0 || body.description.length > 9) {
        return send(400, { code: '99', desc: 'Invalid transfer description' })
      }
      const mode = nextCreate
      if (mode === 'http') return send(500, { code: '99', desc: 'Temporary upstream error' })
      if (mode === 'network') return req.socket.destroy()
      if (mode === 'non-success') return send(200, { code: '99', desc: 'Rejected by upstream' })
      const { orderCode, amount } = body
      const paymentLinkId = randomUUID().replaceAll('-', '')
      const checkoutUrl = mode === 'unsafe-url'
        ? 'mailto:checkout@example.test'
        : `http://127.0.0.1:${server.address().port}/checkout/${paymentLinkId}`
      const data = { orderCode, paymentLinkId, amount, checkoutUrl, status: 'PENDING' }
      links.set(paymentLinkId, data)
      links.set(String(orderCode), data)
      return send(200, { code: '00', desc: 'success', data })
    }
    const cancel = pathname.match(/^\/v2\/payment-requests\/([^/]+)\/cancel$/)
    if (cancel) {
      const mode = nextCancel
      nextCancel = 'success'
      if (mode === 'http') return send(500, { code: '99' })
      const data = links.get(cancel[1])
      if (!data) return send(404, { code: '99' })
      data.status = 'CANCELLED'
      return send(200, { code: '00', data })
    }
  }
  const lookup = pathname.match(/^\/v2\/payment-requests\/([^/]+)$/)
  if (req.method === 'GET' && lookup) {
    const data = links.get(lookup[1])
    return data ? send(200, { code: '00', data: { ...data, id: data.paymentLinkId } }) : send(404, { code: '99' })
  }
  if (req.method === 'GET' && pathname.startsWith('/checkout/') && links.has(pathname.slice('/checkout/'.length))) {
    if (links.get(pathname.slice('/checkout/'.length)).status === 'CANCELLED') {
      return send(410, { code: '99', desc: 'Checkout cancelled' })
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    return res.end('<!doctype html><title>PayOS fixture</title><h1>PayOS hosted checkout</h1>')
  }
  return send(404, { code: '99' })
})

server.listen(0, '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}`))
