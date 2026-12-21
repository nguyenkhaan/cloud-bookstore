import { useContext, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, SelectBox, TextField } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { MainLayout as AppLayout } from '@/components/layout'
import { AuthContext } from '@/context/AuthProvider'
import { usePermissions } from '@/hooks/usePermissions'
import { workspacePathFor } from '@/features/workspace/workspace.route'
import { CashSessionDecisionPanel } from '@/features/approvals/components/CashSessionApprovalDetailDrawer'
import { CashAdjustmentModal } from '../components/CashAdjustmentModal'
import { CashCountPanel } from '../components/CashCountPanel'
import { CashLedgerTable } from '../components/CashLedgerTable'
import { CashSummaryCards } from '../components/CashSummaryCards'
import { CloseShiftDialog } from '../components/CloseShiftDialog'
import { ShiftStatusHeader } from '../components/ShiftStatusHeader'
import { useCashSessionEntriesQuery, useCashSessionQuery, useCashSessionsQuery, useCloseCashSessionMutation, useCurrentCashSessionQuery, useOpenCashSessionMutation } from '../cash-session.hook'
import type { CashEntriesQuery, CashSessionSummary } from '../cash-session.service'
import { posPaths } from '../pos.route'
import type { CashDenomination, PosShiftUiState } from '../pos-shift.type'

const initialDenominations: CashDenomination[] = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000].map((denomination) => ({ denomination, noteCount: 0 }))

