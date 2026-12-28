import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

// Run the real component handlers with deterministic query results and hook state.
function mount(file, name, data, options = {}) {
  const slots = [], effects = [], requests = []
  let cursor, changed, tree
  const query = { data, isLoading: false, isError: false, refetch: () => { query.retries++ }, retries: 0, saveResult: data }
  const location = { pathname: options.pathname ?? '/settings/rental' }
  const navigations = []
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const i = cursor++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; changed = true }]
    },
    useEffect(fn, deps) {
      const i = cursor++
      if (!slots[i] || deps.some((v, j) => v !== slots[i][j])) { slots[i] = deps; effects.push(fn) }
    },
    useMemo: fn => fn(),
  }
  const panels = Object.fromEntries(['RentalPolicySettings', 'MembershipTierSettings', 'RbacMatrixSettings', 'IntegrationSettings'].map(n => [n, n]))
  const hooks = new Proxy({}, { get: (_, key) => () => String(key).startsWith('useUpdate')
    ? { isPending: query.mutationPending ?? false, mutateAsync: async body => { requests.push(JSON.parse(JSON.stringify(body))); return query.saveResult } }
    : query })
  const code = ts.transpileModule(readFileSync(new URL(`../src/features/settings/${file}`, import.meta.url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, { exports, React, require: id => {
    if (id === 'react') return React
    if (id.endsWith('settings.hook')) return hooks
    if (id.endsWith('features/auth/role')) return { normalizeRoleCode: value => ['ADMIN', 'CASHIER', 'INVENTORY_MANAGER'].includes(value) ? value : null }
    if (id.endsWith('settings-tabs')) return {
      getVisibleSettingsTabs: role => role === 'ADMIN'
        ? [{ key: 'rental', label: 'Tham số thuê' }, { key: 'tiers', label: 'Hạng thành viên' }, { key: 'rbac', label: 'Ma trận phân quyền' }, { key: 'integrations', label: 'Tích hợp' }]
        : [{ key: 'rental', label: 'Tham số thuê' }, { key: 'tiers', label: 'Hạng thành viên' }],
    }
    if (id === 'react-router-dom') return { useLocation: () => location, useNavigate: () => path => navigations.push(path) }
    if (id.endsWith('auth.hook')) return { useAuth: () => ({ session: { user: { roleCode: options.roleCode ?? 'ADMIN' } } }) }
    if (id.endsWith('workspace.route')) return {
      workspacePathFor: item => ({ overview: '/dashboard', warehouse: '/suppliers' })[item],
    }
    if (id.endsWith('usePermissions')) return { usePermissions: () => ({ can: () => true }) }
    if (id.endsWith('settings.route')) return { settingsPaths: { rental: '/settings/rental', tiers: '/settings/tiers', rbac: '/settings/rbac', integrations: '/settings/integrations' } }
    return { ...panels, Button: 'button', TextField: 'input', NumberInput: 'input', ConfirmationDialog: 'confirmation', notify: { success() {}, error() {} }, MainLayout: 'MainLayout', SettingsTabBar: 'SettingsTabBar' }
  } })
  function render() {
    let count = 0
    do {
      changed = false; cursor = 0
      tree = exports[name](options.props ?? { isAdmin: true })
      effects.splice(0).forEach(fn => fn())
      assert.ok(++count < 20, 'render must settle')
    } while (changed)
    return tree
  }
  function nodes(node) {
    if (!node || typeof node !== 'object') return []
    if (Array.isArray(node)) return node.flatMap(nodes)
    return [node, ...nodes(node.props?.children), ...nodes(node.props?.actions)]
  }
  function text(node) { return typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join('') : text(node?.props?.children ?? '') }
  const find = predicate => nodes(tree).find(predicate)
  // NumberInput takes a parsed number through onValueChange; let tests drive it like a plain input.
  const input = id => {
    const node = find(n => n.props?.id === id)
    if (!node?.props?.onValueChange) return node
    return { ...node, props: { ...node.props, onChange: event => node.props.onValueChange(Number(event.target.value)) } }
  }
  const button = label => find(n => n.type === 'button' && text(n).includes(label))
  render()
  return { query, location, navigations, requests, render, nodes: () => nodes(tree), input, button, find }
}

const rental = { maxExtensions: 3, extensionDaysPerTime: 8, gracePeriodHours: 1, latePenaltyRatePct: 160, damagePenalties: [], changeReason: 'Server reason' }
const tierItems = ['REGULAR', 'SILVER', 'GOLD'].map((name, rank) => ({ name, minSpend: rank * 1000000, maxBooks: 4, maxRentalDays: 10, rentDiscountPct: 0, saleDiscountPct: 0 }))
const tiers = { tiers: tierItems, changeReason: 'Server reason' }
const integrations = { payOs: { expireMinutes: 15, isConfigured: true, status: 'Đã cấu hình' }, zaloOa: { appId: 'Server app' }, bookMetadata: { priorityService: 'Server lookup' }, smtp: { host: 'Server host' }, changeReason: 'Server reason' }
const forms = [
  ['RentalPolicySettings', rental, 'max-extensions-input', '9'],
  ['MembershipTierSettings', tiers, 'tier-change-reason', 'Draft reason'],
  ['IntegrationSettings', integrations, 'integrations-reason', 'Draft reason'],
]

for (const [name, data, id, value] of forms) {
  test(`${name}: failed GET blocks editing and offers retry`, () => {
    const form = mount(`components/${name}.tsx`, name)
    form.query.isError = true; form.render()
    assert.ok(form.find(n => n.props?.role === 'alert'))
    assert.equal(form.nodes().filter(n => ['input', 'textarea'].includes(n.type)).length, 0)
    form.button('Thử lại').props.onClick()
    assert.equal(form.query.retries, 1)
    form.query.isError = false; form.query.data = data; form.render()
    assert.ok(form.nodes().some(n => n.type === 'input'))
  })
  test(`${name}: refetch retains unsaved fields`, () => {
    const form = mount(`components/${name}.tsx`, name, data)
    if (name === 'MembershipTierSettings') { form.button('Lưu thay đổi hạng').props.onClick(); form.render() }
    form.input(id).props.onChange({ target: { value } }); form.render()
    form.query.data = { ...data, maxExtensions: 1, changeReason: 'Refetched reason' }; form.render()
    assert.equal(String(form.input(id).props.value), value)
  })
}

test('integration section saves omit every other draft and preserve drafts after success/refetch', async () => {
  const form = mount('components/IntegrationSettings.tsx', 'IntegrationSettings', integrations)
  form.input('integrations-reason').props.onChange({ target: { value: 'Cập nhật tích hợp' } }); form.render()
  const fields = [['payOs', 'Lưu PayOS'], ['zaloOa', 'Lưu Zalo'], ['bookMetadata', 'Lưu metadata'], ['smtp', 'Lưu SMTP']]
  const entries = [
    ['payos-expire', 15, 25],
    ['Server app', 'Server app', 'Draft Server app'],
    ['Server lookup', 'Server lookup', 'Draft Server lookup'],
    ['Server host', 'Server host', 'Draft Server host'],
  ]
  form.input('payos-expire').props.onChange({ target: { value: '25' } }); form.render()
  for (const [, value, draftValue] of entries.slice(1)) {
    form.find(n => n.type === 'input' && n.props.value === value).props.onChange({ target: { value: draftValue } }); form.render()
  }
  const savedSections = new Set()
  for (const [section, label] of fields) {
    await form.button(label).props.onClick()
    assert.deepEqual(Object.keys(form.requests.at(-1)).sort(), [section, 'changeReason'].sort())
    savedSections.add(section)
    form.query.data = structuredClone(integrations); form.render()
    for (const [i, [key, value, draftValue]] of entries.entries()) {
      const expected = savedSections.has(fields[i][0]) ? value : draftValue
      if (key === 'payos-expire') {
        assert.equal(form.input('payos-expire').props.value, expected)
      } else {
        assert.ok(form.find(n => n.type === 'input' && n.props.value === expected))
      }
    }
  }
  assert.equal(form.button('Lưu toàn bộ'), undefined)
})

test('membership save rejects invalid values and accepts discounts through 100%', async () => {
  const tier = { name: 'REGULAR', minSpend: 0, maxSpend: null, maxBooks: 3, maxRentalDays: 10, rentDiscountPct: 0, saleDiscountPct: 0 }
  for (const invalid of [{ minSpend: -1 }, { minSpend: 500000 }, { maxBooks: 0 }, { maxBooks: 1.5 }, { maxRentalDays: -1 }, { rentDiscountPct: 101 }, { saleDiscountPct: -1 }]) {
    const form = mount('components/MembershipTierSettings.tsx', 'MembershipTierSettings', { tiers: [{ ...tier, ...invalid }, ...tierItems.slice(1)], changeReason: 'Reason' })
    form.button('Lưu thay đổi hạng').props.onClick(); form.render()
    // The change reason is typed in the confirmation step; it is no longer pre-filled.
    form.find(n => n.props?.id === 'tier-change-reason').props.onChange({ target: { value: 'Điều chỉnh hạng' } }); form.render()
    await form.button('Xác nhận áp dụng').props.onClick()
    assert.equal(form.requests.length, 0, JSON.stringify(invalid))
  }
  const goldWith100 = { ...tierItems[2], rentDiscountPct: 100, saleDiscountPct: 100 }
  const form = mount('components/MembershipTierSettings.tsx', 'MembershipTierSettings', { tiers: [tier, tierItems[1], goldWith100], changeReason: 'Reason' })
  const discounts = form.nodes().filter(n => n.type === 'input' && String(n.props.min) === '0' && n.props.max)
  assert.ok(discounts.length >= 2)
  assert.ok(discounts.every(n => String(n.props.max) === '100'))
  form.button('Lưu thay đổi hạng').props.onClick(); form.render()
  form.find(n => n.props?.id === 'tier-change-reason').props.onChange({ target: { value: 'Điều chỉnh hạng' } }); form.render()
  await form.button('Xác nhận áp dụng').props.onClick()
  assert.equal(form.requests.filter(r => 'changeReason' in r).length, 1)
})

test('membership requires all three server tiers before allowing edits', () => {
  for (const data of [{ tiers: [] }, { tiers: tierItems.slice(0, 2) }, {}]) {
    const form = mount('components/MembershipTierSettings.tsx', 'MembershipTierSettings', data)
    assert.ok(form.find(n => n.props?.role === 'alert'))
    assert.equal(form.nodes().filter(n => n.type === 'input').length, 0)
    assert.ok(form.button('Thử lại'))
  }
})

test('successful integration save replaces saved plaintext secrets but retains other drafts', async () => {
  const config = { ...integrations, payOs: { expireMinutes: 15, isConfigured: true, status: 'Đã cấu hình' }, zaloOa: { ...integrations.zaloOa, secretKey: '********' }, smtp: { ...integrations.smtp, password: '********' } }
  const form = mount('components/IntegrationSettings.tsx', 'IntegrationSettings', config)
  form.input('integrations-reason').props.onChange({ target: { value: 'Cập nhật tích hợp' } }); form.render()
  for (const [id, value] of [['payos-expire', '25'], ['zalo-secret', 'new-zalo-secret'], ['smtp-pass', 'unsaved-smtp-secret']]) {
    form.input(id).props.onChange({ target: { value } }); form.render()
  }
  await form.button('Lưu PayOS').props.onClick(); form.render()
  assert.deepEqual(form.requests.at(-1).payOs, { expireMinutes: 25 })
  assert.equal(form.input('smtp-pass').props.value, 'unsaved-smtp-secret')
  await form.button('Lưu Zalo').props.onClick(); form.render()
  assert.equal(form.input('zalo-secret').props.value, '********')
  assert.equal(form.input('smtp-pass').props.value, 'unsaved-smtp-secret')
  await form.button('Lưu SMTP').props.onClick(); form.render()
  assert.equal(form.input('smtp-pass').props.value, '********')
})

test('integration fields cannot be edited while save is pending', () => {
  const form = mount('components/IntegrationSettings.tsx', 'IntegrationSettings', integrations)
  form.query.mutationPending = true; form.render()
  const controls = form.nodes().filter(n => ['input', 'select', 'textarea'].includes(n.type))
  assert.ok(controls.length > 10)
  assert.ok(controls.every(n => n.props.disabled === true))
})

test('membership threshold copy includes Gold minimum in Gold', () => {
  const source = readFileSync(new URL('../src/features/settings/components/MembershipTierSettings.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /goldTier.minSpend \+ 1/)
  assert.match(source, /đ ≤ chi tiêu &lt;/)
  assert.match(source, /Chi tiêu ≥/)
})

test('switching settings tabs keeps visited panels mounted and hidden', () => {
  const page = mount('pages/SettingsPage.tsx', 'default')
  page.location.pathname = '/settings/tiers'; page.render()
  const rentalPanel = page.find(n => n.type === 'RentalPolicySettings')
  assert.ok(rentalPanel, 'rental panel must remain mounted')
  assert.ok(page.find(n => n.props?.hidden === true && n.props.children.flat().includes(rentalPanel)))
  assert.ok(page.find(n => n.type === 'MembershipTierSettings'))
})

test('settings navigation belongs below the page title without screen-code or role-status clutter', () => {
  const pageSource = readFileSync(new URL('../src/features/settings/pages/SettingsPage.tsx', import.meta.url), 'utf8')
  const tabSource = readFileSync(new URL('../src/features/settings/components/SettingsTabBar.tsx', import.meta.url), 'utf8')
  const rentalSource = readFileSync(new URL('../src/features/settings/components/RentalPolicySettings.tsx', import.meta.url), 'utf8')
  const integrationsSource = readFileSync(new URL('../src/features/settings/components/IntegrationSettings.tsx', import.meta.url), 'utf8')

  assert.match(pageSource, /pageHeaderContent=\{<SettingsTabBar activeTab=\{activeTab\} tabs=\{visibleTabs\} onSelectTab=\{handleSelectTab\} \/>\}/)
  assert.doesNotMatch(pageSource, /screenCode=/)
  assert.doesNotMatch(pageSource, /max-w-7xl/)
  assert.match(tabSource, /<nav aria-label="Các mục cấu hình hệ thống"/)
  assert.doesNotMatch(tabSource, /SCR-SYS-/)
  assert.doesNotMatch(tabSource, /Chỉ xem|Có quyền chỉnh sửa/)
  assert.doesNotMatch(rentalSource, /Chính sách vận hành · Chỉ Admin được thay đổi · Quản lý chỉ xem/)
  assert.doesNotMatch(rentalSource, /Góc nhìn Quản lý/)
  assert.doesNotMatch(integrationsSource, /không được truy cập màn hình này/)
})

test('non-admin users are not offered Settings tabs whose APIs are Admin-only', () => {
  const bar = mount('components/SettingsTabBar.tsx', 'SettingsTabBar', undefined, {
    props: {
      activeTab: 'rental',
      tabs: [
        { key: 'rental', label: 'Tham số thuê' },
        { key: 'tiers', label: 'Hạng thành viên' },
      ],
      onSelectTab() {},
    },
  })

  assert.ok(bar.button('Tham số thuê'))
  assert.ok(bar.button('Hạng thành viên'))
  assert.equal(bar.button('Ma trận phân quyền'), undefined)
  assert.equal(bar.button('Tích hợp'), undefined)
})

test('a non-admin direct link to Integrations returns to an accessible Settings tab', () => {
  const page = mount('pages/SettingsPage.tsx', 'default', undefined, {
    pathname: '/settings/integrations',
    roleCode: 'CASHIER',
  })

  assert.deepEqual(page.navigations, ['/settings/rental'])
})

test('Settings Sidebar navigation delegates workspace IDs to the shared route registry', () => {
  const page = mount('pages/SettingsPage.tsx', 'default')
  const layout = page.find(node => node.type === 'MainLayout')

  layout.props.onNavigate('overview')
  layout.props.onNavigate('warehouse')

  assert.deepEqual(page.navigations, ['/dashboard', '/suppliers'])
})

test('RBAC uses three boolean grants, locks protected rights and preserves dirty edits on refetch', async () => {
  const row = { permissionCode: 'BookTitles.CreateTitle', permissionName: 'Tạo đầu sách', moduleTitle: 'Đầu sách', cashierAllowed: false, warehouseAllowed: true, adminAllowed: true, adminOnly: false }
  const locked = { ...row, permissionCode: 'Settings.UpdateRbacMatrix', permissionName: 'Quản trị quyền', warehouseAllowed: false, adminOnly: true }
  const form = mount('components/RbacMatrixSettings.tsx', 'RbacMatrixSettings', { items: [row, locked] })
  let boxes = form.nodes().filter(n => n.type === 'input' && n.props.type === 'checkbox')
  assert.equal(boxes.length, 6)
  assert.equal(boxes[0].props.disabled, false)
  assert.equal(boxes[1].props.disabled, false)
  assert.equal(boxes[2].props.disabled, true)
  assert.equal(boxes[2].props.checked, true)
  assert.ok(boxes.slice(3).every(n => n.props.disabled))
  boxes[0].props.onChange({ target: { checked: true } }); form.render()
  form.query.data = { items: [row, locked] }; form.render()
  boxes = form.nodes().filter(n => n.type === 'input' && n.props.type === 'checkbox')
  assert.equal(boxes[0].props.checked, true)
  form.find(n => n.props?.label === 'Lý do thay đổi quyền').props.onChange({ target: { value: 'Grant title creation' } }); form.render()
  form.button('Xem lại & Lưu quyền').props.onClick(); form.render()
  await form.button('Xác nhận lưu').props.onClick()
  assert.equal(form.requests[0].items[0].cashierAllowed, true)
  assert.equal(form.requests[0].changeReason, 'Grant title creation')
})

test('RBAC failed GET offers retry and cannot submit sample permissions', () => {
  const form = mount('components/RbacMatrixSettings.tsx', 'RbacMatrixSettings')
  form.query.isError = true; form.render()
  assert.ok(form.find(n => n.props?.role === 'alert'))
  assert.equal(form.nodes().filter(n => n.props?.type === 'checkbox').length, 0)
  form.button('Thử lại').props.onClick()
  assert.equal(form.query.retries, 1)
})
