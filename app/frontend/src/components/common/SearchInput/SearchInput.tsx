import { useId } from 'react'
import type { InputHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'
import { SearchIcon } from '../Icons'

export type SearchInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  /** Visible label, styled like `SelectBox` so a search sits level with its filters. */
  label: string
}

export function SearchInput({ className, id, label, ...inputProps }: SearchInputProps) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  return (
    <div
      className={cn(
        'block rounded-xl border border-slate-200 bg-white transition-[border-color,box-shadow] focus-within:border-indigo-600 focus-within:ring-3 focus-within:ring-indigo-600/15 motion-reduce:transition-none',
        className,
      )}
    >
      <label className="block px-3.5 pt-2.5 text-xs font-semibold text-slate-600" htmlFor={inputId}>{label}</label>
      <div className="flex min-h-[44px] items-center gap-2 px-3.5 pt-1 pb-2.5">
        <SearchIcon aria-hidden="true" className="shrink-0 text-slate-500" size={16} />
        <input
          className="w-full min-w-0 bg-transparent text-[15px] text-indigo-950 outline-none placeholder:text-slate-500"
          id={inputId}
          type="search"
          {...inputProps}
        />
      </div>
    </div>
  )
}
