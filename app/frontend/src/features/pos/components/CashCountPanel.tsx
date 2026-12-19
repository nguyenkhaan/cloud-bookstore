import { Card } from '@/components/common'
import type { CashDenomination } from '../pos-shift.type'

type CashCountPanelProps = {
  denominations: CashDenomination[]
  readOnly?: boolean
  countedTotal?: number
  onChange: (denomination: number, noteCount: number) => void
}

const formatVnd = (amount: number) => `${new Intl.NumberFormat('vi-VN').format(amount)}đ`

export function CashCountPanel({ denominations, readOnly = false, countedTotal, onChange }: CashCountPanelProps) {
  const total = countedTotal ?? denominations.reduce((sum, row) => sum + row.denomination * row.noteCount, 0)

  return (
    <Card
      action={<span className="text-xs text-slate-400">Đơn vị VND</span>}
      className="w-full min-w-0 overflow-hidden p-3 sm:p-5"
      padding="lg"
      title="Kiểm đếm tiền mặt"
    >
      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[260px] text-left text-xs">
          <thead className="bg-indigo-50 text-[11px] font-semibold text-slate-500">
            <tr>
              <th scope="col" className="rounded-l-lg px-2 py-2.5 sm:px-3">Mệnh giá</th>
              <th scope="col" className="px-2 py-2.5 sm:px-3">Số tờ</th>
              <th scope="col" className="rounded-r-lg px-2 py-2.5 text-right sm:px-3">Thành tiền</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {denominations.map((row) => (
              <tr key={row.denomination}>
                <th scope="row" className="px-2 py-2.5 font-semibold text-slate-800 sm:px-3">{formatVnd(row.denomination)}</th>
                <td className="px-2 py-2.5 sm:px-3">
                  {readOnly ? <span className="text-slate-500">-</span> : <input
                    aria-label={`Số tờ mệnh giá ${formatVnd(row.denomination)}`}
                    className="min-h-11 w-20 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800 outline-none transition focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15 sm:w-24"
                    disabled={readOnly}
                    id={`cash-${row.denomination}`}
                    min="0"
                    onChange={(event) => onChange(row.denomination, Math.max(0, Math.floor(Number(event.target.value) || 0)))}
                    step="1"
                    type="number"
                    value={row.noteCount}
                  />}
                </td>
                <td className="px-2 py-2.5 text-right text-slate-500 sm:px-3">{readOnly ? '-' : formatVnd(row.denomination * row.noteCount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="px-2 pt-4 text-left text-xs font-medium text-slate-500 sm:px-3" colSpan={2}>Tổng tiền kiểm đếm thực tế</th>
              <td className="px-2 pt-4 text-right text-base font-bold text-emerald-600 sm:px-3 sm:text-lg">{formatVnd(total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  )
}
