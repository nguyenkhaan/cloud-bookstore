import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as paymentDisplay from '../src/features/pos/pos-payment-display.ts'
const { getPayOsDisplay, sourceMismatchMessage } = paymentDisplay
const checkout = 'https://pay.payos.test/checkout'
const future = () => new Date(Date.now() + 600_000).toISOString()

function loadComponent(file, name, { payment, document, HTMLElement, useState, queue, resolve } = {}) {
  const effects = []
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React },
  }).outputText
  const exports = {}
  const hooks = {
    ...React,
    useState: useState ?? (initial => [typeof initial === 'function' ? initial() : initial, () => {}]),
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
      if (id.endsWith('pos-transaction.utils')) return { formatVnd: amount => `${amount} ₫`, paymentStatusLabel: { idle: 'Chưa thanh toán' } }
      if (id === 'react-router-dom') return { useSearchParams: () => [new URLSearchParams('paymentId=payment-1')] }
      if (id === '@tanstack/react-query') return { useQueryClient: () => ({}) }
      if (id.endsWith('pos-payment-display')) return paymentDisplay
      if (id.endsWith('pos-display-channel')) return { customerDisplayUrl: id => '/pos/customer-display?paymentId=' + id }
      if (id.endsWith('pos-payment.hook')) return {
        usePaymentDetailQuery: () => ({ data: payment, isPending: false, isError: false }),
        usePaymentReconciliationsQuery: queue ?? (() => ({ data: { items: [], totalCount: 0, pageSize: 25 }, isPending: false, isError: false })),
        useResolvePaymentReconciliationMutation: () => ({ isPending: false, mutate: resolve }),
      }
      return { Button: 'button', Card: 'section', Badge: 'span', SelectBox: 'select-box', TextField: 'text-field', Logo: 'span', CheckCircle2: 'svg', Clock3: 'svg', CreditCard: 'svg', WalletCards: 'svg' }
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
      payment: { id: 'payment-1', paymentNo: 'TT-001', amount: 75_000, status, bankReference: 'BANK-EXACT-001', checkoutUrl: checkout, payOsExpiresAt: future() },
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

for (const status of ['PENDING', 'SUCCEEDED', 'EXPIRED', 'CANCELLED', 'FAILED']) {
  test(`cashier and customer never display an actionable checkout link for ${status} except PENDING`, () => {
    const payment = { id: 'payment-1', amount: 75_000, status, checkoutUrl: checkout, payOsOrderCode: 123456, payOsExpiresAt: future(), isExpired: false }
    const panel = loadComponent('features/pos/components/PosPaymentPanel.tsx', 'PosPaymentPanel').Component
    const page = loadComponent('features/pos/pages/PosCustomerDisplayPage.tsx', 'default', { payment }).Component
    for (const tree of [panel({ total: payment.amount, method: 'payos', status: 'idle', payment }), page()]) {
      assert.equal(Boolean(findNode(tree, node => node.props?.['data-testid'] === 'payos-checkout-link')), status === 'PENDING')
    }
  })
}

test('local expiry and authoritative expiry each hide the checkout link while payment is still pending', () => {
  const now = Date.now()
  const payment = { status: 'PENDING', checkoutUrl: checkout, payOsOrderCode: 123456 }
  assert.equal(getPayOsDisplay({ ...payment, payOsExpiresAt: new Date(now).toISOString(), isExpired: false }, now).checkoutUrl, null)
  assert.equal(getPayOsDisplay({ ...payment, payOsExpiresAt: new Date(now + 60_000).toISOString(), isExpired: true }, now).checkoutUrl, null)
})

const draftSource = { sourceStatus: 'DRAFT', totalPayable: 75_000, lines: [{ id: 'line-1', finalPrice: 75_000 }] }
const pendingSaleLink = { id: 'payment-1', paymentType: 'SALE', status: 'PENDING', amount: 75_000,
  checkoutUrl: checkout, payOsOrderCode: 123456, payOsExpiresAt: future(), sourceSummary: draftSource }

for (const [fault, change, canCreateLink] of [
  ['changed total', { totalPayable: 95_000 }, true],
  ['empty cart', { lines: [] }, false],
  ['non-draft sale', { sourceStatus: 'CANCELLED' }, false],
]) {
  test(`an issued sale checkout link stops soliciting payment on both screens after source change: ${fault}`, () => {
    const changedSource = { ...draftSource, ...change }
    const payment = { ...pendingSaleLink, sourceSummary: changedSource }
    const now = Date.now()
    const display = getPayOsDisplay(payment, now)
    assert.equal(display.sourceMismatch, true)
    assert.equal(display.checkoutUrl, null)
    assert.equal(display.secondsLeft, null)
    assert.equal(display.canCreateLink, canCreateLink)

    const page = loadComponent('features/pos/pages/PosCustomerDisplayPage.tsx', 'default', { payment }).Component
    const panel = loadComponent('features/pos/components/PosPaymentPanel.tsx', 'PosPaymentPanel').Component
    const cashier = panel({ total: changedSource.totalPayable, method: 'payos', status: 'idle',
      payment: pendingSaleLink, currentSale: changedSource, onCreatePayOsLink: () => {} })
    for (const tree of [page(), cashier]) {
      assert.equal(findNode(tree, node => node.props?.['data-testid'] === 'payos-checkout-link'), undefined)
      assert.ok(findNode(tree, node => node.props?.children === sourceMismatchMessage
        || Array.isArray(node.props?.children) && node.props.children.includes(sourceMismatchMessage)))
    }
    assert.equal(Boolean(findNode(cashier, node => node.props?.['data-testid'] === 'create-payos-link-btn')), canCreateLink)
  })
}

test('a pending checkout link remains actionable for a matching draft or without an applicable sale source', () => {
  for (const payment of [pendingSaleLink, { ...pendingSaleLink, sourceSummary: null },
    { ...pendingSaleLink, paymentType: 'RENTAL', sourceSummary: { ...draftSource, sourceStatus: 'ACTIVE' } }]) {
    const display = getPayOsDisplay(payment, Date.now())
    assert.equal(display.checkoutUrl, pendingSaleLink.checkoutUrl)
    assert.equal(display.sourceMismatch, false)
  }
})

test('a same-total copy swap, repricing, or customer change hides stale checkout and permits a fresh attempt', () => {
  const sourceSummary = {
    ...draftSource, customerId: 'customer-1', lines: [
      { id: 'line-1', copyBarcode: 'BC-1', finalPrice: 50_000 },
      { id: 'line-2', copyBarcode: 'BC-2', finalPrice: 25_000 },
    ],
  }
  const payment = { ...pendingSaleLink, sourceSummary }
  for (const changed of [
    { ...sourceSummary, lines: [{ ...sourceSummary.lines[0], id: 'line-3', copyBarcode: 'BC-3' }, sourceSummary.lines[1]] },
    { ...sourceSummary, lines: sourceSummary.lines.map((line, index) => ({ ...line, finalPrice: line.finalPrice + (index === 0 ? 5000 : -5000) })) },
    { ...sourceSummary, customerId: 'customer-2' },
  ]) {
    const display = getPayOsDisplay(payment, Date.now(), changed)
    assert.equal(changed.totalPayable, payment.amount)
    assert.equal(display.sourceMismatch, true)
    assert.equal(display.checkoutUrl, null)
    assert.equal(display.canCreateLink, true)
  }
  const reordered = { ...sourceSummary, lines: sourceSummary.lines.toReversed() }
  assert.equal(getPayOsDisplay(payment, Date.now(), reordered).checkoutUrl, checkout)

  const cancelled = { ...payment, status: 'CANCELLED' }
  const { Component } = loadComponent('features/pos/pages/PosCustomerDisplayPage.tsx', 'default', { payment: cancelled })
  const html = renderToStaticMarkup(Component())
  assert.doesNotMatch(html, /data-testid="payos-checkout-link"/)
  assert.match(html, /Giao dịch đã hủy/)
})

test('cashier cart-change alert survives a cleared payment and disappears when fresh checkout is established', () => {
  const { Component } = loadComponent('features/pos/components/PosPaymentPanel.tsx', 'PosPaymentPanel')
  const requests = []
  const changedSource = { ...draftSource, lines: [{ id: 'replacement', finalPrice: 75_000 }] }
  const props = { total: changedSource.totalPayable, method: 'payos', status: 'idle', currentSale: changedSource,
    onCreatePayOsLink: force => requests.push(force) }
  const getByTestId = (tree, testId) => findNode(tree, node => node.props?.['data-testid'] === testId)
  const retired = Component({ ...props, staleLinkNotice: true })
  const alert = getByTestId(retired, 'payos-source-mismatch-alert')
  assert.equal(alert.props.role, 'alert')
  assert.equal(alert.props.children, sourceMismatchMessage)
  assert.equal(getByTestId(retired, 'payos-checkout-link'), undefined)
  const create = getByTestId(retired, 'create-payos-link-btn')
  assert.equal(create.props.disabled, false)
  create.props.onClick()
  assert.deepEqual(requests, [undefined])

  const fresh = Component({ ...props, payment: { ...pendingSaleLink, id: 'payment-2', sourceSummary: changedSource } })
  assert.equal(getByTestId(fresh, 'payos-source-mismatch-alert'), undefined)
  assert.equal(getByTestId(fresh, 'payos-checkout-link').props.href, checkout)
})

test('all PayOS links and actions enforce a minimum 44 pixel touch target', () => {
  const panel = loadComponent('features/pos/components/PosPaymentPanel.tsx', 'PosPaymentPanel').Component
  const display = loadComponent('features/pos/pages/PosCustomerDisplayPage.tsx', 'default', { payment: pendingSaleLink }).Component
  const props = { total: 75_000, method: 'payos', status: 'idle', currentSale: draftSource, payment: { ...pendingSaleLink, payOsOrderCode: null, sourceSummary: draftSource } }
  const controls = [
    [panel({ ...props, onCreatePayOsLink: () => {} }), 'create-payos-link-btn'],
    [panel({ ...props, payment: { ...props.payment, status: 'EXPIRED' }, onCreatePayOsLink: () => {} }), 'regenerate-payos-link-btn'],
    [panel({ ...props, payment: { ...props.payment, payOsOrderCode: 123456 } }), 'payos-checkout-link'],
    [panel(props), 'open-customer-display-link'],
    [display(), 'payos-checkout-link'],
  ]
  for (const [tree, testId] of controls) {
    const control = findNode(tree, node => node.props?.['data-testid'] === testId)
    assert.ok(control, `${testId} must be rendered`)
    const className = control.props.className
    assert.match(className, /\bmin-h-11\b/, `${testId} must have at least 44px height`)
    assert.match(className, /\bmin-w-11\b/, `${testId} must have at least 44px width`)
  }
})

test('cashier can retry a pending payment without a checkout link, with button loading only while generation is in flight', () => {
  const { Component } = loadComponent('features/pos/components/PosPaymentPanel.tsx', 'PosPaymentPanel')
  const responses = []
  const props = { total: 75_000, method: 'payos', status: 'idle', payment: { id: 'same-payment', status: 'PENDING' }, onCreatePayOsLink: force => responses.push(force) }
  const button = tree => findNode(tree, node => node.props?.['data-testid'] === 'create-payos-link-btn')
  const busy = button(Component({ ...props, loading: true }))
  assert.equal(busy.props.loading, true)
  assert.equal(busy.props.disabled, true)
  const retry = button(Component(props))
  assert.equal(retry.props.disabled, false)
  retry.props.onClick()
  assert.deepEqual(responses, [undefined])
  assert.equal(button(Component({ ...props, payment: { ...props.payment, payOsOrderCode: 123456 } })), undefined)
})

function componentState() {
  let states
  let index
  return {
    render(component, props, store) {
      states = store
      index = 0
      return component(props)
    },
    useState(initial) {
      const store = states
      const key = index++
      if (!(key in store)) store[key] = typeof initial === 'function' ? initial() : initial
      return [store[key], value => { store[key] = value }]
    },
  }
}

test('reconciliation forms keep action, reason and target isolated per event', () => {
  const state = componentState()
  const submitted = []
  const items = ['first-event', 'second-event'].map(eventId => ({ eventId, status: 'PENDING', externalEventId: eventId, amount: 75_000, transferContent: 'QR memo', bankReference: 'BANK-ID' }))
  const { Component } = loadComponent('features/pos/components/PaymentReconciliationDrawer.tsx', 'PaymentReconciliationDrawer', {
    document: { body: {} }, useState: state.useState,
    queue: () => ({ data: { items, totalCount: 2, pageSize: 25 } }),
    resolve: value => submitted.push(JSON.parse(JSON.stringify(value))),
  })
  const dialog = state.render(Component, { open: true }, [])
  const formNodes = items.map(({ eventId }) => findNode(dialog, node => node.key === eventId && node.type === 'article'))
  assert.equal(findNode(formNodes[0], node => node.props?.children === 'QR memo').type, 'dd')
  assert.equal(findNode(formNodes[0], node => node.props?.children === 'BANK-ID').type, 'dd')
  const stores = [[], []]
  const form = index => {
    const node = findNode(formNodes[index], child => child.props?.item?.eventId === items[index].eventId)
    return state.render(node.type, node.props, stores[index])
  }
  const fields = tree => ({
    action: findNode(tree, node => node.type === 'select-box'),
    reason: findNode(tree, node => node.type === 'textarea'),
    target: findNode(tree, node => node.type === 'text-field'),
    submit: findNode(tree, node => node.props?.['data-testid'] === 'resolve-reconciliation-submit'),
  })
  const first = fields(form(0))
  first.action.props.onChange('APPROVE_AND_SETTLE')
  first.reason.props.onChange({ target: { value: 'First reason' } })
  fields(form(0)).target.props.onChange({ target: { value: 'some-id' } })
  const second = fields(form(1))
  assert.equal(second.reason.props.value, '')
  assert.equal(second.action.props.value, 'MARK_RESOLVED')
  assert.equal(second.target, undefined)
  assert.equal(second.submit.props.disabled, true)
  second.reason.props.onChange({ target: { value: 'Second reason' } })
  fields(form(1)).submit.props.onClick()
  fields(form(0)).submit.props.onClick()
  assert.deepEqual(submitted, [
    { eventId: 'second-event', action: 'MARK_RESOLVED', reason: 'Second reason' },
    { eventId: 'first-event', action: 'APPROVE_AND_SETTLE', reason: 'First reason', targetPaymentId: 'some-id' },
  ])
})

test('reconciliation drawer starts at pending, requests later pages and resets page on filtering', () => {
  const state = componentState()
  const requested = []
  const { Component } = loadComponent('features/pos/components/PaymentReconciliationDrawer.tsx', 'PaymentReconciliationDrawer', {
    document: { body: {} }, useState: state.useState,
    queue: (...args) => { requested.push(args); return { data: { items: [], totalCount: 60, pageSize: 25 } } },
  })
  const store = []
  const render = () => state.render(Component, { open: true }, store)
  findNode(render(), node => node.props?.children === 'Trang sau').props.onClick()
  const filter = findNode(render(), node => node.type === 'select-box')
  assert.equal(filter.props.options.length, 4)
  filter.props.onChange('RESOLVED')
  render()
  assert.deepEqual(requested, [[true, 'PENDING', 1], [true, 'PENDING', 2], [true, 'RESOLVED', 1]])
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
