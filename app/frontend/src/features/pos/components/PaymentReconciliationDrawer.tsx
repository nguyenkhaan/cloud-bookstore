import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, SelectBox, TextField } from '@/components/common'
import { usePaymentReconciliationsQuery, useResolvePaymentReconciliationMutation } from '../pos-payment.hook'

const mismatchLabels: Record<string, string> = {
  REFERENCE_NOT_FOUND: 'Không tìm thấy nội dung chuyển khoản',
  ACCOUNT_MISMATCH: 'Sai tài khoản nhận tiền',
  UNDERPAID: 'Chuyển thiếu tiền',
  OVERPAID: 'Chuyển thừa tiền',
  EXPIRED_LATE: 'Chuyển tiền sau khi mã QR hết hạn',
  INVALID_PAYMENT_STATE: 'Trạng thái giao dịch không hợp lệ',
  ALREADY_SETTLED: 'Giao dịch đã được thanh toán',
}
const statusLabels: Record<string, string> = {
  PENDING: 'Chờ đối soát',
  RESOLVED: 'Đã xử lý',
  IGNORED: 'Đã bỏ qua',
}

export function PaymentReconciliationDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [action, setAction] = useState<'APPROVE_AND_SETTLE' | 'MARK_RESOLVED' | 'IGNORE'>('MARK_RESOLVED')
  const [targetPaymentId, setTargetPaymentId] = useState('')
  const dialogRef = useRef<HTMLElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const close = useEffectEvent(onClose)
  const queue = usePaymentReconciliationsQuery(open)
  const resolve = useResolvePaymentReconciliationMutation()

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!open || !dialog) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeButtonRef.current?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
        return
      }
      if (event.key !== 'Tab') return
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]'))
        .filter((element) => element.tabIndex >= 0 && !element.matches(':disabled, [inert], [aria-hidden="true"]') && element.getClientRects().length > 0)
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (!first) {
        event.preventDefault()
        dialog.focus()
      } else if (!dialog.contains(document.activeElement) || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [open])

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <aside ref={dialogRef} tabIndex={-1} className="fixed inset-y-0 right-0 flex h-full w-full max-w-xl flex-col bg-white shadow-xl" role="dialog" aria-modal="true" aria-labelledby="payment-reconciliation-title">
        <header className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 id="payment-reconciliation-title" className="text-lg font-bold text-slate-900">Đối soát VietQR</h2>
          <Button ref={closeButtonRef} type="button" variant="secondary" onClick={onClose}>Đóng</Button>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
          {queue.isPending && <p role="status">Đang tải sự kiện đối soát…</p>}
          {queue.isError && <p role="alert">Không thể tải hàng đợi đối soát.</p>}
          {queue.data?.map((item) => (
            <article key={item.eventId} className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><strong>{mismatchLabels[item.mismatchReason ?? ''] ?? item.mismatchReason ?? 'Sự kiện cần đối soát'}</strong><span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">{statusLabels[item.status ?? ''] ?? item.status}</span></div>
              <dl className="grid grid-cols-2 gap-2 text-xs"><dt>Mã sự kiện</dt><dd className="break-all">{item.externalEventId}</dd><dt>Số tiền</dt><dd>{item.amount.toLocaleString('vi-VN')} ₫</dd><dt>Nội dung</dt><dd>{item.bankReference ?? '-'}</dd><dt>Giao dịch</dt><dd className="break-all">{item.paymentNo ?? item.paymentId ?? 'Không tìm thấy'}</dd></dl>
              {item.status === 'PENDING' && <div className="space-y-3 border-t border-amber-200 pt-3">
                <SelectBox<typeof action> label="Hướng xử lý" value={action} onChange={setAction} options={[{ value: 'APPROVE_AND_SETTLE', label: 'Duyệt và tất toán' }, { value: 'MARK_RESOLVED', label: 'Đánh dấu đã xử lý' }, { value: 'IGNORE', label: 'Bỏ qua' }]} searchable={false} />
                <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">Lý do bắt buộc<textarea className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200" rows={3} maxLength={500} required value={reason} onChange={(event) => setReason(event.target.value)} /></label>
                {action === 'APPROVE_AND_SETTLE' && !item.paymentId && <TextField label="ID giao dịch cần tất toán" value={targetPaymentId} onChange={(event) => setTargetPaymentId(event.target.value)} />}
                {resolve.isError && <p role="alert">Không thể xử lý sự kiện này.</p>}
                <Button type="button" variant="primary" data-testid="resolve-reconciliation-submit" disabled={!reason.trim() || resolve.isPending || (action === 'APPROVE_AND_SETTLE' && !item.paymentId && !targetPaymentId.trim())} onClick={() => resolve.mutate({ eventId: item.eventId, action, reason: reason.trim(), targetPaymentId: item.paymentId ?? (targetPaymentId.trim() || undefined) }, { onSuccess: () => { setReason(''); setTargetPaymentId('') } })}>Xác nhận đối soát</Button>
              </div>}
            </article>
          ))}
          {queue.data?.length === 0 && <p className="text-sm text-slate-500">Chưa có sự kiện cần đối soát.</p>}
        </div>
      </aside>
    </div>, document.body,
  )
}
