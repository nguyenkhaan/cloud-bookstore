import { StatCard } from '@/components/common'
import type { InventoryAdjustmentStats } from '@/features/approvals/approvals.type'

type InventoryStatsSummaryProps = {
  isError: boolean
  onRetry: () => void
  stats?: InventoryAdjustmentStats
}

export function InventoryStatsSummary({
  isError,
  onRetry,
  stats,
}: InventoryStatsSummaryProps) {
  if (isError) {
    return (
      <div
        className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center justify-between gap-3"
        role="alert"
      >
        <span>Không tải được số liệu tổng quan đề nghị điều chỉnh kho.</span>
        <button
          className="font-bold text-rose-700 underline hover:text-rose-900"
          onClick={onRetry}
          type="button"
        >
          Thử lại
        </button>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard
        description="Tất cả đề nghị điều chỉnh"
        label="Tổng đề nghị"
        value={stats?.total ?? 0}
      />
      <StatCard
        description="Đang chờ quản lý duyệt"
        label="Chờ duyệt"
        value={stats?.pendingApproval ?? 0}
        valueColor="amber"
      />
      <StatCard
        description="Đã duyệt hoặc đã áp dụng vào kho"
        label="Đã duyệt & Áp dụng"
        value={(stats?.approved ?? 0) + (stats?.applied ?? 0)}
        valueColor="emerald"
      />
      <StatCard
        description="Từ chối hoặc người tạo hủy"
        label="Từ chối / Đã hủy"
        value={(stats?.rejected ?? 0) + (stats?.cancelled ?? 0)}
        valueColor="rose"
      />
    </div>
  )
}
