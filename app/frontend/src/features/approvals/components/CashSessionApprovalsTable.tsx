import { useState } from 'react'
import { Badge, Button, Card } from '@/components/common'
import { useCashAdjustmentsQuery, useCashSessionsQuery } from '@/features/pos/cash-session.hook'
import type { CashApprovalSelection } from './CashSessionApprovalDetailDrawer'

export function CashSessionApprovalsTable({ onSelectRequest }: { onSelectRequest: (selection: CashApprovalSelection) => void }) {
  const [variancePage, setVariancePage] = useState(1)
  const [adjustmentPage, setAdjustmentPage] = useState(1)
  const sessions = useCashSessionsQuery({ status: 'PENDING_VARIANCE_APPROVAL', page: variancePage, pageSize: 10 })
  const adjustments = useCashAdjustmentsQuery({ status: 'PENDING_APPROVAL', page: adjustmentPage, pageSize: 10 })
  const money = (amount: number) => new Intl.NumberFormat('vi-VN').format(amount) + 'đ'
  return <div className="space-y-4">
    <Card title="Chênh lệch chờ phê duyệt">
      {sessions.isPending ? <p role="status">Đang tải ca két...</p> : sessions.isError ? <p role="alert">{sessions.error.message} <Button onClick={() => void sessions.refetch()}>Thử lại</Button></p> : <>
        {sessions.data.items.length === 0 && <p className="py-4 text-sm text-slate-600">Không có chênh lệch chờ phê duyệt.</p>}
        <ul className="divide-y divide-slate-100">{sessions.data.items.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div className="min-w-0"><p className="font-semibold text-slate-900">{row.sessionCode}</p><p className="mt-1 text-sm text-slate-600">{row.closedByName} · {money(row.varianceAmount ?? 0)}</p><Badge variant="warning">Chờ duyệt chênh lệch</Badge></div><Button variant="secondary" onClick={() => onSelectRequest({ sessionId: row.id })}>Phê duyệt / Chi tiết</Button></li>)}</ul>
        <div className="mt-3 flex justify-end gap-2"><Button variant="secondary" disabled={variancePage === 1} onClick={() => setVariancePage((page) => page - 1)}>Trước</Button><Button variant="secondary" disabled={variancePage * 10 >= sessions.data.totalItems} onClick={() => setVariancePage((page) => page + 1)}>Sau</Button></div>
      </>}
    </Card>
    <Card title="Điều chỉnh két chờ phê duyệt">
      {adjustments.isPending ? <p role="status">Đang tải điều chỉnh...</p> : adjustments.isError ? <p role="alert">{adjustments.error.message} <Button onClick={() => void adjustments.refetch()}>Thử lại</Button></p> : <>
        {adjustments.data.items.length === 0 && <p className="py-4 text-sm text-slate-600">Không có điều chỉnh chờ phê duyệt.</p>}
        <ul className="divide-y divide-slate-100">{adjustments.data.items.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div className="min-w-0"><p className="font-semibold text-slate-900">{row.adjustmentNo} · {row.sessionCode}</p><p className="mt-1 text-sm text-slate-600">{row.requestedByName} · {row.direction === 'IN' ? 'Nạp' : 'Rút'} {money(row.amount)}{row.isPostClose ? ' · Sau đóng ca' : ''}</p><p className="mt-1 max-w-sm wrap-break-word text-sm text-slate-600">{row.reason}</p></div><Button variant="secondary" onClick={() => onSelectRequest({ sessionId: row.cashSessionId, adjustmentId: row.id })}>Phê duyệt / Chi tiết</Button></li>)}</ul>
        <div className="mt-3 flex justify-end gap-2"><Button variant="secondary" disabled={adjustmentPage === 1} onClick={() => setAdjustmentPage((page) => page - 1)}>Trước</Button><Button variant="secondary" disabled={adjustmentPage * 10 >= adjustments.data.totalItems} onClick={() => setAdjustmentPage((page) => page + 1)}>Sau</Button></div>
      </>}
    </Card>
  </div>
}
