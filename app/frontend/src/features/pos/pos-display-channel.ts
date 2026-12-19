export const POS_DISPLAY_CHANNEL = 'cloud-bookstore-pos-display'

export function customerDisplayUrl(paymentId: string): string {
  return `/pos/customer-display?paymentId=${encodeURIComponent(paymentId)}`
}

export function publishPaymentSelection(paymentId: string): void {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(POS_DISPLAY_CHANNEL)
  channel.postMessage({ type: 'POS_PAYMENT_SELECTED', paymentId })
  channel.close()
}
