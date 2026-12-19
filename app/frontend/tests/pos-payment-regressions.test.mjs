import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

function loadComponent(file, name, { payment, document, HTMLElement } = {}) {
  const effects = []
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React },
  }).outputText
  const exports = {}
  const hooks = {
    ...React,
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: () => ({ current: null }),
    useEffect: () => {},
    useLayoutEffect: effect => effects.push(effect),
    useEffectEvent: callback => callback,
  }
  vm.runInNewContext(compiled, {
    exports,
    React,
    document,
    HTMLElement,
    URLSearchParams,
    window: { location: { search: '?paymentId=payment-1' } },
    require(id) {
      if (id === 'react') return { ...hooks, default: React }
      if (id === 'react-dom') return { createPortal: node => node }
      if (id.endsWith('/cn')) return { cn: (...classes) => classes.filter(Boolean).join(' ') }
      if (id.endsWith('pos-transaction.utils')) return { formatVnd: amount => `${amount} ₫` }
      if (id.endsWith('vietqr-svg')) return { generateVietQrSvg: () => null }
      if (id.endsWith('pos-payment.hook')) return {
        usePaymentDetailQuery: () => ({ data: payment, isPending: false, isError: false }),
        usePaymentReconciliationsQuery: () => ({ data: [], isPending: false, isError: false }),
        useResolvePaymentReconciliationMutation: () => ({ isPending: false }),
      }
      return { Button: 'button', Logo: 'span', CheckCircle2: 'svg', Clock3: 'svg', QrCode: 'svg' }
    },
  })
  return { Component: exports[name], effects }
}

function findNode(node, predicate) {
  if (!node || typeof node !== 'object') return undefined
  if (Array.isArray(node)) return node.map(child => findNode(child, predicate)).find(Boolean)
  return predicate(node) ? node : findNode(node.props?.children, predicate)
}

test('cart card bounds its non-shrinking actions while preserving their wrapping row', () => {
  const { Component } = loadComponent('components/common/Card/Card.tsx', 'Card')
  const actions = React.createElement('div', { className: 'flex max-w-full flex-wrap gap-2' },
    ...['Kiểm tra giá', 'Hủy hóa đơn', 'Chọn nhanh theo bộ truyện'].map(label => React.createElement('button', { key: label }, label)))
  const tree = Component({ title: 'Giỏ hàng tại quầy', headerClassName: 'flex-wrap', action: actions })
  const slot = findNode(tree, node => node.props?.children === actions)
  assert.match(slot.props.className, /\bmax-w-full\b/)
  assert.match(slot.props.className, /\bshrink-0\b/)
  assert.match(renderToStaticMarkup(tree), /Chọn nhanh theo bộ truyện/)
})

for (const status of ['SUCCEEDED', 'PENDING']) {
  test(`customer display shows bank reference only after authoritative ${status} state`, () => {
    const { Component } = loadComponent('features/pos/pages/PosCustomerDisplayPage.tsx', 'default', {
      payment: { id: 'payment-1', paymentNo: 'TT-001', amount: 75_000, status, bankReference: 'BANK-EXACT-001', qrExpiresAt: '2030-01-01T00:00:00Z' },
    })
    const html = renderToStaticMarkup(Component())
    if (status === 'SUCCEEDED') {
      assert.match(html, /Mã giao dịch ngân hàng: BANK-EXACT-001/)
      assert.doesNotMatch(html, /Thời gian còn lại/)
    } else {
      assert.doesNotMatch(html, /Mã giao dịch ngân hàng/)
      assert.match(html, /Thời gian còn lại/)
    }
  })
}

test('paid customer display does not invent a bank reference when none was returned', () => {
  const { Component } = loadComponent('features/pos/pages/PosCustomerDisplayPage.tsx', 'default', {
    payment: { id: 'payment-1', paymentNo: 'TT-001', amount: 75_000, status: 'SUCCEEDED' },
  })
  const html = renderToStaticMarkup(Component())
  assert.match(html, /Đã thanh toán/)
  assert.doesNotMatch(html, /Mã giao dịch ngân hàng|undefined/)
})

test('reconciliation modal focuses inside, traps both tab directions, handles Escape and restores its trigger', () => {
  const listeners = new Map()
  const document = {
    body: {},
    activeElement: null,
    addEventListener: (name, handler) => listeners.set(name, handler),
    removeEventListener: (name, handler) => { assert.equal(listeners.get(name), handler); listeners.delete(name) },
  }
  class Element {
    constructor({ disabled = false, visible = true } = {}) { this.tabIndex = 0; this.disabled = disabled; this.visible = visible; this.isConnected = true }
    focus() { document.activeElement = this }
    matches() { return this.disabled }
    getClientRects() { return this.visible ? [{}] : [] }
  }
  const trigger = new Element()
  const first = new Element()
  const last = new Element()
  const disabled = new Element({ disabled: true })
  const hidden = new Element({ visible: false })
  const dialog = new Element()
  let controls = [first, last, disabled, hidden]
  dialog.querySelectorAll = () => controls
  dialog.contains = element => element === dialog || controls.includes(element)
  trigger.focus()
  const { Component, effects } = loadComponent('features/pos/components/PaymentReconciliationDrawer.tsx', 'PaymentReconciliationDrawer', { document, HTMLElement: Element })
  let closed = 0
  const tree = Component({ open: true, onClose: () => { closed++ } })
  const panel = findNode(tree, node => node.props?.role === 'dialog')
  assert.equal(panel.props['aria-modal'], 'true')
  panel.props.ref.current = dialog
  findNode(tree, node => node.type === 'button').props.ref.current = first
  const cleanup = effects[0]()
  assert.equal(document.activeElement, first)
  const key = (value, shiftKey = false, defaultPrevented = false) => {
    const event = { key: value, shiftKey, defaultPrevented, preventDefault() { this.defaultPrevented = true } }
    listeners.get('keydown')(event)
    return event.defaultPrevented
  }
  assert.equal(key('Tab', true), true)
  assert.equal(document.activeElement, last)
  assert.equal(key('Tab'), true)
  assert.equal(document.activeElement, first)
  assert.equal(key('Tab'), false)
  trigger.focus()
  assert.equal(key('Tab'), true)
  assert.equal(document.activeElement, first)
  controls = []
  assert.equal(key('Tab'), true)
  assert.equal(document.activeElement, dialog)
  assert.equal(key('Escape', false, true), true)
  assert.equal(closed, 0)
  assert.equal(key('Escape'), true)
  assert.equal(closed, 1)
  cleanup()
  assert.equal(document.activeElement, trigger)
  assert.equal(listeners.size, 0)
})
