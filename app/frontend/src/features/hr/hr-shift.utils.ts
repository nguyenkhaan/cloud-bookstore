export const shiftLabels = ['Ca sáng', 'Ca chiều', 'Ca tối']
export const shiftTimes = ['08:00–13:00', '13:00–18:00', '18:00–22:30']

export function rosterWeek(today: string, offset: number) {
  const monday = new Date(today)
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7) + offset * 7)
  return ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'].map((label, index) => {
    const key = new Date(monday.getTime() + index * 86400000).toISOString().slice(0, 10)
    return { key, label, date: key.slice(5).split('-').reverse().join('/') }
  })
}
