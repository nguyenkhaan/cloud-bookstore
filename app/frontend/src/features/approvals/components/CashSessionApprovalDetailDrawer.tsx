import { useEffect, useId, useRef, useState } from 'react'
import { Badge, Button, Card, TextField } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { usePermissions } from '@/hooks/usePermissions'
import { useCashAdjustmentDecisionMutation, useCashSessionQuery, useCashVarianceDecisionMutation } from '@/features/pos/cash-session.hook'
import type { CashAdjustment, CashSessionSummary } from '@/features/pos/cash-session.service'
import { cashAdjustmentDirection, cashApprovalStatus, formatCashApprovalTime } from '../cash-approval.presentation'

export type CashApprovalSelection = { sessionId: string; adjustmentId?: string }
const money = (amount: number) => new Intl.NumberFormat('vi-VN').format(amount) + 'đ'

export function CashSessionDecisionPanel({ session, adjustment, currentUserId, isAdmin, onSuccess, onPendingChange }: {
  session: CashSessionSummary; adjustment?: CashAdjustment; currentUserId?: string; isAdmin: boolean; onSuccess?: () => void; onPendingChange?: (pending: boolean) => void
}) {
  const [note, setNote] = useState('')
  const [pendingDecision, setPendingDecision] = useState<'APPROVED' | 'REJECTED' | null>(null)
  const noteId = useId()
  const permissions = usePermissions()
  const varianceMutation = useCashVarianceDecisionMutation()
  const adjustmentMutation = useCashAdjustmentDecisionMutation()
  const isSelf = Boolean(currentUserId && currentUserId === (adjustment ? adjustment.requestedBy : session.closedBy))
  const isPending = adjustment ? adjustment.status === 'PENDING_APPROVAL' : session.status === 'PENDING_VARIANCE_APPROVAL'
  const status = cashApprovalStatus[adjustment?.status ?? (isPending ? 'PENDING_APPROVAL' : session.varianceDecision ?? 'APPROVED')]
  const direction = adjustment ? cashAdjustmentDirection[adjustment.direction] : undefined
  const submittedAt = adjustment?.requestedAt ?? session.varianceSubmittedAt ?? session.openedAt
  const decisionAt = adjustment ? adjustment.reviewedAt : session.varianceApprovedAt
  const canDecide = isAdmin && Boolean(currentUserId) && !isSelf && permissions.permissionCodes.has(adjustment ? 'CashSessions.DecideAdjustment' : 'CashSessions.DecideVariance')
  const mutation = adjustment ? adjustmentMutation : varianceMutation
  const decide = (decision: 'APPROVED' | 'REJECTED') => {
    if (!canDecide || !isPending || !note.trim() || mutation.isPending) return
    setPendingDecision(decision)
    onPendingChange?.(true)
    const options = {
      onSuccess: () => { notify.success(decision === 'APPROVED' ? 'Đã phê duyệt.' : 'Đã từ chối.'); setNote(''); setPendingDecision(null); onPendingChange?.(false); onSuccess?.() },
      onError: () => { setPendingDecision(null); onPendingChange?.(false) },
    }
    if (adjustment) adjustmentMutation.mutate({ id: session.id, adjustmentId: adjustment.id, payload: { decision, note: note.trim() } }, options)
    else varianceMutation.mutate({ id: session.id, payload: { decision, note: note.trim() } }, options)
  }
  return <Card title={adjustment ? 'Phê duyệt điều chỉnh két' : 'Phê duyệt chênh lệch ca két'}>
    <dl className="grid gap-3 text-sm sm:grid-cols-2">
      <div><dt className="text-slate-600">Ca két</dt><dd className="font-semibold text-slate-900">{session.sessionCode}</dd></div>
      <div><dt className="text-slate-600">Người đề nghị</dt><dd className="font-semibold text-slate-900">{adjustment?.requestedByName ?? session.closedByName ?? '-'}</dd></div>
      <div><dt className="text-slate-600">Thời điểm gửi</dt><dd><time dateTime={submittedAt}>{formatCashApprovalTime(submittedAt)}</time></dd></div>
      {decisionAt && <div><dt className="text-slate-600">Thời điểm xử lý</dt><dd><time dateTime={decisionAt}>{formatCashApprovalTime(decisionAt)}</time></dd></div>}
      {adjustment && direction ? <>
        <div><dt className="text-slate-600">Mã điều chỉnh</dt><dd>{adjustment.adjustmentNo}</dd></div>
        <div><dt className="text-slate-600">Số tiền</dt><dd className="flex flex-wrap items-center gap-2 font-semibold"><Badge variant={direction.variant}>{direction.label}</Badge>{money(adjustment.amount)}</dd></div>
        <div><dt className="text-slate-600">Tiền lý thuyết</dt><dd>{money(session.theoreticalBalance)}</dd></div>
        <div><dt className="text-slate-600">Lý do</dt><dd className="wrap-break-word">{adjustment.reason}</dd></div>
      </> : <><div><dt className="text-slate-600">Tiền lý thuyết</dt><dd>{money(session.closingExpected ?? session.theoreticalBalance)}</dd></div><div><dt className="text-slate-600">Tiền kiểm đếm</dt><dd>{money(session.closingCounted ?? 0)}</dd></div><div><dt className="text-slate-600">Chênh lệch</dt><dd className="font-semibold text-rose-700">{money(session.varianceAmount ?? 0)}</dd></div><div><dt className="text-slate-600">Giải trình</dt><dd className="wrap-break-word">{session.varianceNote || '-'}</dd></div></>}
    </dl>
    <div className="mt-4 flex flex-wrap items-center gap-2"><Badge variant={status.variant}>{status.label}</Badge>{adjustment?.isPostClose && <Badge>Sau đóng ca</Badge>}<span className="text-xs text-slate-500">Mở bởi {session.openedByName} lúc <time dateTime={session.openedAt}>{formatCashApprovalTime(session.openedAt)}</time></span></div>
    {isSelf && isAdmin && <p role="status" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Không được tự phê duyệt yêu cầu của mình. Cần Admin khác xử lý.</p>}
    {!isAdmin && isPending && <p className="mt-4 text-sm text-slate-600">Đang chờ Admin phê duyệt.</p>}
    {canDecide && isPending && <div className="mt-4 space-y-3">
      <TextField id={noteId} label="Ghi chú phê duyệt" variant="outlined" className="mt-2" maxLength={500} required value={note} onChange={(event) => setNote(event.target.value)} />
      {mutation.isError && <p role="alert" className="text-sm text-rose-700">{mutation.error.message}</p>}
      <div className="flex flex-wrap justify-end gap-2"><Button variant="danger" disabled={!note.trim() || mutation.isPending} onClick={() => decide('REJECTED')}>{pendingDecision === 'REJECTED' ? 'Đang xử lý...' : 'Từ chối'}</Button><Button variant="primary" disabled={!note.trim() || mutation.isPending} onClick={() => decide('APPROVED')}>{pendingDecision === 'APPROVED' ? 'Đang xử lý...' : 'Phê duyệt'}</Button></div>
    </div>}
    {!isPending && <p className="mt-4 text-sm text-slate-600">Đã xử lý: {adjustment?.reviewNote ?? session.varianceApprovalNote ?? '-'}</p>}
  </Card>
}

