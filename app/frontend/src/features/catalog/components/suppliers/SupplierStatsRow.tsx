import { ArrowUpRight } from 'lucide-react'
import { Card } from '@/components/common'
import type { SupplierStats } from '../../catalog.type'
import { formatSupplierVnd } from './suppliers.utils'

type SupplierStatsRowProps = {
  stats?: SupplierStats
}

export function SupplierStatsRow({ stats }: SupplierStatsRowProps) {
  return (
    <section className="grid gap-5 md:grid-cols-3">
      <Card padding="lg">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>Đối tác đang hợp tác</span>
          <ArrowUpRight className="h-4 w-4 text-slate-400" />
        </div>
        <p className="mt-2.5 text-2xl font-black text-slate-900">{stats?.activeCount ?? 0}</p>
        <p className="mt-2 text-xs text-slate-500">
          Tổng {stats?.totalCount ?? 0} đối tác ({stats?.inactiveCount ?? 0} ngừng hợp tác)
        </p>
      </Card>

      <Card padding="lg">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>Tổng giá trị đã nhập</span>
          <ArrowUpRight className="h-4 w-4 text-slate-400" />
        </div>
        <p className="mt-2.5 text-2xl font-black text-slate-900">
          {formatSupplierVnd(stats?.totalImportAmount ?? 0)}
        </p>
        <p className="mt-2 text-xs text-slate-500">Chứng từ hợp lệ đã xác nhận hoàn tất</p>
      </Card>

      <Card padding="lg">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>Phiếu nhập đang xử lý</span>
          <ArrowUpRight className="h-4 w-4 text-slate-400" />
        </div>
        <p className="mt-2.5 text-2xl font-black text-amber-600">
          {formatSupplierVnd(stats?.totalPendingAmount ?? 0)}
        </p>
        <p className="mt-2 text-xs text-slate-500">
          {stats?.pendingReceiptCount ?? 0} phiếu nháp / chờ duyệt
        </p>
      </Card>
    </section>
  )
}
