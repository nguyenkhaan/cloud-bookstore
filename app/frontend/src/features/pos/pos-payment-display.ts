import type { PaymentDetail } from './pos-payment.service'

export function getVietQrDisplay(payment: PaymentDetail | undefined, now: number) {
  const expiresAt = payment?.qrExpiresAt ? Date.parse(payment.qrExpiresAt) : null
  const pending = payment?.status === 'PENDING'
  const expired = payment?.status === 'EXPIRED' || Boolean(pending && (payment.isExpired || expiresAt !== null && expiresAt <= now))
  const payload = pending && !expired ? payment.qrPayload : null
  const secondsLeft = payload && expiresAt !== null ? Math.max(0, Math.ceil((expiresAt - now) / 1000)) : null
  const statusLabel = payment?.status === 'SUCCEEDED' ? 'Đã thanh toán'
    : payment?.status === 'CANCELLED' ? 'Giao dịch đã hủy'
    : payment?.status === 'FAILED' ? 'Thanh toán không thành công'
    : expired ? 'Mã QR đã hết hạn'
    : payment?.hasReconciliationIssue ? 'Cần đối soát'
    : 'Chờ thanh toán'

  return { payload, expired, secondsLeft, statusLabel, canGenerate: !payment || pending && !payment.qrReference || expired }
}
