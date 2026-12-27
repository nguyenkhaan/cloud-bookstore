import { useEffect, useRef } from 'react'
import { isTypingTarget, posShortcutFor, type PosShortcutTarget } from './pos-shortcuts'

function findTarget(target: PosShortcutTarget): HTMLElement | null {
  const candidates = document.querySelectorAll<HTMLElement>(`[data-pos-shortcut="${target}"]`)
  // The first one on screen and usable; hidden panels and disabled controls are skipped.
  return Array.from(candidates).find((el) => !el.hasAttribute('disabled') && el.getClientRects().length > 0) ?? null
}

/** F2 scan field, F4 customer field, F9 pay, `?` shortcut list. Esc is handled by each dropdown and dialog. */
export function usePosShortcuts(onHelp: () => void) {
  const onHelpRef = useRef(onHelp)
  useEffect(() => {
    onHelpRef.current = onHelp
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const action = posShortcutFor(event, isTypingTarget(event.target))
      if (!action) return
      // An open dialog owns the keyboard; never reach through it to the panel behind.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      event.preventDefault()
      if (action === 'help') return onHelpRef.current()
      const element = findTarget(action)
      if (!element) return
      if (action === 'pay') element.click()
      else element.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
