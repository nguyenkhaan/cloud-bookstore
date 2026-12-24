import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = (...parts) => path.join(frontendRoot, 'src', ...parts)
const featureFiles = [
  ['features', 'hr', 'pages', 'AttendancePage.tsx'],
  ['features', 'hr', 'components', 'IntegratedAttendanceWorkspace.tsx'],
]

function readFeatureFile(parts) {
  return existsSync(src(...parts)) ? readFileSync(src(...parts), 'utf8') : ''
}

test('attendance page presents the integrated Figma workspace', () => {
  for (const parts of featureFiles) {
    assert.ok(existsSync(src(...parts)), `missing src/${parts.join('/')}`)
  }

  const source = featureFiles.map(readFeatureFile).join('\n')
  for (const label of ['Điểm danh ca làm', 'Kỳ công', 'Bảng chấm công tổng thể', 'Check-in', 'Check-out', 'Khóa công tháng']) {
    assert.match(source, new RegExp(label))
  }

  for (const state of ['PRESENT', 'LATE', 'ABSENT', 'INCOMPLETE', 'LEAVE']) {
    assert.match(source, new RegExp(state))
  }

  assert.match(source, /Thiếu chấm công/)
  assert.match(source, /type=["']month["']/)
  const page = readFeatureFile(['features', 'hr', 'pages', 'AttendancePage.tsx'])
  const workspace = readFeatureFile(['features', 'hr', 'components', 'IntegratedAttendanceWorkspace.tsx'])
  assert.match(workspace, /useAttendance\(\{/)
  assert.match(workspace, /records\.items\.map/)
  assert.match(workspace, /summary\.standardMinutes/)
  assert.match(workspace, /records\.hasNextPage/)
  assert.match(workspace, /useShifts\(yesterday, today\)/)
  assert.match(workspace, /useShiftPunch\(shifts\.queryKey\)/)
  // Without the grant the button is not rendered at all.
  assert.match(workspace, /\{canCheckIn && <Button className="min-h-11" disabled=\{punch\.isPending/)
  assert.match(workspace, /\{canCheckOut && <Button className="min-h-11" disabled=\{punch\.isPending/)
  assert.doesNotMatch(source, /attendanceRows|attendanceDemoPunchFor|Dữ liệu mẫu/)
  assert.match(page, /IntegratedAttendanceWorkspace/)
  assert.match(page, /const isAdminView =\s*currentUser\??\.roleCode === 'ADMIN'/)
  assert.doesNotMatch(page, /AdminAttendanceSection|AttendanceCard|personalOnly/)
})

test('attendance UI keeps incomplete punches explicit', () => {
  const source = featureFiles.map(readFeatureFile).join('\n')
  assert.match(source, /Không tự suy đoán|không suy đoán|Thiếu chấm công/)
  assert.match(source, /Lý do|reason|htmlFor|aria-label/)
  assert.match(source, /useApprovePayrollMutation/)
  assert.match(source, /useUnlockPayrollMutation/)
  assert.match(source, /useCreateHrRequestMutation/)
  assert.doesNotMatch(source, /axios|createShift\(|@tanstack\/react-query|\bfetch\(/)
})
