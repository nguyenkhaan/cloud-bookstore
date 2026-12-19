import { generateVietQrSvg } from '../vietqr-svg'
import { useEffect, useState } from 'react'
import { CheckCircle2, Clock3, QrCode } from 'lucide-react'
import { Logo } from '@/components/common/Logo'
import { usePaymentDetailQuery } from '../pos-payment.hook'
import { POS_DISPLAY_CHANNEL } from '../pos-display-channel'
import { formatVnd } from '../pos-transaction.utils'

export default function PosCustomerDisplayPage() {
  const [paymentId, setPaymentId] = useState(() => new URLSearchParams(window.location.search).get('paymentId'))
  const paymentQuery = usePaymentDetailQuery(paymentId)
  const payment = paymentQuery.data
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return undefined
    const channel = new BroadcastChannel(POS_DISPLAY_CHANNEL)
    channel.onmessage = (event: MessageEvent<{ type?: string; paymentId?: string }>) => {
      if (event.data?.type !== 'POS_PAYMENT_SELECTED' || typeof event.data.paymentId !== 'string') return
      setPaymentId(event.data.paymentId)
      window.history.replaceState(null, '', `?paymentId=${encodeURIComponent(event.data.paymentId)}`)
    }
    return () => channel.close()
  }, [])

  const expiryTime = payment?.qrExpiresAt ? new Date(payment.qrExpiresAt).getTime() : null
  const secondsLeft = expiryTime === null ? null : Math.max(0, Math.floor((expiryTime - now) / 1000))
  const statusText = payment?.status === 'SUCCEEDED'
    ? 'Đã thanh toán'
    : payment?.hasReconciliationIssue
      ? 'Cần đối soát'
      : payment?.status === 'EXPIRED' || secondsLeft === 0
        ? 'Mã QR đã hết hạn'
        : 'Chờ thanh toán'

  const qrSvg = payment?.qrPayload ? generateVietQrSvg(payment?.qrPayload) : null

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-5 text-slate-800 sm:px-8 sm:py-8 lg:px-10">
      <div className="mx-auto max-w-7xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-4"><Logo size="md" /><div className="text-right text-[11px] text-slate-500"><div className="font-semibold text-indigo-700">Màn hình khách hàng</div><div>Thanh toán VietQR</div></div></header>
        {!paymentId && <section className="rounded-3xl bg-white p-10 text-center shadow-2xs"><h1 className="text-2xl font-bold text-slate-900">Chào mừng quý khách</h1><p className="mt-2 text-sm text-slate-500">Màn hình thanh toán sẽ hiển thị tại đây.</p></section>}
        {paymentQuery.isPending && paymentId && <section className="rounded-3xl bg-white p-8 text-center" role="status">Đang tải thông tin thanh toán…</section>}
        {paymentQuery.isError && <section className="rounded-3xl bg-white p-8 text-center" role="alert"><p>Không thể tải trạng thái thanh toán.</p><button className="mt-3 min-h-11 rounded-lg border px-4" type="button" onClick={() => void paymentQuery.refetch()}>Thử lại</button></section>}
        {payment && <div className="grid gap-5 lg:grid-cols-[1.35fr_0.9fr]">
          <section className="rounded-3xl bg-white p-6 shadow-2xs sm:p-8" aria-labelledby="customer-order-title">
            <h1 id="customer-order-title" className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Những cuốn sách bạn chọn</h1>
            <p className="mt-2 text-sm text-slate-500">{payment.sourceSummary?.lines.length ?? 0} cuốn sách · {payment.sourceSummary?.sourceCode ?? payment.paymentNo}</p>
            <div className="mt-6 divide-y divide-slate-100">{payment.sourceSummary?.lines.map((line) => <div key={line.id} className="flex items-center justify-between gap-4 py-4"><div className="min-w-0"><div className="font-semibold text-slate-800">{line.titleName}</div><div className="mt-1 text-xs text-slate-500">{line.copyBarcode}</div></div><strong className="shrink-0">{formatVnd(line.finalPrice)}</strong></div>)}</div>
            <dl className="mt-4 space-y-3 border-t border-slate-100 pt-5 text-sm"><div className="flex justify-between gap-3 text-slate-500"><dt>Tổng tiền hàng</dt><dd className="font-semibold text-slate-800">{formatVnd(payment.sourceSummary?.subtotal ?? payment.amount)}</dd></div><div className="flex justify-between gap-3 text-slate-500"><dt>Ưu đãi thành viên</dt><dd className="font-semibold text-emerald-600">- {formatVnd(payment.sourceSummary?.discountTotal ?? 0)}</dd></div><div className="flex justify-between gap-3 pt-2 text-slate-800"><dt className="font-semibold">Tổng thanh toán</dt><dd className="text-2xl font-bold text-indigo-600">{formatVnd(payment.amount)}</dd></div></dl>
          </section>
          <section className="rounded-3xl bg-white p-6 text-center shadow-2xs sm:p-8" aria-labelledby="customer-payment-title">
            <h2 id="customer-payment-title" className="text-lg font-bold text-slate-900">Quét mã để thanh toán</h2><div className="mt-4 text-3xl font-bold text-indigo-600">{formatVnd(payment.amount)}</div>
            {qrSvg ? <svg data-testid="vietqr-svg" role="img" aria-label="Mã QR thanh toán VietQR" viewBox={`0 0 ${qrSvg.size} ${qrSvg.size}`} className="mx-auto mt-5 size-56 max-w-full rounded-2xl border border-slate-200 bg-white" shapeRendering="crispEdges"><rect width="100%" height="100%" fill="white" /><path d={qrSvg.path} fill="black" /></svg> : <div className="mx-auto mt-5 flex size-56 items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50"><QrCode aria-hidden="true" className="size-28 text-slate-800" /></div>}
            <div className="mt-4 text-sm font-semibold text-slate-700">{payment.bankName}</div><div className="mt-1 text-xs text-slate-500">{payment.accountNo} · {payment.accountHolder}</div><div className="mt-2 break-all font-mono text-xs text-slate-600">Nội dung: {payment.qrReference}</div>
            {payment.status !== 'SUCCEEDED' && secondsLeft !== null && <p className="mt-3 text-sm text-slate-500">Thời gian còn lại {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}</p>}
            {payment.status === 'SUCCEEDED' && payment.bankReference && <p className="mt-3 break-all text-sm text-slate-600">Mã giao dịch ngân hàng: {payment.bankReference}</p>}
            <div data-testid="payment-status-badge" role="status" className={`mx-auto mt-4 inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold ${payment.status === 'SUCCEEDED' ? 'bg-emerald-50 text-emerald-700' : payment.hasReconciliationIssue || payment.status === 'EXPIRED' ? 'bg-amber-50 text-amber-800' : 'bg-indigo-50 text-indigo-700'}`}>{payment.status === 'SUCCEEDED' ? <CheckCircle2 aria-hidden="true" className="size-4" /> : <Clock3 aria-hidden="true" className="size-4" />}{statusText}</div>
          </section>
        </div>}
      </div>
    </main>
  )
}
