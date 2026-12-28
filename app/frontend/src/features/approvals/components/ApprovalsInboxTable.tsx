import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button, ConfirmationDialog, SelectBox, TextField } from '@/components/common'
import { cn } from '@/lib/cn'
import { hrRequestKeys } from '@/features/hr/hr-requests.hook'
import { reviewHrRequest } from '@/features/hr/hr-requests.service'
import { approvalsQueryKeys, useApprovalsInboxQuery } from '../approvals.hook'
import { approvalsService } from '../approvals.service'
import type { ApprovalInboxItem, ApprovalInboxStatus, ApprovalInboxType } from '../approvals.type'

const PAGE_SIZE = 20

const INBOX_TYPE_LABELS: Record<ApprovalInboxType, string> = {
  BUYBACK: 'Thu mua',
  DAMAGE_PENALTY: 'Phạt hư hỏng',
  INVENTORY_ADJUSTMENT: 'Điều chỉnh kho',
  REVERSAL: 'Đảo / xuất hủy',
  CASH_VARIANCE: 'Chênh lệch két',
  CASH_ADJUSTMENT: 'Điều chỉnh két',
  HR_REQUEST: 'Đơn từ',
}

const STATUS_META: Record<string, { label: string; className: string }> = {
  PENDING: { label: 'Chờ duyệt', className: 'bg-amber-100 text-amber-800' },
  APPROVED: { label: 'Đã duyệt', className: 'bg-emerald-100 text-emerald-800' },
  REJECTED: { label: 'Từ chối', className: 'bg-rose-100 text-rose-800' },
  CANCELLED: { label: 'Đã hủy', className: 'bg-slate-100 text-slate-700' },
}

const STATUS_OPTIONS: { value: ApprovalInboxStatus; label: string }[] = [
  { value: 'PENDING', label: 'Chờ duyệt' },
  { value: 'APPROVED', label: 'Đã duyệt' },
  { value: 'REJECTED', label: 'Từ chối' },
  { value: 'ALL', label: 'Tất cả trạng thái' },
]

const money = (amount: number) => `${new Intl.NumberFormat('vi-VN').format(amount)}đ`
const dateTime = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

type BulkResult = { ok: number; failed: { code: string; message: string }[] }

/**
 * Admin "Việc cần duyệt" (spec A2.6/A2.7): every request kind in one list. The status filter keeps decided
 * requests reviewable; low-risk kinds (HR requests, inventory adjustments) can be approved together.
 */
