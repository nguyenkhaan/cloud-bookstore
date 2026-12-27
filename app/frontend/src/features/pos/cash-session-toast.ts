import { notify } from '@/components/common/Toast'

export const NO_CASH_SESSION_TOAST_ID = 'pos-no-cash-session'

/** Errors from the server when no cash drawer is open mention the cashier shift. */
export function isNoCashSessionMessage(message: string): boolean {
  return message.toLowerCase().includes('ca thu ngân')
}

/** One warning toast, never a banner inside the cart: the counter needs an open drawer to take money. */
export function warnNoCashSession(openCash?: () => void) {
  notify.warning(
    openCash ? 'Chưa mở ca két. Bấm vào đây để mở két trước khi thu tiền.' : 'Chưa mở ca két. Hãy mở két trước khi thu tiền.',
    { id: NO_CASH_SESSION_TOAST_ID, onClick: openCash },
  )
}