export function CashSessionApprovalDetailDrawer({ selection, currentUserId, isAdmin, onClose }: {
  selection: CashApprovalSelection; currentUserId?: string; isAdmin: boolean; onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [decisionPending, setDecisionPending] = useState(false)
  const query = useCashSessionQuery(selection.sessionId)
  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog?.showModal()
    return () => { dialog?.close(); trigger?.focus() }
  }, [])
  const adjustment = query.data?.adjustments.find((row) => row.id === selection.adjustmentId)
  return <dialog ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="cash-approval-title" onCancel={(event) => { event.preventDefault(); if (!decisionPending) onClose() }} className="fixed inset-y-0 right-0 left-auto m-0 ml-auto h-dvh max-h-dvh w-full max-w-xl overflow-y-auto border-l border-slate-200 bg-slate-50 p-4 shadow-xl backdrop:bg-slate-900/40 sm:p-6">
    <div className="mb-5 flex items-center justify-between gap-3"><h2 id="cash-approval-title" className="text-lg font-bold text-slate-900">Ca két & Chênh lệch</h2><Button variant="secondary" disabled={decisionPending} onClick={onClose} aria-label="Đóng chi tiết ca két">Đóng</Button></div>
    {query.isPending ? <p role="status">Đang tải chi tiết...</p> : query.isError ? <div role="alert">{query.error.message}<Button onClick={() => void query.refetch()}>Thử lại</Button></div> : selection.adjustmentId && !adjustment ? <p role="alert">Không tìm thấy đề nghị điều chỉnh.</p> : <CashSessionDecisionPanel session={query.data} adjustment={adjustment} isAdmin={isAdmin} currentUserId={currentUserId} onPendingChange={setDecisionPending} onSuccess={onClose} />}
  </dialog>
}
