import { useEffect, useState } from 'react'
import { CheckCircle2, Clock3, CreditCard, WalletCards } from 'lucide-react'
import { Badge, Button, Card, TextField } from '@/components/common'
import type { PaymentMethod, PaymentStatus } from '../pos-transaction.type'
import { formatVnd, paymentStatusLabel } from '../pos-transaction.utils'
import type { PaymentDetail } from '../pos-payment.service'
import { getPayOsDisplay, payOsReturnNotice, sourceMismatchMessage, type SalePaymentSource } from '../pos-payment-display'
import { customerDisplayUrl, publishPaymentSelection } from '../pos-display-channel'

interface PosPaymentPanelProps {
  total: number
  method: PaymentMethod
  status: PaymentStatus
  cashReceived?: number
  bankReference?: string
  loading?: boolean
  isSubmitting?: boolean
  title?: string
  subtitle?: string
  actionLabel?: string
  disabled?: boolean
  disabledReason?: string
  onCashReceivedChange?: (value: number) => void
  onBankReferenceChange?: (value: string) => void
  onMethodChange: (method: PaymentMethod) => void
  onComplete: () => void
  payment?: PaymentDetail
  currentSale?: SalePaymentSource
  staleLinkNotice?: boolean
  onCreatePayOsLink?: (forceRegenerate?: boolean) => void
  onSyncPayOsPayment?: () => void
  isSyncingPayOs?: boolean
  returnState?: 'return' | 'cancel' | null
}

