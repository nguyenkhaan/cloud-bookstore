import { useState } from 'react'
import { Badge, Button, Card, SelectBox } from '@/components/common'
import { useCashAdjustmentsQuery, useCashSessionsQuery } from '@/features/pos/cash-session.hook'
import { cashAdjustmentDirection, cashApprovalStatus, formatCashApprovalTime } from '../cash-approval.presentation'
import type { CashApprovalSelection } from './CashSessionApprovalDetailDrawer'

export function CashSessionApprovalsTable({ onSelectRequest }: { onSelectRequest: (selection: CashApprovalSelection) => void }) {
  const [variancePage, setVariancePage] = useState(1)
  const [adjustmentPage, setAdjustmentPage] = useState(1)
  // Decided items must stay reviewable: both lists default to pending but can show processed ones.
  const [varianceFilter, setVarianceFilter] = useState<'PENDING_VARIANCE_APPROVAL' | 'CLOSED'>('PENDING_VARIANCE_APPROVAL')
  const [adjustmentFilter, setAdjustmentFilter] = useState<'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | ''>('PENDING_APPROVAL')
  const sessions = useCashSessionsQuery({ status: varianceFilter, page: variancePage, pageSize: 10 })
  const adjustments = useCashAdjustmentsQuery({ status: adjustmentFilter || undefined, page: adjustmentPage, pageSize: 10 })
  const money = (amount: number) => new Intl.NumberFormat('vi-VN').format(amount) + 'đ'
  return <div className="space-y-4">
    <Card title="Phê duyệt chênh lệch ca két" action={
      <div className="w-48"><SelectBox hideLabel label="Lọc chênh lệch két" searchable={false} value={varianceFilter}
        options={[{ value: 'PENDING_VARIANCE_APPROVAL', label: 'Chờ duyệt' }, { value: 'CLOSED', label: 'Đã đóng ca' }]}
        onChange={(value) => { setVarianceFilter(value as typeof varianceFilter); setVariancePage(1) }} /></div>
    }>
      {sessions.isPending ? <p role="status">Đang tải ca két...</p> : sessions.isError ? <p role="alert">{sessions.error.message} <Button onClick={() => void sessions.refetch()}>Thử lại</Button></p> : <>
        {sessions.data.items.length === 0 && <p className="py-4 text-sm text-slate-600">{varianceFilter === 'CLOSED' ? 'Chưa có ca nào đã đóng.' : 'Không có chênh lệch chờ phê duyệt.'}</p>}
        <ul className="divide-y divide-slate-100">{sessions.data.items.map((row) => {
          const submittedAt = row.varianceSubmittedAt ?? row.openedAt
          return <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="min-w-0 space-y-1"><p className="font-semibold text-slate-900">{row.sessionCode}</p>
              <p className="text-sm text-slate-600">{row.closedByName} · {money(row.varianceAmount ?? 0)}</p>
              <p className="text-sm text-slate-600">Gửi lúc <time dateTime={submittedAt}>{formatCashApprovalTime(submittedAt)}</time></p>
              {row.varianceApprovedAt && <p className="text-sm text-slate-600">Xử lý lúc <time dateTime={row.varianceApprovedAt}>{formatCashApprovalTime(row.varianceApprovedAt)}</time></p>}
              {row.status === 'PENDING_VARIANCE_APPROVAL'
                ? <Badge variant="warning">Chờ duyệt chênh lệch</Badge>
                : row.varianceDecision === 'APPROVED' ? <Badge variant="success">Đã duyệt chênh lệch{row.varianceApprovedByName ? ` · ${row.varianceApprovedByName}` : ''}</Badge>
                : row.varianceDecision === 'REJECTED' ? <Badge variant="danger">Từ chối chênh lệch</Badge>
                : <Badge>Đã đóng ca</Badge>}</div>
            <Button type="button" className="min-h-11" variant="secondary" onClick={() => onSelectRequest({ sessionId: row.id })}>Xem chi tiết</Button>
          </li>
        })}</ul>
        <div className="mt-3 flex justify-end gap-2"><Button variant="secondary" disabled={variancePage === 1} onClick={() => setVariancePage((page) => page - 1)}>Trước</Button><Button variant="secondary" disabled={variancePage * 10 >= sessions.data.totalItems} onClick={() => setVariancePage((page) => page + 1)}>Sau</Button></div>
      </>}
    </Card>
    <Card title="Phê duyệt điều chỉnh két" action={
      <div className="w-48"><SelectBox hideLabel label="Lọc điều chỉnh két" searchable={false} value={adjustmentFilter}
        options={[{ value: 'PENDING_APPROVAL', label: 'Chờ duyệt' }, { value: 'APPROVED', label: 'Đã duyệt' }, { value: 'REJECTED', label: 'Từ chối' }, { value: '', label: 'Tất cả trạng thái' }]}
        onChange={(value) => { setAdjustmentFilter(value as typeof adjustmentFilter); setAdjustmentPage(1) }} /></div>
    }>
      {adjustments.isPending ? <p role="status">Đang tải điều chỉnh...</p> : adjustments.isError ? <p role="alert">{adjustments.error.message} <Button onClick={() => void adjustments.refetch()}>Thử lại</Button></p> : <>
        {adjustments.data.items.length === 0 && <p className="py-4 text-sm text-slate-600">{adjustmentFilter === 'PENDING_APPROVAL' ? 'Không có điều chỉnh chờ phê duyệt.' : 'Không có điều chỉnh nào khớp bộ lọc.'}</p>}
        <ul className="divide-y divide-slate-100">{adjustments.data.items.map((row) => {
          const direction = cashAdjustmentDirection[row.direction]
          const status = cashApprovalStatus[row.status]
          return <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="min-w-0 space-y-1"><p className="font-semibold text-slate-900">{row.adjustmentNo} · {row.sessionCode}</p>
              <p className="text-sm text-slate-600">{row.requestedByName} · {money(row.amount)}</p>
              <p className="text-sm text-slate-600">Gửi lúc <time dateTime={row.requestedAt}>{formatCashApprovalTime(row.requestedAt)}</time></p>
              {row.reviewedAt && <p className="text-sm text-slate-600">Xử lý lúc <time dateTime={row.reviewedAt}>{formatCashApprovalTime(row.reviewedAt)}</time></p>}
              <div className="flex flex-wrap gap-2"><Badge variant={direction.variant}>{direction.label}</Badge><Badge variant={status.variant}>{status.label}</Badge>{row.isPostClose && <Badge>Sau đóng ca</Badge>}</div>
              <p className="max-w-sm wrap-break-word text-sm text-slate-600">{row.reason}</p></div>
            <Button type="button" className="min-h-11" variant="secondary" onClick={() => onSelectRequest({ sessionId: row.cashSessionId, adjustmentId: row.id })}>Xem chi tiết</Button>
          </li>
        })}</ul>
        <div className="mt-3 flex justify-end gap-2"><Button variant="secondary" disabled={adjustmentPage === 1} onClick={() => setAdjustmentPage((page) => page - 1)}>Trước</Button><Button variant="secondary" disabled={adjustmentPage * 10 >= adjustments.data.totalItems} onClick={() => setAdjustmentPage((page) => page + 1)}>Sau</Button></div>
      </>}
    </Card>
  </div>
}
