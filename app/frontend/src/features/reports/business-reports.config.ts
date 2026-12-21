import type { components } from '@/contract/api-contract'

export type BusinessReport = components['schemas']['BusinessReportResponse']
export type BusinessReportRow = components['schemas']['BusinessReportRow']
export type ReportKind = 'sales' | 'rentals' | 'inventory' | 'staff-cash'
export type MetricKey = 'quantity' | 'amount' | 'secondaryAmount' | 'thirdAmount' | 'fourthAmount' | 'fifthAmount'
export type ReportMetric = { key: MetricKey; label: string; unit: 'count' | 'money' | 'minutes' }
export type ReportView = { value: string; label: string; note?: string; snapshot?: boolean; metrics: ReportMetric[] }
const count = (label = 'Số bản'): ReportMetric => ({ key: 'quantity', label, unit: 'count' })
const money = (key: MetricKey, label: string): ReportMetric => ({ key, label, unit: 'money' })
export const businessReportConfig: Record<ReportKind, { title: string; permission: string; views: ReportView[] }> = {
  sales: {
    title: 'Báo cáo bán sách', permission: 'Reports.GetSalesReport',
    views: [{ value: 'sales', label: 'Bán đã thanh toán', metrics: [count(), money('amount', 'Tiền bán sau giảm'), money('secondaryAmount', 'Giảm giá')] }],
  },
  rentals: {
    title: 'Báo cáo thuê và trả sách', permission: 'Reports.GetRentalsReport',
    views: [
      { value: 'loans', label: 'Sách giao trong kỳ', note: 'Tiền cọc là khoản giữ hộ, không phải doanh thu.', metrics: [count(), money('amount', 'Tiền cọc')] },
      { value: 'extensions', label: 'Gia hạn trong kỳ', note: 'Phí gia hạn dự kiến; doanh thu thực thu nằm trong Quyết toán.', metrics: [count('Ngày gia hạn'), money('amount', 'Phí gia hạn dự kiến')] },
      { value: 'overdue', label: 'Đang quá hạn', snapshot: true, note: 'Các bản đang thuê đã vượt hạn trả tại thời điểm tải. Quá hạn không đồng nghĩa đã phát sinh phạt.', metrics: [count(), money('amount', 'Cọc đang giữ')] },
      { value: 'settlements', label: 'Quyết toán trong kỳ', metrics: [count(), money('amount', 'Phí thuê'), money('secondaryAmount', 'Phí gia hạn'), money('thirdAmount', 'Phạt trễ'), money('fourthAmount', 'Bồi thường hư hỏng'), money('fifthAmount', 'Cọc giữ do mất sách')] },
    ],
  },
  inventory: {
    title: 'Báo cáo kho', permission: 'Reports.GetInventoryReport',
    views: [
      { value: 'receipts', label: 'Nhập NCC và thu mua', metrics: [count(), money('amount', 'Giá vốn nhập')] },
      { value: 'stock', label: 'Tồn kho hiện tại', snapshot: true, note: 'Tồn vật lý hiện tại, không gồm đang thuê, đã bán, mất và thanh lý. Một bản hỗ trợ cả hai kênh được tính ở cả Bán và Thuê.', metrics: [count(), money('amount', 'Giá vốn tồn'), money('secondaryAmount', 'Giá bán đã định'), { key: 'thirdAmount', label: 'Khả dụng Bán', unit: 'count' }, { key: 'fourthAmount', label: 'Khả dụng Thuê', unit: 'count' }] },
      { value: 'variances', label: 'Chênh lệch kiểm kê', note: 'Chênh lệch quan sát trong phiên đã đóng; chưa đồng nghĩa điều chỉnh tồn đã được duyệt.', metrics: [count('Bản chênh lệch'), money('amount', 'Giá vốn liên quan')] },
    ],
  },
  'staff-cash': {
    title: 'Báo cáo nhân sự và ca két', permission: 'Reports.GetStaffCashReport',
    views: [
      { value: 'attendance', label: 'Công theo ca', metrics: [count('Số ca'), { key: 'amount', label: 'Phút làm việc', unit: 'minutes' }, { key: 'secondaryAmount', label: 'Phút tăng ca', unit: 'minutes' }] },
      { value: 'payroll', label: 'Lương theo kỳ', note: 'Bảng lương đã duyệt của các tháng giao với khoảng lọc; số đã trả là trạng thái hiện tại, không phải chi tiền trong kỳ ngày.', metrics: [count('Phiếu lương'), money('amount', 'Thực lĩnh'), money('secondaryAmount', 'Đã trả'), money('thirdAmount', 'Chưa trả')] },
      { value: 'cash', label: 'Ca két', note: 'Ca mở trong kỳ; thu, chi và số dư tính cho toàn ca. Chuyển khoản không làm thay đổi tiền két.', metrics: [count('Số ca'), money('amount', 'Thu tiền mặt'), money('secondaryAmount', 'Chi tiền mặt'), money('thirdAmount', 'Số dư lý thuyết'), money('fourthAmount', 'Đã kiểm đếm'), money('fifthAmount', 'Chênh lệch đã chốt')] },
    ],
  },
}

export function formatReportMetric(value: number | null | undefined, unit: ReportMetric['unit']): string {
  if (value == null) return '—'
  return `${value.toLocaleString('vi-VN')}${unit === 'money' ? 'đ' : unit === 'minutes' ? ' phút' : ''}`
}
