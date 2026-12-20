export const POS_DISPLAY_CHANNEL = 'cloud-bookstore-pos-display'

export type PosDisplayEvent =
  | { type: 'POS_PAYMENT_SELECTED'; paymentId: string }
  | { type: 'POS_DRAFT_CHANGED'; saleInvoiceId: string; paymentId: string | null }

export function customerDisplayUrl(paymentId: string): string {
  return `/pos/customer-display?paymentId=${encodeURIComponent(paymentId)}`
}

export function publishPaymentSelection(paymentId: string): void {
  publishPaymentEvent({ type: 'POS_PAYMENT_SELECTED', paymentId })
}

export function publishDraftChange(saleInvoiceId: string, paymentId: string | null): void {
  publishPaymentEvent({ type: 'POS_DRAFT_CHANGED', saleInvoiceId, paymentId })
}

function publishPaymentEvent(event: PosDisplayEvent): void {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(POS_DISPLAY_CHANNEL)
  channel.postMessage(event)
  channel.close()
}
