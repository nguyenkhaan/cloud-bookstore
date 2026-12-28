import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, SelectBox, TextField } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { usePaymentsListQuery, useRequestPaymentReversalMutation } from '../pos-payment.hook'
import type { PaymentSummaryItem } from '../pos-payment.service'

const typeLabels: Record<PaymentSummaryItem['paymentType'], string> = {
  SALE: 'Bán sách',
  RENTAL_DEPOSIT: 'Thu cọc thuê',
  RETURN_CHARGE: 'Thu thêm khi trả',
  DEPOSIT_REFUND: 'Hoàn tiền cọc',
  BUYBACK: 'Thu mua sách cũ',
  PAYROLL: 'Chi trả lương',
}

const statusLabels: Record<PaymentSummaryItem['status'], string> = {
  SUCCEEDED: 'Thành công',
  PENDING: 'Đang chờ',
  EXPIRED: 'Hết hạn',
  CANCELLED: 'Đã hủy',
}

const statusBadges: Record<PaymentSummaryItem['status'], string> = {
  SUCCEEDED: 'bg-emerald-100 text-emerald-800',
  PENDING: 'bg-amber-100 text-amber-800',
  EXPIRED: 'bg-slate-100 text-slate-600',
  CANCELLED: 'bg-rose-100 text-rose-700',
}

