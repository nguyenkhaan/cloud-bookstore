/**
 * One Vietnamese label table for status codes shown at the counter and in the back office (spec A4.2).
 * Screens show these labels, never the raw code; an unknown code falls back to a neutral word.
 */

export const COPY_STATUS_LABELS = {
  PENDING_RECEIPT: 'Chờ nhập kho',
  AVAILABLE: 'Sẵn sàng',
  RENTED: 'Đang cho thuê',
  SOLD: 'Đã bán',
  INVENTORY_LOCKED: 'Khóa kiểm kê',
  DAMAGED: 'Hư hỏng',
  LOST: 'Thất lạc',
  DISPOSED: 'Đã thanh lý',
  DISCONTINUED: 'Ngừng sử dụng',
} as const

export const COPY_CHANNEL_LABELS = {
  BOTH: 'Bán và cho thuê',
  SALE_ONLY: 'Chỉ bán',
  RENTAL_ONLY: 'Chỉ cho thuê',
} as const

export const ROLE_LABELS = {
  ADMIN: 'Quản trị viên',
  CASHIER: 'Thu ngân',
  INVENTORY_MANAGER: 'Quản lý kho',
} as const

function lookup(table: Record<string, string>, code: string | null | undefined, fallback: string) {
  if (!code) return fallback
  return table[code.toUpperCase()] ?? fallback
}

export const copyStatusLabel = (code?: string | null) => lookup(COPY_STATUS_LABELS, code, 'Không rõ trạng thái')
export const copyChannelLabel = (code?: string | null) => lookup(COPY_CHANNEL_LABELS, code, 'Không rõ kênh')
export const roleLabel = (code?: string | null) => lookup(ROLE_LABELS, code, 'Người dùng')
