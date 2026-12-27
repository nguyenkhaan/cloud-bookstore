import { History } from 'lucide-react'
import { Card } from '@/components/common'
import type { RentalDetail } from '../pos-rental.type'
import { formatRentalDateTime } from '../pos-rental.utils'
import { formatVnd } from '../pos-transaction.utils'

/** Every extension made on the slip: which copy, who, old and new due date, fee. */
export function RenewalHistoryCard({ detail, maxExtensions }: { detail: RentalDetail | null; maxExtensions: number }) {
  return (
    <Card title="Lịch sử gia hạn" action={<History aria-hidden="true" className="size-4 text-slate-400" />}>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-xs">
          <thead className="text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-2 py-2">Lần</th>
              <th className="px-2 py-2">CopyBarcode</th>
              <th className="px-2 py-2">Thực hiện</th>
              <th className="px-2 py-2">Hạn cũ → Hạn mới</th>
              <th className="px-2 py-2 text-right">Phí ghi nhận</th>
            </tr>
          </thead>
          <tbody>
            {!detail || detail.extensions.length === 0 ? (
              <tr className="border-t border-slate-100">
                <td colSpan={5} className="px-2 py-6 text-center text-slate-400">
                  Chưa có lịch sử gia hạn nào.
                </td>
              </tr>
            ) : (
              detail.extensions.map((ext) => (
                <tr key={ext.id} className="border-t border-slate-100">
                  <td className="px-2 py-3 font-semibold">
                    {ext.seq}/{maxExtensions}
                  </td>
                  <td className="px-2 py-3 font-mono">{ext.copyBarcode}</td>
                  <td className="px-2 py-3">
                    {formatRentalDateTime(ext.extendedAt)}, {ext.performedByName}
                  </td>
                  <td className="px-2 py-3">
                    {formatRentalDateTime(ext.oldDueAt)} → {formatRentalDateTime(ext.newDueAt)} (+{ext.daysAdded} ngày)
                  </td>
                  <td className="px-2 py-3 text-right font-semibold">{formatVnd(ext.extensionFee)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
