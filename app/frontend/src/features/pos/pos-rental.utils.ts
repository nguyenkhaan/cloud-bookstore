import type {
  ApiApprovalStatus,
  ApiMembershipTierName,
  DamagePenaltyPolicyItem,
  RentalSlipStatus,
} from './pos-rental.type'

const dateFormatter = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const dateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatRentalDate(value?: string | null): string {
  if (!value) return '—'
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : dateFormatter.format(parsed)
}

export function formatRentalDateTime(value?: string | null): string {
  if (!value) return '—'
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : dateTimeFormatter.format(parsed)
}

export function formatTierName(tier?: ApiMembershipTierName | string | null): string {
  switch (tier) {
    case 'GOLD':
      return 'Vàng'
    case 'SILVER':
      return 'Bạc'
    default:
      return 'Thường'
  }
}

export function formatRentalStatus(status?: RentalSlipStatus | null): string {
  switch (status) {
    case 'DRAFT':
      return 'Phiếu nháp'
    case 'AWAITING_DEPOSIT':
      return 'Chờ thu cọc'
    case 'ACTIVE':
      return 'Đang cho thuê'
    case 'RETURNED':
      return 'Đã trả & quyết toán'
    case 'CANCELLED':
      return 'Đã hủy'
    default:
      return '—'
  }
}

export function formatDamageApprovalStatus(status?: ApiApprovalStatus | null): string {
  switch (status) {
    case 'APPROVED':
      return 'Admin đã duyệt'
    case 'REJECTED':
      return 'Admin từ chối'
    case 'PENDING_APPROVAL':
      return 'Chờ Admin duyệt'
    default:
      return 'Chưa gửi duyệt'
  }
}

export function getStandardDamagePolicies(
  penalties?: readonly DamagePenaltyPolicyItem[] | null,
): DamagePenaltyPolicyItem[] {
  if (!penalties) return []
  return penalties.filter(
    (item) =>
      item.penaltyPct > 0 &&
      item.penaltyPct < 100 &&
      !item.conditionName.toLowerCase().includes('mất sách'),
  )
}

export function createIdempotencyKey(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}-${randomPart}`.slice(0, 80)
}

export const DEFAULT_RENEWAL_DAYS = 7

export function resolveDefaultRenewalDays(maxDaysPerRenewal?: number): number {
  return clampRenewalDays(DEFAULT_RENEWAL_DAYS, maxDaysPerRenewal)
}

export function clampRenewalDays(days: number, maxDaysPerRenewal?: number): number {
  if (!maxDaysPerRenewal || maxDaysPerRenewal <= 0 || !Number.isFinite(days)) return 1
  return Math.max(1, Math.min(days, maxDaysPerRenewal))
}
