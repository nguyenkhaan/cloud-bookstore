import type { SelectOption } from '@/components/common'

export const SUPPLIER_PAGE_SIZE = 10

export type SupplierStatusFilter = 'ACTIVE' | 'ALL' | 'INACTIVE'
export type SupplierDebtFilter = 'ALL' | 'HAS_PENDING' | 'NO_PENDING'

export const STATUS_FILTER_OPTIONS: SelectOption<SupplierStatusFilter>[] = [
  { value: 'ACTIVE', label: 'Đang hợp tác' },
  { value: 'ALL', label: 'Tất cả trạng thái' },
  { value: 'INACTIVE', label: 'Ngừng hợp tác' },
]

export const DEBT_FILTER_OPTIONS: SelectOption<SupplierDebtFilter>[] = [
  { value: 'ALL', label: 'Công nợ: Tất cả' },
  { value: 'HAS_PENDING', label: 'Còn phiếu chờ xử lý' },
  { value: 'NO_PENDING', label: 'Không có phiếu chờ' },
]

export function formatSupplierVnd(amount: number): string {
  return `${amount.toLocaleString('vi-VN')}đ`
}
