import type { ComponentProps, FocusEvent, InputHTMLAttributes } from 'react'
import { TextField } from '../TextField'
import { useNumberDraft, type NumberDraftOptions } from './useNumberDraft'

type NumberInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max'> &
  NumberDraftOptions

/** A plain `<input type="number">` that can be cleared while typing (see `useNumberDraft`). */
export function NumberInput({ value, onValueChange, min, max, integer, onBlur, ...rest }: NumberInputProps) {
  const draft = useNumberDraft({ value, onValueChange, min, max, integer })
  return (
    <input
      {...rest}
      type="number"
      inputMode={integer === false ? 'decimal' : 'numeric'}
      min={min}
      max={max}
      value={draft.value}
      onChange={draft.onChange}
      onBlur={(event: FocusEvent<HTMLInputElement>) => {
        draft.onBlur()
        onBlur?.(event)
      }}
    />
  )
}

type NumberFieldProps = Omit<ComponentProps<typeof TextField>, 'value' | 'onChange' | 'type' | 'min' | 'max'> &
  NumberDraftOptions

/** The labelled `TextField` version of `NumberInput`. */
export function NumberField({ value, onValueChange, min, max, integer, onBlur, ...rest }: NumberFieldProps) {
  const draft = useNumberDraft({ value, onValueChange, min, max, integer })
  return (
    <TextField
      {...rest}
      type="number"
      inputMode={integer === false ? 'decimal' : 'numeric'}
      min={min}
      max={max}
      value={draft.value}
      onChange={draft.onChange}
      onBlur={(event) => {
        draft.onBlur()
        onBlur?.(event)
      }}
    />
  )
}
