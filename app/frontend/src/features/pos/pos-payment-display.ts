import type { PaymentDetail } from './pos-payment.service'

export type SalePaymentSource = Pick<NonNullable<PaymentDetail['sourceSummary']>, 'sourceStatus' | 'totalPayable'> & {
  lines: readonly unknown[]
}

export const sourceMismatchMessage = 'Đơn hàng đã thay đổi, vui lòng chờ mã VietQR mới.'

function isPayableDraft(source: SalePaymentSource | null | undefined): boolean {
  return source?.sourceStatus === 'DRAFT' && source.lines.length > 0
}

export function getVietQrDisplay(payment: PaymentDetail | undefined, now: number, currentSale?: SalePaymentSource) {
  const expiresAt = payment?.qrExpiresAt ? Date.parse(payment.qrExpiresAt) : null
  const pending = payment?.status === 'PENDING'
  const source = currentSale ?? payment?.sourceSummary
  const sourceMismatch = Boolean(pending && payment.paymentType === 'SALE'
    && [payment.sourceSummary, currentSale].some((summary) => summary
      && (!isPayableDraft(summary) || summary.totalPayable !== payment.amount)))
  const expired = payment?.status === 'EXPIRED' || Boolean(pending && (payment.isExpired || expiresAt !== null && expiresAt <= now))
  const payload = pending && !expired && !sourceMismatch ? payment.qrPayload : null
  const secondsLeft = payload && expiresAt !== null ? Math.max(0, Math.ceil((expiresAt - now) / 1000)) : null
  const statusLabel = payment?.status === 'SUCCEEDED' ? 'Đã thanh toán'
    : payment?.status === 'CANCELLED' ? 'Giao dịch đã hủy'
    : payment?.status === 'FAILED' ? 'Thanh toán không thành công'
    : sourceMismatch ? 'Đơn hàng đã thay đổi'
    : expired ? 'Mã QR đã hết hạn'
    : payment?.hasReconciliationIssue ? 'Cần đối soát'
    : 'Chờ thanh toán'

  const canGenerate = sourceMismatch ? isPayableDraft(source) && source?.totalPayable !== payment?.amount
    : !payment || pending && !payment.qrReference || expired
  return { payload, expired, secondsLeft, statusLabel, canGenerate, sourceMismatch }
}