export function ApprovalsInboxTable({ onOpen }: { onOpen: (item: ApprovalInboxItem) => void }) {
  const queryClient = useQueryClient()
  const [type, setType] = useState<ApprovalInboxType | ''>('')
  const [status, setStatus] = useState<ApprovalInboxStatus>('PENDING')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<ReadonlyMap<string, ApprovalInboxItem>>(new Map())
  const [isConfirmOpen, setIsConfirmOpen] = useState(false)
  const [note, setNote] = useState('Duyệt hàng loạt')
  const [isBulkRunning, setIsBulkRunning] = useState(false)
  const [bulkResult, setBulkResult] = useState<BulkResult | null>(null)

  const query = useApprovalsInboxQuery({ type: type || undefined, status, page, pageSize: PAGE_SIZE })
  const items = query.data?.items ?? []
  const totalPages = Math.max(1, query.data?.totalPages ?? 1)
  const selectable = items.filter((item) => item.bulkApprovable)
  const allSelected = selectable.length > 0 && selectable.every((item) => selected.has(item.sourceId))

  const resetSelection = () => setSelected(new Map())
  const toggle = (item: ApprovalInboxItem) => setSelected((current) => {
    const next = new Map(current)
    if (next.has(item.sourceId)) next.delete(item.sourceId)
    else next.set(item.sourceId, item)
    return next
  })

  const runBulkApprove = async () => {
    const trimmed = note.trim()
    if (!trimmed) return
    setIsBulkRunning(true)
    const result: BulkResult = { ok: 0, failed: [] }
    // One at a time so each source applies its own rules and a failure does not stop the rest.
    for (const item of selected.values()) {
      try {
        if (item.type === 'HR_REQUEST') {
          await reviewHrRequest({ requestId: item.sourceId, decision: 'approved', note: trimmed })
        } else {
          await approvalsService.updateAdjustmentStatus(item.sourceId, { status: 'APPROVED', note: trimmed })
        }
        result.ok += 1
      } catch (error) {
        result.failed.push({ code: item.referenceCode, message: error instanceof Error ? error.message : 'Không duyệt được.' })
      }
    }
    setIsBulkRunning(false)
    setIsConfirmOpen(false)
    setBulkResult(result)
    resetSelection()
    void queryClient.invalidateQueries({ queryKey: approvalsQueryKeys.all })
    void queryClient.invalidateQueries({ queryKey: hrRequestKeys.all })
  }

  return (
    <section aria-label="Việc cần duyệt" className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
          <SelectBox
            label="Loại yêu cầu"
            value={type}
            searchable={false}
            options={[{ value: '', label: 'Tất cả loại' }, ...Object.entries(INBOX_TYPE_LABELS).map(([value, label]) => ({ value, label }))]}
            onChange={(value) => { setType(value as ApprovalInboxType | ''); setPage(1); resetSelection() }}
          />
          <SelectBox
            label="Trạng thái"
            value={status}
            searchable={false}
            options={STATUS_OPTIONS}
            onChange={(value) => { setStatus(value as ApprovalInboxStatus); setPage(1); resetSelection() }}
          />
        </div>
        <p className="text-xs text-slate-600">
          {query.isError ? '—' : <><strong className="text-slate-900">{query.data?.totalCount ?? 0}</strong> yêu cầu</>}
        </p>
      </div>

      {bulkResult && (
        <div
          className={cn('rounded-xl border px-3 py-2.5 text-xs', bulkResult.failed.length ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-800')}
          role="status"
        >
          <div className="flex items-center justify-between gap-2">
            <span>Đã duyệt {bulkResult.ok} mục{bulkResult.failed.length ? `, ${bulkResult.failed.length} mục không duyệt được` : ''}.</span>
            <Button type="button" size="xs" variant="secondary" onClick={() => setBulkResult(null)}>Đóng</Button>
          </div>
          {bulkResult.failed.length > 0 && (
            <ul className="mt-1 space-y-0.5">
              {bulkResult.failed.map((failure) => <li key={failure.code}><span className="font-mono font-semibold">{failure.code}</span>: {failure.message}</li>)}
            </ul>
          )}
        </div>
      )}

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
          <span>Đã chọn {selected.size} mục</span>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={resetSelection}>Bỏ chọn</Button>
            <Button type="button" size="sm" variant="primary" onClick={() => setIsConfirmOpen(true)}>Duyệt {selected.size} mục</Button>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left font-semibold text-slate-600">
              <tr>
                <th className="w-10 px-3 py-3" scope="col">
                  <input
                    type="checkbox"
                    aria-label="Chọn tất cả mục duyệt được hàng loạt"
                    className="size-4 accent-indigo-600"
                    checked={allSelected}
                    disabled={selectable.length === 0}
                    onChange={() => setSelected(allSelected ? new Map() : new Map(selectable.map((item) => [item.sourceId, item])))}
                  />
                </th>
                <th className="px-3 py-3" scope="col">Loại</th>
                <th className="px-3 py-3" scope="col">Yêu cầu</th>
                <th className="px-3 py-3 text-right" scope="col">Số tiền</th>
                <th className="px-3 py-3" scope="col">Người gửi</th>
                <th className="px-3 py-3" scope="col">Gửi lúc</th>
                <th className="px-3 py-3" scope="col">Trạng thái</th>
                <th className="px-3 py-3 text-right" scope="col"><span className="sr-only">Thao tác</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {query.isPending ? (
                <tr><td colSpan={8} className="px-4 py-12 text-center text-slate-500" role="status">Đang tải…</td></tr>
              ) : query.isError ? (
                <tr><td colSpan={8} className="px-4 py-12 text-center text-rose-700" role="alert">
                  Không tải được danh sách. <button type="button" className="underline" onClick={() => void query.refetch()}>Thử lại</button>
                </td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-12 text-center text-slate-500">
                  {status === 'PENDING' ? 'Không còn việc nào chờ duyệt.' : 'Không có yêu cầu nào khớp bộ lọc.'}
                </td></tr>
              ) : items.map((item) => {
                const meta = STATUS_META[item.status] ?? STATUS_META.CANCELLED
                return (
                  <tr key={`${item.type}-${item.sourceId}`} className="hover:bg-slate-50">
                    <td className="px-3 py-3">
                      {item.bulkApprovable && (
                        <input
                          type="checkbox"
                          aria-label={`Chọn ${item.referenceCode}`}
                          className="size-4 accent-indigo-600"
                          checked={selected.has(item.sourceId)}
                          onChange={() => toggle(item)}
                        />
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-medium text-slate-700">{INBOX_TYPE_LABELS[item.type as ApprovalInboxType] ?? item.type}</td>
                    <td className="px-3 py-3">
                      <div className="break-all font-mono font-semibold text-slate-900">{item.referenceCode}</div>
                      <div className="text-slate-600">{item.title}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-800">{item.amount == null ? '—' : money(item.amount)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-700">{item.requestedByName ?? '—'}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-600">{dateTime.format(new Date(item.requestedAt))}</td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold', meta.className)}>{meta.label}</span>
                      {item.decidedByName && <div className="mt-0.5 text-[11px] text-slate-500">{item.decidedByName}{item.decidedAt ? `, ${dateTime.format(new Date(item.decidedAt))}` : ''}</div>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      <Button type="button" size="sm" variant={item.status === 'PENDING' ? 'primary' : 'outline'} onClick={() => onOpen(item)}>
                        {item.status === 'PENDING' ? 'Xem & duyệt' : 'Xem'}
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            <span>Trang {page}/{totalPages}</span>
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => { setPage(page - 1); resetSelection() }}>Trước</Button>
              <Button type="button" size="sm" variant="outline" disabled={page >= totalPages} onClick={() => { setPage(page + 1); resetSelection() }}>Sau</Button>
            </div>
          </div>
        )}
      </div>

      {isConfirmOpen && (
        <ConfirmationDialog
          title={`Duyệt ${selected.size} mục`}
          message="Chỉ áp dụng cho đơn từ và điều chỉnh kho. Mục nào lỗi sẽ được báo lại."
          onClose={() => { if (!isBulkRunning) setIsConfirmOpen(false) }}
          actions={
            <div className="space-y-3">
              <TextField label="Ghi chú duyệt *" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" disabled={isBulkRunning} onClick={() => setIsConfirmOpen(false)}>Đóng</Button>
                <Button type="button" variant="primary" loading={isBulkRunning} disabled={!note.trim()} onClick={() => void runBulkApprove()}>
                  Duyệt {selected.size} mục
                </Button>
              </div>
            </div>
          }
        />
      )}
    </section>
  )
}
