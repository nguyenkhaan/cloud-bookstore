import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

let server
let ShiftRecordDrawer

before(async () => {
  server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  ;({ ShiftRecordDrawer } = await server.ssrLoadModule('/src/features/hr/components/ShiftRecordDrawer.tsx'))
})

after(async () => { await server?.close() })

function renderDrawer(readOnly) {
  return renderToStaticMarkup(React.createElement(ShiftRecordDrawer, {
    open: true,
    readOnly,
    record: { id: 'shift-1', workDate: '18/10/2026', employeeId: 'NV-0002', shiftOrder: 'Ca sáng', note: 'Existing note', state: 'assigned' },
    onClose() {},
    onSave() { assert.fail('Viewing a shift must not save it') },
  }))
}

test('view-only shift drawer disables all editable fields and offers no save action', () => {
  const html = renderDrawer(true)
  const fields = html.match(/<(?:button[^>]*aria-haspopup="listbox"|input|textarea)[^>]*>/g) ?? []
  assert.equal(fields.length, 4)
  for (const field of fields) {
    assert.match(field, /disabled=""/)
  }
  assert.doesNotMatch(html, /Lưu bản ghi ca/)
  assert.match(html, /Existing note/)
  assert.match(html, /Chi tiết bản ghi ca/)
})

test('admin shift drawer remains editable with a save action', () => {
  const html = renderDrawer(false)
  assert.match(html, /Lưu bản ghi ca/)
  assert.doesNotMatch(html, /disabled=""/)
})

test('shift page passes non-admin permission into the weekly roster', () => {
  const source = readFileSync(new URL('../src/features/hr/pages/ShiftRecordsPage.tsx', import.meta.url), 'utf8')
  assert.match(source, /<WeeklyRoster isAdminView=\{isAdminView\}/)
  const roster = readFileSync(new URL('../src/features/hr/components/WeeklyRoster.tsx', import.meta.url), 'utf8')
  assert.match(roster, /view === 'store' && isAdminView/)
  assert.match(roster, /disabled=\{!isAdminView\}/)
})

test('weekly ranges cross years and stay Monday through Sunday', async () => {
  const { rosterWeek } = await server.ssrLoadModule('/src/features/hr/hr-shift.utils.ts')
  const week = rosterWeek('2027-01-03', 0)
  assert.equal(week[0].key, '2026-12-28')
  assert.equal(week[6].key, '2027-01-03')
  assert.equal(rosterWeek('2027-01-03', 1)[0].key, '2027-01-04')
})

test('shifts load all pages for the selected employee and submit only the assignment', async (t) => {
  const { listShifts, createShift } = await server.ssrLoadModule('/src/features/hr/hr-shift.service.ts')
  const { privateClient } = await server.ssrLoadModule('/src/api/client.ts')
  const from = '2026-12-14'
  const to = '2026-12-20'
  const employeeId = 'employee-1'
  const input = { employeeId, workDate: from, shiftNo: 2 }
  t.mock.method(privateClient, 'get', async (url, { params }) => {
    assert.equal(url, '/hr/shifts')
    assert.deepEqual(params, { from, to, employeeId, pageSize: 100, page: params.page })
    return { data: { items: [{ id: params.page }], totalPages: 2 } }
  })
  t.mock.method(privateClient, 'post', async (url, body) => {
    assert.equal(url, '/hr/shifts')
    assert.deepEqual(body, input)
    return { data: { ...input, id: 'created' } }
  })
  assert.deepEqual(await listShifts(from, to, employeeId), [{ id: 1 }, { id: 2 }])
  assert.equal((await createShift(input)).id, 'created')
})

test('removing an assignment deletes by shift ID and propagates conflicts', async (t) => {
  const { deleteShift } = await server.ssrLoadModule('/src/features/hr/hr-shift.service.ts')
  const { privateClient } = await server.ssrLoadModule('/src/api/client.ts')
  const conflict = new Error('Kỳ lương đã duyệt.')
  const remove = t.mock.method(privateClient, 'delete', async url => {
    assert.equal(url, '/hr/shifts/shift-12')
    throw conflict
  })
  await assert.rejects(deleteShift('shift-12'), conflict)
  assert.equal(remove.mock.callCount(), 1)
})

test('punch endpoints send only the shift ID and preserve server responses and errors', async (t) => {
  const { punchShift } = await server.ssrLoadModule('/src/features/hr/hr-shift.service.ts')
  const { privateClient } = await server.ssrLoadModule('/src/api/client.ts')
  const checkedIn = { id: 'shift/1', checkInAt: '2026-12-18T20:00:00Z' }
  const conflict = new Error('Kỳ lương đã duyệt.')
  const requests = []
  t.mock.method(privateClient, 'post', async (...args) => {
    requests.push(args)
    if (requests.length === 2) throw conflict
    return { data: checkedIn }
  })
  assert.deepEqual(await punchShift({ id: 'shift/1', action: 'check-in' }), checkedIn)
  await assert.rejects(punchShift({ id: 'shift/1', action: 'check-out' }), conflict)
  assert.deepEqual(requests, [['/hr/shifts/shift%2F1/check-in'], ['/hr/shifts/shift%2F1/check-out']])
})

test('attendance prefers an overnight shift and advances after it is closed or expires', async () => {
  const { selectAttendanceShift } = await server.ssrLoadModule('/src/features/hr/hr-shift.utils.ts')
  const today = '2026-12-19'
  const now = Date.parse('2026-12-18T20:00:00Z')
  const next = { workDate: today, shiftNo: 1, attendanceStatus: 'INCOMPLETE' }
  const overnight = { workDate: '2026-12-18', shiftNo: 3, checkInAt: '2026-12-18T15:00:00Z', attendanceStatus: 'INCOMPLETE' }
  assert.equal(selectAttendanceShift([next, overnight], today, now), overnight)
  assert.equal(selectAttendanceShift([next, { ...overnight, checkOutAt: '2026-12-18T20:00:00Z' }], today, now), next)
  assert.equal(selectAttendanceShift([next, overnight], today, Date.parse(overnight.checkInAt) + 86_400_001), next)
})

test('attendance API sends period, employee, status and page filters with an abort signal', async (t) => {
  const { listAttendance } = await server.ssrLoadModule('/src/features/hr/hr-shift.service.ts')
  const { privateClient } = await server.ssrLoadModule('/src/api/client.ts')
  const params = { PeriodKey: '2026-12', EmployeeId: 'employee-1', Status: 'LATE', Page: 2 }
  const signal = new AbortController().signal
  const payload = { periodKey: '12/2026', summary: { standardMinutes: 300 }, records: { page: 2, items: [] } }
  t.mock.method(privateClient, 'get', async (url, config) => {
    assert.equal(url, '/hr/attendance')
    assert.deepEqual(config, { params, signal })
    return { data: payload }
  })
  assert.equal(await listAttendance(params, signal), payload)
})
