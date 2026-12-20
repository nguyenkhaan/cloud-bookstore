import type { PaymentDetail } from './pos-payment.service'

type PaymentSource = NonNullable<PaymentDetail['sourceSummary']>

export type SalePaymentSource = Pick<PaymentSource, 'sourceStatus' | 'totalPayable' | 'customerId'> & {
  lines: readonly Pick<PaymentSource['lines'][number], 'id' | 'copyBarcode' | 'finalPrice'>[]
}

export const sourceMismatchMessage = 'Đơn hàng đã thay đổi, vui lòng tạo link PayOS mới.'

export function parsePayOsReturnState(search: string): 'return' | 'cancel' | null {
  const params = new URLSearchParams(search)
  const result = params.get('payosResult')
  if (result === 'cancel' || params.get('cancel') === 'true' || params.get('status') === 'CANCELLED') return 'cancel'
  if (params.has('payosResult') || params.has('cancel') || params.has('code') || params.has('status')) return 'return'
  return null
}

export function payOsReturnNotice(state: 'return' | 'cancel'): string {
  return state === 'cancel'
    ? 'Bạn đã trở về từ trang hủy PayOS. Trạng thái giao dịch do hệ thống xác nhận.'
    : 'Bạn đã trở về từ PayOS. Trạng thái giao dịch do hệ thống xác nhận.'
}

function isPayableDraft(source: SalePaymentSource | null | undefined): boolean {
  return source?.sourceStatus === 'DRAFT' && source.lines.length > 0
}

function isSameSale(left: SalePaymentSource, right: SalePaymentSource): boolean {
  if ((left.customerId ?? null) !== (right.customerId ?? null) || left.lines.length !== right.lines.length) return false
  const rightLines = new Map(right.lines.map(line => [line.id, line]))
  return left.lines.every(line => {
    const match = rightLines.get(line.id)
    return match?.copyBarcode === line.copyBarcode && match?.finalPrice === line.finalPrice
  })
}

export function getPayOsDisplay(payment: PaymentDetail | undefined, now: number, currentSale?: SalePaymentSource) {
  const expiresAt = payment?.payOsExpiresAt ? Date.parse(payment.payOsExpiresAt) : null
  const pending = payment?.status === 'PENDING'
  const source = currentSale ?? payment?.sourceSummary
  const sourceMismatch = Boolean(pending && payment.paymentType === 'SALE'
    && ([payment.sourceSummary, currentSale].some((summary) => summary
      && (!isPayableDraft(summary) || summary.totalPayable !== payment.amount))
      || payment.sourceSummary && currentSale && !isSameSale(payment.sourceSummary, currentSale)))
  const expired = payment?.status === 'EXPIRED' || Boolean(pending && (payment.isExpired || expiresAt !== null && expiresAt <= now))
  let safeUrl: string | null = null
  if (payment?.checkoutUrl) {
    try {
      const url = new URL(payment.checkoutUrl)
      if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) safeUrl = url.href
    } catch {
      safeUrl = null
    }
  }
  const isSafeCheckoutUrl = safeUrl !== null
  const checkoutUrl = pending && !expired && !sourceMismatch && expiresAt !== null && Number.isFinite(expiresAt) ? safeUrl : null
  const secondsLeft = checkoutUrl && expiresAt !== null ? Math.max(0, Math.ceil((expiresAt - now) / 1000)) : null
  const statusLabel = payment?.status === 'SUCCEEDED' ? 'Đã thanh toán'
    : payment?.status === 'CANCELLED' ? 'Giao dịch đã hủy'
    : payment?.status === 'FAILED' ? 'Thanh toán không thành công'
    : sourceMismatch ? 'Đơn hàng đã thay đổi'
    : expired ? 'Link PayOS đã hết hạn'
    : payment?.hasReconciliationIssue ? 'Cần đối soát'
    : 'Chờ thanh toán'

  const canCreateLink = sourceMismatch || payment?.status === 'CANCELLED' ? isPayableDraft(currentSale ?? source)
    : !payment || pending && !payment.payOsOrderCode || expired
  return { checkoutUrl, isSafeCheckoutUrl, expired, secondsLeft, statusLabel, canCreateLink, sourceMismatch }
}
