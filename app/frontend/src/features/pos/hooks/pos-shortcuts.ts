/** Counter keyboard shortcuts (spec A4.5). Targets are marked with `data-pos-shortcut` in the panels. */
export type PosShortcutTarget = 'scan' | 'customer' | 'pay'
export type PosShortcutAction = PosShortcutTarget | 'help'

export const POS_SHORTCUTS: readonly { key: string; label: string }[] = [
  { key: 'F2', label: 'Tới ô quét sách' },
  { key: 'F4', label: 'Tới ô tìm khách' },
  { key: 'F9', label: 'Thanh toán, khi đã đủ điều kiện' },
  { key: 'Esc', label: 'Đóng danh sách gợi ý hoặc hộp thoại' },
  { key: '?', label: 'Mở bảng phím tắt này' },
]

const FUNCTION_KEYS: Record<string, PosShortcutTarget> = { F2: 'scan', F4: 'customer', F9: 'pay' }

type KeyLike = { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }

/**
 * Function keys never type a character, so they work from any field (F2 from the customer box jumps
 * back to the scanner). `?` is a printable key: it only opens help when the cursor is not in a field.
 */
export function posShortcutFor(event: KeyLike, typing: boolean): PosShortcutAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null
  if (FUNCTION_KEYS[event.key]) return FUNCTION_KEYS[event.key]
  if (event.key === '?' && !typing) return 'help'
  return null
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') return false
  const element = target as HTMLElement
  return element.isContentEditable || Boolean(element.closest('input, textarea, select, [contenteditable="true"]'))
}