function SessionWorkspace({ cashSession, currentUserId, isAdmin, permissions }: {
  cashSession: CashSessionSummary; currentUserId?: string; isAdmin: boolean; permissions: ReadonlySet<string>
}) {
  const [denominations, setDenominations] = useState(initialDenominations)
  const [ledgerQuery, setLedgerQuery] = useState<CashEntriesQuery>({ page: 1, pageSize: 10 })
  const [isAdjustmentOpen, setIsAdjustmentOpen] = useState(false)
  const [isCloseDialogOpen, setIsCloseDialogOpen] = useState(false)
  const [explanation, setExplanation] = useState('')
  const entries = useCashSessionEntriesQuery(cashSession.id, ledgerQuery)
  const closeMutation = useCloseCashSessionMutation()
  const isOpen = cashSession.status === 'OPEN'
  const state: PosShiftUiState = isOpen ? 'open' : cashSession.status === 'CLOSED' ? 'closed' : 'variance'
  const countedCash = isOpen ? denominations.reduce((sum, row) => sum + row.denomination * row.noteCount, 0) : cashSession.closingCounted ?? 0
  const theoreticalCash = cashSession.closingExpected ?? cashSession.theoreticalBalance
  const variance = countedCash - theoreticalCash
  const canClose = permissions.has('CashSessions.Close') && cashSession.pendingAdjustmentCount === 0
  const confirmClose = async () => {
    try {
      const result = await closeMutation.mutateAsync({ id: cashSession.id, payload: { closingCounted: countedCash, varianceNote: explanation.trim() || null, denominations } })
      setIsCloseDialogOpen(false)
      notify.success(result.status === 'CLOSED' ? 'Đã đóng ca két.' : 'Đã gửi chênh lệch chờ Admin duyệt.')
    } catch {
      return
    }
  }
  return <div className="w-full min-w-0 space-y-4">
    <ShiftStatusHeader state={state} sessionCode={cashSession.sessionCode} openedBy={cashSession.openedByName} openedAt={new Date(cashSession.openedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} canClose={canClose} onPrimaryAction={() => { closeMutation.reset(); setIsCloseDialogOpen(true) }} />
    <CashSummaryCards countedCash={countedCash} openingCash={cashSession.openingBalance} theoreticalCash={theoreticalCash} variance={variance} />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>{cashSession.pendingAdjustmentCount > 0 && isOpen ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{cashSession.pendingAdjustmentCount} đề nghị điều chỉnh đang chờ duyệt, vì vậy chưa thể đóng ca. <a className="font-semibold underline" href="/approvals">Mở danh sách phê duyệt</a></p> : <p className="text-sm text-slate-600">{cashSession.status === 'CLOSED' ? 'Ca đã đóng và chỉ đọc. Sửa sai bằng điều chỉnh có phê duyệt.' : cashSession.status === 'PENDING_VARIANCE_APPROVAL' ? 'Đang chờ Admin duyệt chênh lệch. Tạm dừng giao dịch tiền mặt.' : 'Ca đang mở, sẵn sàng đối soát.'}</p>}</div>
      {cashSession.status !== 'PENDING_VARIANCE_APPROVAL' && permissions.has('CashSessions.CreateAdjustment') && <Button variant="secondary" onClick={() => setIsAdjustmentOpen(true)}>Đề nghị điều chỉnh két</Button>}
    </div>
    {cashSession.status === 'PENDING_VARIANCE_APPROVAL' && <CashSessionDecisionPanel session={cashSession} currentUserId={currentUserId} isAdmin={isAdmin} />}
    {cashSession.varianceDecision === 'REJECTED' && isOpen && <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Admin từ chối chênh lệch: {cashSession.varianceApprovalNote}. Vui lòng kiểm đếm lại.</p>}
    <div className="grid w-full min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
      <CashCountPanel denominations={denominations} readOnly={!isOpen} countedTotal={!isOpen ? countedCash : undefined} onChange={(denomination, noteCount) => setDenominations((rows) => rows.map((row) => row.denomination === denomination ? { ...row, noteCount } : row))} />
      <CashLedgerTable entries={entries.data?.items ?? []} query={ledgerQuery} totalItems={entries.data?.totalItems ?? 0} isPending={entries.isPending} error={entries.isError ? entries.error.message : undefined} onQueryChange={setLedgerQuery} onRetry={() => void entries.refetch()} />
    </div>
    {cashSession.postCloseAdjustmentNet !== 0 && <p className="text-sm text-slate-600">Điều chỉnh sau đóng ca: {new Intl.NumberFormat('vi-VN').format(cashSession.postCloseAdjustmentNet)}đ. Không đổi tiền lý thuyết lịch sử.</p>}
    {isAdjustmentOpen && <CashAdjustmentModal sessionId={cashSession.id} isPostClose={cashSession.status === 'CLOSED'} onClose={() => setIsAdjustmentOpen(false)} />}
    {isCloseDialogOpen && <CloseShiftDialog theoreticalCash={theoreticalCash} countedCash={countedCash} explanation={explanation} onExplanationChange={setExplanation} pending={closeMutation.isPending} error={closeMutation.isError ? closeMutation.error.message : undefined} onClose={() => setIsCloseDialogOpen(false)} onConfirm={() => void confirmClose()} />}
  </div>
}

export default function PosShiftPage() {
  const navigate = useNavigate()
  const auth = useContext(AuthContext)
  const permissions = usePermissions()
  const current = useCurrentCashSessionQuery()
  const recent = useCashSessionsQuery({ status: 'CLOSED', pageSize: 20 })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const detail = useCashSessionQuery(selectedId)
  const lastClosed = current.data?.lastClosedSession
  const displayedSession = selectedId ? detail.data : current.data?.session ?? lastClosed
  const closedSessions = recent.data?.items ?? (lastClosed ? [lastClosed] : [])
  const [openingBalance, setOpeningBalance] = useState('')
  const [openingNote, setOpeningNote] = useState('')
  const opening = useOpenCashSessionMutation()
  const currentUser = auth?.session?.user ?? { name: 'Khách', role: 'Chưa xác thực' }
  const canOpen = permissions.permissionCodes.has('CashSessions.Open')
  const validBalance = openingBalance !== '' && Number.isSafeInteger(Number(openingBalance)) && Number(openingBalance) >= 0
  return <AppLayout
    breadcrumbs={[{ label: 'Không gian làm việc' }, { label: 'Quầy giao dịch', to: posPaths.root }, { label: 'Ca làm việc & Két tiền mặt' }]}
    currentPath="pos"
    onNavigate={(item) => { const path = workspacePathFor(item, auth?.session?.user?.roleCode, permissions.permissionCodes, permissions.isError ? 'error' : permissions.isPending ? 'loading' : 'ready'); if (path) navigate(path) }}
    onSignOut={auth?.signOut}
    pageTitle={<span className="flex flex-col items-start gap-1"><Button aria-label="Quay lại Quầy giao dịch" className="-ml-2 size-11 p-0" icon={<ArrowLeft aria-hidden="true" className="size-4" />} onClick={() => navigate(posPaths.root)} size="sm" variant="ghost" /><span>Ca làm việc & Két tiền mặt</span></span>}
    actionButton={<Button onClick={() => window.print()} variant="secondary">In biên bản bàn giao</Button>}
    user={currentUser}
  >
    <div className="w-full min-w-0 space-y-4">
      {current.isPending && <p role="status">Đang tải ca két...</p>}
      {current.isError && <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{current.error.message} <Button onClick={() => void current.refetch()}>Thử lại</Button></div>}
      {current.data && !current.data.hasActiveSession && <Card title="Mở ca két">
        <form className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={(event) => {
          event.preventDefault()
          if (!validBalance || !canOpen || opening.isPending) return
          opening.mutate({ openingBalance: Number(openingBalance), note: openingNote.trim() || null }, { onSuccess: () => { setSelectedId(null); setOpeningBalance(''); setOpeningNote(''); notify.success('Đã mở ca két.') } })
        }}>
          <TextField id="opening-balance" label="Tiền đầu ca (VNĐ)" variant="outlined" type="number" min="0" step="1" required invalid={openingBalance !== '' && !validBalance} hint={openingBalance !== '' && !validBalance ? 'Tiền đầu ca phải là số nguyên không âm.' : undefined} value={openingBalance} onChange={(event) => setOpeningBalance(event.target.value)} />
          <TextField id="opening-note" label="Ghi chú mở ca" variant="outlined" maxLength={500} value={openingNote} onChange={(event) => setOpeningNote(event.target.value)} />
          {opening.isError && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{opening.error.message}</p>}
          <div className="sm:col-span-2"><Button type="submit" variant="primary" disabled={!validBalance || !canOpen || opening.isPending}>{opening.isPending ? 'Đang mở ca...' : 'Mở ca'}</Button></div>
        </form>
      </Card>}
      {closedSessions.length > 0 && <Card className="min-w-0" title="Ca gần đây"><SelectBox label="Chọn ca để xem" value={selectedId ?? ''} onChange={(value) => setSelectedId(value || null)} options={[{ value: '', label: current.data?.session ? 'Ca hiện tại' : 'Ca vừa đóng' }, ...closedSessions.map((row) => ({ value: row.id, label: row.sessionCode + ' · ' + new Date(row.openedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) }))]} /></Card>}
      {detail.isError && <p role="alert" className="text-sm text-rose-700">{detail.error.message} <Button onClick={() => void detail.refetch()}>Thử lại</Button></p>}
      {selectedId && detail.isPending && <p role="status">Đang tải chi tiết ca...</p>}
      {displayedSession && <SessionWorkspace key={`${displayedSession.id}:${displayedSession.status}`} cashSession={displayedSession} currentUserId={auth?.session?.user?.id} isAdmin={auth?.session?.user?.roleCode === 'ADMIN'} permissions={permissions.permissionCodes} />}
    </div>
  </AppLayout>
}
