import type { components } from '@/contract/api-contract'

export const shiftLabels = ['Ca sáng', 'Ca chiều', 'Ca tối']
export const shiftTimes = ['08:00–13:00', '13:00–18:00', '18:00–22:30']

export function selectAttendanceShift(shifts: components['schemas']['ShiftDto'][], today: string, now: number) {
  const ordered = shifts.slice().sort((a, b) => a.shiftNo - b.shiftNo)
  const open = ordered.find((shift) => {
    if (!shift.checkInAt || shift.checkOutAt || shift.attendanceStatus === 'LEAVE' || shift.attendanceStatus === 'ABSENT') return false
    return shift.workDate === today || now - Date.parse(shift.checkInAt) <= 86_400_000
  })
  const todaysShifts = ordered.filter((shift) => shift.workDate === today)
  return open
    ?? todaysShifts.find((shift) => !shift.checkInAt && !shift.checkOutAt && shift.attendanceStatus === 'INCOMPLETE')
    ?? todaysShifts.at(-1)
}

export function rosterWeek(today: string, offset: number) {
  const monday = new Date(today)
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7) + offset * 7)
  return ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'].map((label, index) => {
    const key = new Date(monday.getTime() + index * 86400000).toISOString().slice(0, 10)
    return { key, label, date: key.slice(5).split('-').reverse().join('/') }
  })
}
