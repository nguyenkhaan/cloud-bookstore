import { useEffect, useId, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Keyboard, ScanLine } from 'lucide-react'
import { TextField } from '@/components/common'
import { cn } from '@/lib/cn'
import {
  AVAILABLE_COPY_SEARCH_MIN_CHARS,
  catalogQueryKeys,
  useAvailableCopySearchQuery,
} from '@/features/catalog/catalog.hook'
import type { AvailableCopySearchItem, TransactionChannel } from '@/features/catalog/catalog.type'
import { bookLabel, formatVnd } from '../pos-transaction.utils'

const SUGGESTION_DEBOUNCE_MS = 250

interface PosScannerFieldProps {
  label: string
  placeholder: string
  hint?: string
  invalidMessage?: string
  disabled?: boolean
  /**
   * BOOK-004/BOOK-006: when set, typing part of a CopyBarcode, a title or an ISBN opens a dropdown of
   * copies that can be sold/rented right now; choosing one submits its CopyBarcode through `onScan`.
   * Pass it only when the user holds `Editions.SearchAvailableCopies`.
   */
  suggestChannel?: TransactionChannel
  onScan: (value: string) => string | undefined | Promise<string | undefined>
}

export function PosScannerField({
  label,
  placeholder,
  hint = 'Máy quét đang lắng nghe',
  invalidMessage,
  disabled = false,
  suggestChannel,
  onScan,
}: PosScannerFieldProps) {
  const queryClient = useQueryClient()
  const listboxId = useId()
  const optionIdPrefix = useId()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | undefined>(invalidMessage)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [debouncedValue, setDebouncedValue] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)

  const suggestionsEnabled = Boolean(suggestChannel) && !disabled

  useEffect(() => {
    if (!suggestionsEnabled) return
    const timer = window.setTimeout(() => setDebouncedValue(value.trim()), SUGGESTION_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [suggestionsEnabled, value])

  const suggestionsQuery = useAvailableCopySearchQuery(
    debouncedValue,
    suggestChannel ?? 'SALE',
    suggestionsEnabled && isOpen,
  )
  const hasTerm = debouncedValue.length >= AVAILABLE_COPY_SEARCH_MIN_CHARS
  const options = hasTerm ? (suggestionsQuery.data ?? []) : []
  const showDropdown = suggestionsEnabled && isOpen && hasTerm && value.trim().length >= AVAILABLE_COPY_SEARCH_MIN_CHARS
  const activeOption = showDropdown && activeIndex >= 0 ? options[activeIndex] : undefined
  const isSale = suggestChannel !== 'RENTAL'
  const channelWord = isSale ? 'bán' : 'thuê'

  const closeDropdown = () => {
    setIsOpen(false)
    setActiveIndex(-1)
  }

  const submit = async (rawValue: string) => {
    if (disabled || isSubmitting) return
    const trimmed = rawValue.trim()
    if (!trimmed) {
      setError('Nhập hoặc quét mã trước khi xác nhận.')
      return
    }

    closeDropdown()
    setIsSubmitting(true)
    setError(undefined)
    try {
      const nextError = await onScan(trimmed)
      setError(nextError)
      if (!nextError) setValue('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xử lý mã vừa nhập.')
    } finally {
      setIsSubmitting(false)
      // A scanned or chosen copy is now held by this draft; drop stale suggestions and counts.
      if (suggestChannel) void queryClient.invalidateQueries({ queryKey: catalogQueryKeys.availabilityAll })
    }
  }

  const chooseOption = (option: AvailableCopySearchItem) => {
    setValue(option.copyBarcode)
    void submit(option.copyBarcode)
  }

  const optionCount = (option: AvailableCopySearchItem) =>
    isSale ? option.editionAvailableForSale : option.editionAvailableForRental

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        void submit(value)
      }}
    >
      <div className="relative">
        <TextField
          data-pos-shortcut="scan"
          label={label}
          value={value}
          disabled={disabled || isSubmitting}
          onChange={(event) => {
            setValue(event.target.value)
            setError(undefined)
            setIsOpen(true)
            setActiveIndex(-1)
          }}
          onBlur={closeDropdown}
          onKeyDown={(event) => {
            if (showDropdown && options.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              event.preventDefault()
              const step = event.key === 'ArrowDown' ? 1 : -1
              setActiveIndex((current) => (current + step + options.length) % options.length)
              return
            }
            if (event.key === 'Escape' && showDropdown) {
              event.preventDefault()
              closeDropdown()
              return
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              if (activeOption) chooseOption(activeOption)
              else void submit(value)
            }
          }}
          placeholder={placeholder}
          variant="outlined"
          invalid={Boolean(error)}
          autoComplete="off"
          {...(suggestionsEnabled
            ? {
                role: 'combobox',
                'aria-autocomplete': 'list' as const,
                'aria-expanded': showDropdown,
                'aria-controls': listboxId,
                'aria-activedescendant': activeOption ? `${optionIdPrefix}-${activeOption.copyId}` : undefined,
              }
            : {})}
          suffix={<ScanLine aria-hidden="true" className="size-5 text-indigo-500" />}
        />

        {showDropdown && (
          <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
            {suggestionsQuery.isError ? (
              <p className="px-3 py-2.5 text-xs text-rose-700" role="alert">
                {suggestionsQuery.error instanceof Error ? suggestionsQuery.error.message : 'Không thể tìm bản sách.'}
              </p>
            ) : options.length === 0 ? (
              <p aria-live="polite" className="px-3 py-2.5 text-xs text-slate-600">
                {suggestionsQuery.isFetching ? 'Đang tìm bản sách…' : `Không có bản nào ${channelWord} được khớp “${debouncedValue}”.`}
              </p>
            ) : (
              <ul
                aria-label={`Bản sách ${channelWord} được`}
                className="max-h-80 divide-y divide-slate-100 overflow-y-auto"
                id={listboxId}
                role="listbox"
              >
                {options.map((option, index) => (
                  <li
                    aria-selected={index === activeIndex}
                    className={cn(
                      'flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-xs',
                      index === activeIndex ? 'bg-indigo-50' : 'hover:bg-slate-50',
                    )}
                    id={`${optionIdPrefix}-${option.copyId}`}
                    key={option.copyId}
                    // Keep focus in the input so blur does not close the list before the click lands.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => chooseOption(option)}
                    onMouseEnter={() => setActiveIndex(index)}
                    role="option"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="break-all font-mono text-sm font-semibold text-slate-900">{option.copyBarcode}</p>
                      <p className="break-words text-slate-700">
                        {bookLabel(option.titleName, option.volumeLabel)}
                        {option.editionStatement ? `, ${option.editionStatement}` : ''}
                      </p>
                      <p className="text-slate-500">
                        Kệ {option.shelfCode || '—'}, Grade {option.conditionGrade}, {formatVnd(option.sellingPrice ?? 0)}
                        {!isSale && `, thuê ${formatVnd(option.rentalRate ?? 0)}/ngày`}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                      Còn {optionCount(option)} bản {channelWord} được
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      <div
        className={`flex items-center justify-between gap-3 text-[11px] ${error ? 'text-rose-700' : 'text-emerald-600'}`}
        role={error ? 'alert' : undefined}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className={`size-1.5 shrink-0 rounded-full ${error ? 'bg-rose-500' : 'bg-emerald-500'}`} />
          <span>{isSubmitting ? 'Đang kiểm tra mã…' : (error ?? hint)}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-slate-400">
          <Keyboard aria-hidden="true" className="size-3" /> Enter
        </span>
      </div>
    </form>
  )
}
