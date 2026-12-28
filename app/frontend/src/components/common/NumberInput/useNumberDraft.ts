import { useState } from 'react'
import type { ChangeEvent } from 'react'

export type NumberDraftOptions = {
  value: number
  onValueChange: (value: number) => void
  min?: number
  max?: number
  /** Whole numbers only (default). Set false for rates and percentages that allow decimals. */
  integer?: boolean
}

function clamp(value: number, min?: number, max?: number) {
  let next = value
  if (min !== undefined) next = Math.max(min, next)
  if (max !== undefined) next = Math.min(max, next)
  return next
}

/**
 * Keeps what the user types while the field has focus, so a number can be cleared and retyped
 * ("1" → "" → "7"). Valid numbers are passed on as they are typed (capped at `max`); the field is
 * clamped to `min`/`max` and redrawn from the committed value only when it loses focus.
 */
export function useNumberDraft({ value, onValueChange, min, max, integer = true }: NumberDraftOptions) {
  const [draft, setDraft] = useState<string | null>(null)
  return {
    value: draft ?? String(value),
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const raw = event.target.value
      setDraft(raw)
      const parsed = Number(raw)
      if (raw.trim() === '' || !Number.isFinite(parsed)) return
      onValueChange(clamp(integer ? Math.trunc(parsed) : parsed, undefined, max))
    },
    onBlur: () => {
      if (draft !== null) {
        const parsed = Number(draft)
        const typed = draft.trim() === '' || !Number.isFinite(parsed) ? (min ?? 0) : parsed
        const committed = clamp(integer ? Math.trunc(typed) : typed, min, max)
        if (committed !== value) onValueChange(committed)
      }
      setDraft(null)
    },
  }
}

