const cashTimestamp = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
})

export const formatCashApprovalTime = (value: string) => cashTimestamp.format(new Date(value))

export const cashApprovalStatus = {
  PENDING_APPROVAL: { label: 'Chờ duyệt', variant: 'warning' },
  APPROVED: { label: 'Đã duyệt', variant: 'success' },
  REJECTED: { label: 'Từ chối', variant: 'danger' },
} as const

export const cashAdjustmentDirection = {
  IN: { label: 'Nạp tiền', variant: 'success' },
  OUT: { label: 'Rút tiền', variant: 'info' },
} as const