function formatVnd(amount: number): string {
  return `${amount.toLocaleString('vi-VN')} đ`
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function PaymentReversalForm({
  payment,
  onSuccess,
}: {
  payment: PaymentSummaryItem
  onSuccess: () => void
}) {
  const [reason, setReason] = useState('')
  const mutation = useRequestPaymentReversalMutation()

  const handleSubmit = async () => {
    if (!reason.trim() || mutation.isPending) return
    try {
      await mutation.mutateAsync({ id: payment.id, reason: reason.trim() })
      setReason('')
      notify.success(`Đã gửi yêu cầu đảo giao dịch ${payment.paymentNo} tới hàng chờ phê duyệt Admin.`)
      onSuccess()
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể gửi yêu cầu đảo giao dịch.')
    }
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
      <div className="text-xs font-semibold text-amber-900">
        Đảo giao dịch thanh toán (ghi bút toán ngược khi Admin duyệt)
      </div>
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-800">
        Lý do đảo giao dịch *
        <textarea
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          rows={2}
          maxLength={500}
          placeholder="Nhập lý do thu/chi nhầm hoặc cần điều chỉnh thanh toán..."
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={!reason.trim() || mutation.isPending}
          loading={mutation.isPending}
          onClick={() => void handleSubmit()}
        >
          Gửi duyệt đảo thanh toán
        </Button>
      </div>
    </div>
  )
}

/** `variant="page"` renders inline on the history page (PDR-012 §5); the drawer form stays available. */
export function PosPaymentHistoryDrawer({ open = true, onClose, variant = 'drawer' }: { open?: boolean; onClose?: () => void; variant?: 'drawer' | 'page' }) {
  const isPage = variant === 'page'
  const isOpen = isPage || open
  const [search, setSearch] = useState('')
  const [direction, setDirection] = useState<'ALL' | 'IN' | 'OUT'>('ALL')
  const [method, setMethod] = useState<'ALL' | 'CASH' | 'BANK_TRANSFER'>('ALL')
  const [page, setPage] = useState(1)
  const [reversingId, setReversingId] = useState<string | null>(null)

  const dialogRef = useRef<HTMLElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const close = useEffectEvent(() => onClose?.())

  const paymentsQuery = usePaymentsListQuery(
    {
      search: search.trim() || undefined,
      direction: direction === 'ALL' ? undefined : direction,
      method: method === 'ALL' ? undefined : method,
      page,
      pageSize: 15,
    },
    isOpen,
  )

  const totalCount = paymentsQuery.data?.totalCount ?? 0
  const pageSize = paymentsQuery.data?.pageSize ?? 15
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (isPage || !open || !dialog) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeButtonRef.current?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [isPage, open])

  const panel = (
    <>
        <header className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="pos-payment-history-title" className="text-lg font-bold text-slate-900">
              Tra cứu giao dịch thanh toán
            </h2>
            <p className="text-xs text-slate-500">
              Các khoản thu, chi tiền mặt và PayOS. Gửi đảo giao dịch khi cần sửa.
            </p>
          </div>
          {!isPage && (
          <Button ref={closeButtonRef} type="button" variant="secondary" onClick={() => onClose?.()}>
            Đóng
          </Button>
          )}
        </header>

        <div className="grid shrink-0 grid-cols-1 gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <TextField
              label="Tìm kiếm"
              placeholder="Mã giao dịch (PAY-...) hoặc mã tham chiếu NH..."
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
            />
          </div>
          <SelectBox<'ALL' | 'IN' | 'OUT'>
            label="Chiều tiền"
            value={direction}
            onChange={(next) => {
              setDirection(next)
              setPage(1)
            }}
            options={[
              { value: 'ALL', label: 'Tất cả' },
              { value: 'IN', label: 'Thu vào (IN)' },
              { value: 'OUT', label: 'Chi ra (OUT)' },
            ]}
            searchable={false}
          />
          <SelectBox<'ALL' | 'CASH' | 'BANK_TRANSFER'>
            label="Phương thức"
            value={method}
            onChange={(next) => {
              setMethod(next)
              setPage(1)
            }}
            options={[
              { value: 'ALL', label: 'Tất cả' },
              { value: 'CASH', label: 'Tiền mặt' },
              { value: 'BANK_TRANSFER', label: 'PayOS / CK' },
            ]}
            searchable={false}
          />
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
          {paymentsQuery.isPending && <p role="status" className="text-sm text-slate-500">Đang tải danh sách giao dịch…</p>}
          {paymentsQuery.isError && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              Không thể tải danh sách giao dịch thanh toán.
            </p>
          )}
          {!paymentsQuery.isPending && !paymentsQuery.isError && (paymentsQuery.data?.items.length ?? 0) === 0 && (
            <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">
              Không có giao dịch thanh toán phù hợp bộ lọc.
            </div>
          )}

          {paymentsQuery.data?.items.map((payment) => {
            const canRequestReversal = payment.status === 'SUCCEEDED' && !payment.isReversed
            return (
              <article
                key={payment.id}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-slate-900">{payment.paymentNo}</span>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${payment.direction === 'IN' ? 'bg-indigo-100 text-indigo-800' : 'bg-orange-100 text-orange-800'}`}>
                        {payment.direction === 'IN' ? 'Thu (IN)' : 'Chi (OUT)'}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${statusBadges[payment.status]}`}>
                        {statusLabels[payment.status]}
                      </span>
                      {payment.isReversed && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                          Đã đảo giao dịch
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      Loại: <strong>{typeLabels[payment.paymentType]}</strong> · Phương thức:{' '}
                      <strong>{payment.method === 'CASH' ? 'Tiền mặt' : 'Chuyển khoản PayOS'}</strong>
                      {payment.bankReference ? ` · Ref: ${payment.bankReference}` : ''}
                    </div>
                    <div className="text-xs text-slate-500">
                      Nhân viên: {payment.createdByName ?? '—'} · Thời điểm: {formatDateTime(payment.paidAt ?? payment.createdAt)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className={`text-base font-bold ${payment.direction === 'IN' ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {payment.direction === 'IN' ? '+' : '-'}{formatVnd(payment.amount)}
                    </div>
                  </div>
                </div>

                {canRequestReversal && (
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => setReversingId(reversingId === payment.id ? null : payment.id)}
                    >
                      {reversingId === payment.id ? 'Đóng form đảo' : 'Yêu cầu đảo thanh toán'}
                    </Button>
                  </div>
                )}

                {reversingId === payment.id && (
                  <PaymentReversalForm
                    payment={payment}
                    onSuccess={() => setReversingId(null)}
                  />
                )}
              </article>
            )
          })}
        </div>

        <footer className="flex shrink-0 items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
          <span>
            Tổng {totalCount} giao dịch · Trang {page}/{totalPages}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={page <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              Trang trước
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={page >= totalPages}
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
            >
              Trang sau
            </Button>
          </div>
        </footer>
    </>
  )

  if (isPage) {
    return (
      <section aria-labelledby="pos-payment-history-title" className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {panel}
      </section>
    )
  }

  if (!open) return null

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <aside
        ref={dialogRef}
        tabIndex={-1}
        className="fixed inset-y-0 right-0 flex h-full w-full max-w-3xl flex-col bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pos-payment-history-title"
      >
        {panel}
      </aside>
    </div>,
    document.body,
  )
}
