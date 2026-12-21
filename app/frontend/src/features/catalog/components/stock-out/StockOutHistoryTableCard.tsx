import { Card } from '@/components/common'
import type { StockOutHistoryLog } from './stock-out.utils'

type StockOutHistoryTableCardProps = {
  historyLogs: readonly StockOutHistoryLog[]
}

export function StockOutHistoryTableCard({ historyLogs }: StockOutHistoryTableCardProps) {
  return (
    <Card className="overflow-hidden" padding="none">
      <div className="px-5 py-4 border-b border-slate-100">
        <h2 className="text-sm font-bold text-slate-900">Lịch sử xử lý phiếu</h2>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-100 text-xs">
          <thead className="bg-slate-50 text-slate-600 font-semibold">
            <tr>
              <th className="px-5 py-3 text-left" scope="col">Thời gian</th>
              <th className="px-4 py-3 text-left" scope="col">Người thực hiện</th>
              <th className="px-4 py-3 text-left" scope="col">Thao tác</th>
              <th className="px-5 py-3 text-left" scope="col">Ghi chú</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {historyLogs.length === 0 ? (
              <tr>
                <td className="px-5 py-6 text-center text-slate-400" colSpan={4}>
                  Lịch sử xử lý sẽ được ghi nhận sau khi phiếu được gửi phê duyệt.
                </td>
              </tr>
            ) : (
              historyLogs.map((log) => (
                <tr className="hover:bg-slate-50/70" key={log.id}>
                  <td className="px-5 py-3.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                    {log.timestamp}
                  </td>
                  <td className="px-4 py-3.5 text-slate-600">{log.actor}</td>
                  <td className="px-4 py-3.5 text-slate-700 font-medium">{log.action}</td>
                  <td className="px-5 py-3.5 text-slate-500">{log.note}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
