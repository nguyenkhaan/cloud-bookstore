import type { ComponentProps, InputHTMLAttributes } from 'react'
import { TextField } from '../TextField'
import { groupMoneyDigits, moneyDigits } from './money-digits'

type MoneyFieldProps = Omit<ComponentProps<typeof TextField>, 'value' | 'onChange' | 'type' | 'inputMode'> & {
  /** Digits only, e.g. "3000000"; empty when nothing is typed. */
  value: string
  onValueChange: (digits: string) => void
}

/** Money typed with dots as it goes ("3.000.000"), so the cashier reads the amount at a glance. */
export function MoneyField({ value, onValueChange, suffix, ...rest }: MoneyFieldProps) {
  return (
    <TextField
      {...rest}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={groupMoneyDigits(value)}
      onChange={(event) => onValueChange(moneyDigits(event.target.value))}
      suffix={suffix ?? <span className="text-sm text-slate-500">đ</span>}
    />
  )
}

type MoneyInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'inputMode'> & {
  value: string
  onValueChange: (digits: string) => void
}

/** The bare `<input>` version of `MoneyField`, for table cells and fields with their own label. */
export function MoneyInput({ value, onValueChange, ...rest }: MoneyInputProps) {
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={groupMoneyDigits(value)}
      onChange={(event) => onValueChange(moneyDigits(event.target.value))}
    />
  )
}
