import { Badge, Button, Card, SelectBox } from '@/components/common'
import type { CashEntriesQuery, CashEntry } from '../cash-session.service'

type CashLedgerTableProps = {
  entries: readonly CashEntry[]
  query: CashEntriesQuery
  totalItems: number
  isPending: boolean
  error?: string
  onQueryChange: (query: CashEntriesQuery) => void
  onRetry: () => void
}

const formatVnd = (amount: number) => new Intl.NumberFormat('vi-VN').format(amount) + 'đ'
const statusLabels: Record<string, string> = { SUCCEEDED: 'Thành công', PENDING_APPROVAL: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Từ chối' }
const categoryLabels: Record<string, string> = { SALE: 'Bán hàng', RENTAL_DEPOSIT: 'Cọc thuê', RENTAL_RETURN: 'Thu trả sách', DEPOSIT_REFUND: 'Hoàn cọc', BUYBACK: 'Thu mua', PAYROLL: 'Trả lương', CASH_ADJUSTMENT: 'Điều chỉnh két' }

export function CashLedgerTable({ entries, query, totalItems, isPending, error, onQueryChange, onRetry }: CashLedgerTableProps) {
  const page = query.page ?? 1
  const pageSize = query.pageSize ?? 10
  return (
    <Card className="w-full min-w-0 overflow-hidden p-3 sm:p-5" title="Sổ quỹ ca làm việc">
      <div className="mb-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectBox label="Chiều thu chi" value={query.direction ?? ''} onChange={(value) => onQueryChange({ ...query, page: 1, direction: value === 'IN' || value === 'OUT' ? value : undefined })} options={[{ value: '', label: 'Tất cả' }, { value: 'IN', label: 'Thu' }, { value: 'OUT', label: 'Chi' }]} />
        <SelectBox label="Loại bút toán" value={query.entryType ?? ''} onChange={(value) => onQueryChange({ ...query, page: 1, entryType: value === 'PAYMENT' || value === 'ADJUSTMENT' ? value : undefined })} options={[{ value: '', label: 'Tất cả' }, { value: 'PAYMENT', label: 'Thanh toán' }, { value: 'ADJUSTMENT', label: 'Điều chỉnh' }]} />
      </div>
      {error ? <div role="alert" className="text-sm text-rose-700">{error} <Button variant="secondary" onClick={onRetry}>Thử lại</Button></div> : isPending ? <p role="status" className="py-8 text-sm text-slate-600">Đang tải sổ quỹ...</p> : entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center"><p className="text-sm font-semibold text-slate-800">Sổ quỹ đang rỗng</p><p className="mt-1 text-xs text-slate-600">Chưa có bút toán phù hợp bộ lọc.</p></div>
      ) : (
        <div role="region" aria-label="Bút toán trong ca" tabIndex={0} className="w-full max-w-full overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600">
          <table className="w-full min-w-140 text-left text-xs">
            <thead className="bg-indigo-50 text-slate-600"><tr><th scope="col" className="px-3 py-3">Giao dịch</th><th scope="col" className="px-3 py-3">Người thực hiện</th><th scope="col" className="px-3 py-3">Trạng thái</th><th scope="col" className="px-3 py-3 text-right">Số tiền</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{entries.map((entry) => <tr key={entry.id}>
              <td className="px-3 py-3"><p className="font-semibold text-slate-900">{categoryLabels[entry.category] ?? entry.category} · {entry.referenceNo}</p><p className="mt-1 text-slate-600">{new Date(entry.occurredAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>{entry.note && <p className="mt-1 max-w-60 whitespace-normal wrap-break-word text-slate-600">{entry.note}</p>}</td>
              <td className="px-3 py-3 text-slate-700">{entry.actorName}</td>
              <td className="px-3 py-3"><Badge variant={entry.status === 'PENDING_APPROVAL' ? 'warning' : entry.status === 'REJECTED' ? 'danger' : 'success'}>{statusLabels[entry.status] ?? entry.status}</Badge>{entry.isPostClose && <p className="mt-1 text-slate-600">Sau đóng ca</p>}{!entry.affectsBalance && <p className="mt-1 text-slate-600">Không đổi tiền lý thuyết</p>}</td>
              <td className={entry.direction === 'IN' ? 'px-3 py-3 text-right font-semibold text-emerald-700' : 'px-3 py-3 text-right font-semibold text-rose-700'}>{entry.direction === 'IN' ? '+' : '-'} {formatVnd(entry.amount)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600"><span>Trang {page} · {totalItems} bút toán</span><div className="flex flex-wrap gap-2"><Button variant="secondary" disabled={page <= 1 || isPending} onClick={() => onQueryChange({ ...query, page: page - 1 })}>Trước</Button><Button variant="secondary" disabled={page * pageSize >= totalItems || isPending} onClick={() => onQueryChange({ ...query, page: page + 1 })}>Sau</Button></div></div>
    </Card>
  )
}
