import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = (...parts) => path.join(frontendRoot, 'src', ...parts)
const featureFiles = [
  ['features', 'hr', 'hr-shift.utils.ts'],
  ['features', 'hr', 'pages', 'ShiftRecordsPage.tsx'],
  ['features', 'hr', 'components', 'WeeklyRoster.tsx'],
]

function readFeatureFile(parts) {
  return existsSync(src(...parts)) ? readFileSync(src(...parts), 'utf8') : ''
}

test('shift screen presents the Figma weekly roster hierarchy', () => {
  for (const parts of featureFiles) {
    assert.ok(existsSync(src(...parts)), `missing src/${parts.join('/')}`)
  }

  const source = featureFiles.map(readFeatureFile).join('\n')
  for (const label of ['Lập lịch phân ca làm việc', 'Lịch toàn cửa hàng', 'Lịch của tôi', 'Ca sáng', 'Ca chiều', 'Ca tối']) {
    assert.match(source, new RegExp(label))
  }

  assert.match(source, /WeeklyRoster/)
  assert.match(source, /isAdminView/)
  assert.match(source, /overflow-x-auto/)
  assert.doesNotMatch(source, /ShiftRecordsTable|ShiftDateToolbar|ShiftRecordDrawer/)
})

test('weekly roster restricts store controls and shift requests to the actor role', async (t) => {
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  t.after(() => server.close())
  const { WeeklyRoster } = await server.ssrLoadModule('/src/features/hr/components/WeeklyRoster.tsx')
  const { AuthContext } = await server.ssrLoadModule('/src/context/AuthProvider.ts')
  const { PermissionsProvider } = await server.ssrLoadModule('/src/context/PermissionsProvider.tsx')
  const { privateClient } = await server.ssrLoadModule('/src/api/client.ts')
  const requests = []
  t.mock.method(privateClient, 'get', async (url, { params }) => {
    assert.equal(url, '/hr/shifts')
    requests.push(params)
    return { data: { items: [], totalPages: 1 } }
  })

  for (const roleCode of ['ADMIN', 'CASHIER', 'INVENTORY_MANAGER']) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    try {
      const user = { id: `employee-${roleCode}`, email: `${roleCode}@test.io`, roleCode }
      client.setQueryData(['role-permissions', user.id, user.email, roleCode], ['HrShifts.List'])
      const html = renderToStaticMarkup(React.createElement(QueryClientProvider, { client },
        React.createElement(AuthContext.Provider, { value: { session: { user } } },
          React.createElement(PermissionsProvider, null,
            React.createElement(WeeklyRoster, { isAdminView: roleCode === 'ADMIN' })),
        ),
      ))
      const storeTab = html.match(/<button\b[^>]*>Lịch toàn cửa hàng<\/button>/)?.[0]
      assert.ok(storeTab)
      assert.equal(storeTab.includes('disabled=""'), roleCode !== 'ADMIN')
      assert.equal(storeTab.includes('aria-selected="true"'), roleCode === 'ADMIN')
      assert.equal(html.includes('Công bố lịch làm việc'), roleCode === 'ADMIN')
      const query = client.getQueryCache().find({ queryKey: ['hr', 'shifts'], exact: false })
      assert.ok(query)
      await query.options.queryFn()
      assert.equal(requests.at(-1).employeeId, roleCode === 'ADMIN' ? undefined : user.id)
    } finally {
      client.clear()
    }
  }
})

test('store cells scroll independently and expose the checkbox menu by left click or keyboard', () => {
  const roster = readFeatureFile(['features', 'hr', 'components', 'WeeklyRoster.tsx'])
  const cell = readFeatureFile(['features', 'hr', 'components', 'RosterCell.tsx'])
  const menu = readFeatureFile(['features', 'hr', 'components', 'ShiftAssignmentMenu.tsx'])
  assert.match(roster, /onOpen=\{canAssign \?/)
  assert.match(cell, /onClick=/)
  assert.match(cell, /shiftKey && event.key === 'F10'/)
  assert.match(cell, /'h-28 /)
  assert.match(cell, /overflow-y-auto/)
  assert.match(menu, /type="checkbox"/)
  assert.match(menu, /checked=\{pending\.get\(person\.id\) \?\? !!record\}/)
  assert.match(menu, /const saving = pending\.has\(person\.id\)/)
  assert.match(menu, /disabled=\{saving \|\|/)
  assert.match(roster, /recordId: record\?\.id/)
  assert.match(roster, /notify\.success\(/)
  assert.match(cell, /assigned \? 'bg-indigo-/)
  assert.match(cell, /role="tooltip"/)
  assert.doesNotMatch(cell, /onContextMenu=/)
  assert.doesNotMatch(roster + cell + menu, /actorName|\+ Thêm|<dialog|showModal|<SelectBox|Cần bổ sung/)
})