export function PosPaymentPanel({
  total,
  method,
  status,
  cashReceived = 0,
  bankReference = '',
  loading = false,
  isSubmitting = false,
  title = 'Thanh toán',
  subtitle,
  actionLabel = 'Xác nhận thanh toán',
  disabled = false,
  disabledReason,
  onCashReceivedChange,
  onBankReferenceChange,
  onMethodChange,
  onComplete,
  payment,
  currentSale,
  staleLinkNotice = false,
  onCreatePayOsLink,
  onSyncPayOsPayment,
  isSyncingPayOs = false,
  returnState,
}: PosPaymentPanelProps) {
  const busy = loading || isSubmitting
  const change = Math.max(0, cashReceived - total)
  const isSuccess = method === 'payos' && payment ? payment.status === 'SUCCEEDED' : status === 'success'
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])
  const { checkoutUrl, expired, secondsLeft, statusLabel, canCreateLink, sourceMismatch } = getPayOsDisplay(payment, now, currentSale)
  const showCartChange = staleLinkNotice || sourceMismatch
  const radioClass = (option: PaymentMethod) => `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${method === option ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'}`

  return (
    <Card title={title} subtitle={subtitle} className="h-fit" bodyClassName="space-y-4">
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-indigo-50 p-1" role="radiogroup" aria-label="Phương thức thanh toán">
        <button type="button" role="radio" aria-checked={method === 'cash'} disabled={busy || isSuccess} className={radioClass('cash')} onClick={() => onMethodChange('cash')}>
          <WalletCards aria-hidden="true" className="size-4" /> Tiền mặt
        </button>
        <button data-testid="payment-method-payos" type="button" role="radio" aria-checked={method === 'payos'} disabled={busy || isSuccess} className={radioClass('payos')} onClick={() => onMethodChange('payos')}>
          <CreditCard aria-hidden="true" className="size-4" /> PayOS
        </button>
      </div>

      <div className="rounded-2xl bg-indigo-50 px-4 py-3">
        <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-500">Tổng cần thanh toán</div>
        <div className="mt-1 text-2xl font-bold tracking-tight text-indigo-600">{formatVnd(total)}</div>
      </div>

      {method === 'cash' ? (
        <div className="space-y-3 text-xs">
          {onCashReceivedChange && !isSuccess ? (
            <div className="space-y-2">
              <TextField
                label="Tiền khách đưa (VNĐ)"
                type="number"
                min={0}
                step={1000}
                value={cashReceived > 0 ? String(cashReceived) : ''}
                placeholder={total > 0 ? String(total) : 'Nhập số tiền khách đưa…'}
                disabled={busy}
                onChange={(event) => {
                  const parsed = Number(event.target.value)
                  onCashReceivedChange(Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0)
                }}
                variant="outlined"
              />
              {total > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {[total, 100_000, 200_000, 500_000]
                    .filter((preset, idx, arr) => preset >= total && arr.indexOf(preset) === idx)
                    .map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={busy}
                        onClick={() => onCashReceivedChange(preset)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-60"
                      >
                        {preset === total ? 'Đủ tiền' : formatVnd(preset)}
                      </button>
                    ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 text-slate-500">
              <span>Tiền khách đưa</span>
              <strong className="text-slate-800">{formatVnd(cashReceived)}</strong>
            </div>
          )}
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2 text-slate-500">
            <span>Tiền thối lại</span>
            <strong className="text-emerald-600">{formatVnd(change)}</strong>
          </div>
        </div>
      ) : (
        <div className="space-y-3 text-center">
          {returnState && <div data-testid="payos-return-notice" role="status" className="rounded-xl bg-indigo-50 p-3 text-sm text-indigo-800">{payOsReturnNotice(returnState)}</div>}
          {showCartChange && <div data-testid="payos-source-mismatch-alert" role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">{sourceMismatchMessage}</div>}
          {checkoutUrl && !showCartChange && <a data-testid="payos-checkout-link" href={checkoutUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">Mở trang thanh toán PayOS</a>}
          {payment && <div data-testid="payment-status-badge" role="status" className="text-xs font-semibold text-indigo-700">{statusLabel}</div>}
          {!isSuccess && !showCartChange && secondsLeft !== null && <p className="text-xs text-slate-500">Thời gian còn lại {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}</p>}
          {payment?.status === 'SUCCEEDED' && payment.bankReference && <p className="text-xs text-slate-600">Mã giao dịch ngân hàng: {payment.bankReference}</p>}
          {!isSuccess && onCreatePayOsLink && canCreateLink && (expired && !showCartChange
            ? <Button type="button" data-testid="regenerate-payos-link-btn" fullWidth disabled={disabled || busy} loading={busy} className="min-h-11 min-w-11" onClick={() => onCreatePayOsLink(true)}>Tạo lại link PayOS</Button>
            : <Button type="button" data-testid="create-payos-link-btn" fullWidth disabled={disabled || busy} loading={busy} className="min-h-11 min-w-11" onClick={() => onCreatePayOsLink()}>Tạo link PayOS</Button>)}
          {!isSuccess && payment?.status === 'PENDING' && checkoutUrl && !showCartChange && onSyncPayOsPayment && (
            <Button type="button" data-testid="sync-payos-payment-btn" size="sm" variant="secondary" fullWidth disabled={isSyncingPayOs} loading={isSyncingPayOs} onClick={onSyncPayOsPayment}>
              Kiểm tra thanh toán PayOS
            </Button>
          )}
          {payment && <a data-testid="open-customer-display-link" className="inline-flex min-h-11 min-w-11 items-center justify-center text-sm font-semibold text-indigo-700 underline" href={customerDisplayUrl(payment.id)} target="_blank" rel="noopener noreferrer" onClick={() => publishPaymentSelection(payment.id)}>Màn hình khách hàng</a>}
          {!onCreatePayOsLink && onBankReferenceChange && (
            <div className="text-left">
              <TextField
                label="Mã tham chiếu chuyển khoản (tùy chọn)"
                value={bankReference}
                disabled={busy || isSuccess}
                onChange={(event) => onBankReferenceChange(event.target.value)}
                placeholder="VD: VCB-20261219-001"
                variant="outlined"
              />
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <Badge variant={isSuccess ? 'success' : payment?.status === 'PENDING' || status === 'pending' ? 'info' : status === 'error' ? 'danger' : 'neutral'} dot>
          {isSuccess ? 'Đã thanh toán' : method === 'payos' && payment ? statusLabel : paymentStatusLabel[status]}
        </Badge>
        {(method === 'cash' || !onCreatePayOsLink) && status !== 'pending' && !isSuccess && (
          <Button
            type="button"
            size="sm"
            disabled={disabled || busy}
            loading={busy}
            onClick={onComplete}
            icon={<CheckCircle2 aria-hidden="true" className="size-4" />}
          >
            {busy ? 'Đang xử lý…' : actionLabel}
          </Button>
        )}
        {status === 'pending' && (
          <span className="inline-flex items-center gap-1.5 text-xs text-indigo-600">
            <Clock3 aria-hidden="true" className="size-3.5" /> Đang chờ
          </span>
        )}
      </div>
      {disabled && disabledReason && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800" role="alert">
          {disabledReason}
        </div>
      )}
    </Card>
  )
}
