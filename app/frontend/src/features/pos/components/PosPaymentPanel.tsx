import { generateVietQrSvg } from '../vietqr-svg'
import { useEffect, useState } from 'react'
import { CheckCircle2, Clock3, CreditCard, WalletCards } from 'lucide-react'
import { Badge, Button, Card, TextField } from '@/components/common'
import type { PaymentMethod, PaymentStatus } from '../pos-transaction.type'
import { formatVnd, paymentStatusLabel } from '../pos-transaction.utils'
import type { PaymentDetail } from '../pos-payment.service'
import { getVietQrDisplay, sourceMismatchMessage, type SalePaymentSource } from '../pos-payment-display'
import { publishPaymentSelection } from '../pos-display-channel'

interface PosPaymentPanelProps {
  total: number
  method: PaymentMethod
  status: PaymentStatus
  cashReceived?: number
  onCashReceivedChange?: (value: number) => void
  loading?: boolean
  title?: string
  subtitle?: string
  actionLabel?: string
  disabled?: boolean
  disabledReason?: string
  onMethodChange: (method: PaymentMethod) => void
  onComplete: () => void
  payment?: PaymentDetail
  currentSale?: SalePaymentSource
  onGenerateVietQr?: (forceRegenerate?: boolean) => void
}

export function PosPaymentPanel({ total, method, status, cashReceived = 0, onCashReceivedChange, loading = false, title = 'Thanh toán', subtitle, actionLabel = 'Xác nhận thanh toán', disabled = false, disabledReason, onMethodChange, onComplete, payment, currentSale, onGenerateVietQr }: PosPaymentPanelProps) {
  const change = Math.max(0, cashReceived - total)
  const isSuccess = payment?.status === 'SUCCEEDED' || status === 'success'
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])
  const { payload, expired, secondsLeft, statusLabel, canGenerate, sourceMismatch } = getVietQrDisplay(payment, now, currentSale)
  const qrExpired = expired && !sourceMismatch
  const qrSvg = payload && !isSuccess && method === 'vietqr' ? generateVietQrSvg(payload) : null

  return (
    <Card title={title} subtitle={subtitle} className="h-fit" bodyClassName="space-y-4">
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-indigo-50 p-1" role="radiogroup" aria-label="Phương thức thanh toán">
        {(['cash', 'vietqr'] as const).map((option) => {
          const active = method === option
          return (
            <button
              key={option}
              data-testid={option === 'vietqr' ? 'payment-method-vietqr' : undefined}
              type="button"
              role="radio"
              aria-checked={active}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${active ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'}`}
              onClick={() => onMethodChange(option)}
            >
              {option === 'cash' ? <WalletCards aria-hidden="true" className="size-4" /> : <CreditCard aria-hidden="true" className="size-4" />}
              {option === 'cash' ? 'Tiền mặt' : 'VietQR'}
            </button>
          )
        })}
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
                label="Tiền khách đưa (đ)"
                type="number"
                min={0}
                step={1000}
                value={cashReceived > 0 ? String(cashReceived) : ''}
                placeholder="Nhập số tiền khách đưa…"
                onChange={(event) => {
                  const parsed = Number(event.target.value)
                  onCashReceivedChange(Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0)
                }}
              />
              {total > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {[total, 100_000, 200_000, 500_000]
                    .filter((preset, idx, arr) => preset >= total && arr.indexOf(preset) === idx)
                    .map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => onCashReceivedChange(preset)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                      >
                        {preset === total ? 'Đủ tiền' : formatVnd(preset)}
                      </button>
                    ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 text-slate-500"><span>Tiền khách đưa</span><strong className="text-slate-800">{formatVnd(cashReceived)}</strong></div>
          )}
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2 text-slate-500"><span>Tiền thối lại</span><strong className="text-emerald-600">{formatVnd(change)}</strong></div>
        </div>
      ) : (
        <div className="space-y-3 text-center">
          {qrSvg && <><p className="text-sm font-semibold text-slate-700">Quét mã để thanh toán</p><svg data-testid="vietqr-svg" role="img" aria-label="Mã QR thanh toán VietQR" viewBox={`0 0 ${qrSvg.size} ${qrSvg.size}`} className="mx-auto size-48 max-w-full rounded-xl border border-slate-200 bg-white" shapeRendering="crispEdges"><rect width="100%" height="100%" fill="white" /><path d={qrSvg.path} fill="black" /></svg></>}
          {qrSvg && payment && <dl className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-left text-xs"><dt className="text-slate-500">Ngân hàng</dt><dd className="font-semibold">{payment.bankName}</dd><dt className="text-slate-500">Số tài khoản</dt><dd className="font-mono font-semibold">{payment.accountNo}</dd><dt className="text-slate-500">Chủ tài khoản</dt><dd className="font-semibold">{payment.accountHolder}</dd><dt className="text-slate-500">Nội dung</dt><dd className="font-mono font-semibold">{payment.qrReference}</dd></dl>}
          {payment && <div data-testid="payment-status-badge" role="status" className={`text-xs font-semibold ${sourceMismatch && !isSuccess ? 'text-amber-800' : 'text-indigo-700'}`}>{isSuccess ? 'Đã thanh toán' : sourceMismatch ? sourceMismatchMessage : statusLabel}</div>}
          {!isSuccess && secondsLeft !== null && <p className="text-xs text-slate-500">Thời gian còn lại {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}</p>}
          {isSuccess && payment?.bankReference && <p className="text-xs text-slate-600">Mã giao dịch ngân hàng: {payment.bankReference}</p>}
          {!isSuccess && onGenerateVietQr && canGenerate && <Button type="button" data-testid={qrExpired ? 'regenerate-vietqr-btn' : 'generate-vietqr-btn'} fullWidth disabled={disabled || loading} loading={loading} onClick={() => onGenerateVietQr(qrExpired)}>{qrExpired ? 'Tạo lại mã QR' : 'Tạo mã VietQR'}</Button>}
          {payment && <a data-testid="open-customer-display-link" className="inline-flex min-h-11 items-center text-sm font-semibold text-indigo-700 underline" href={`/pos/customer-display?paymentId=${encodeURIComponent(payment.id)}`} target="_blank" rel="noreferrer" onClick={() => publishPaymentSelection(payment.id)}>Màn hình khách hàng</a>}
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <Badge variant={isSuccess ? 'success' : payment?.status === 'PENDING' || status === 'pending' ? 'info' : status === 'error' ? 'danger' : 'neutral'} dot>
          {isSuccess ? 'Đã thanh toán' : method === 'vietqr' && payment ? statusLabel : paymentStatusLabel[status]}
        </Badge>
        {method === 'cash' && status !== 'pending' && !isSuccess && (
          <Button type="button" size="sm" disabled={disabled || loading} loading={loading} onClick={onComplete} icon={<CheckCircle2 aria-hidden="true" className="size-4" />}>
            {actionLabel}
          </Button>
        )}
        {status === 'pending' && <span className="inline-flex items-center gap-1.5 text-xs text-indigo-600"><Clock3 aria-hidden="true" className="size-3.5" /> Đang chờ</span>}
      </div>
      {disabled && disabledReason && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800" role="alert">{disabledReason}</div>}
    </Card>
  )
}
