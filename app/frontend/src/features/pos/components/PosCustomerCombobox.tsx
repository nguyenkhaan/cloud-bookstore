import { useEffect, useId, useState } from 'react'
import { Search, UserPlus } from 'lucide-react'
import { Button, TextField } from '@/components/common'
import { useCreateCustomer } from '@/features/customers/customers.hook'
import { cn } from '@/lib/cn'
import type { Customer } from '@/features/customers/customers.type'
import { usePosCustomerSearchQuery } from '../pos-sale.hook'

const SEARCH_DEBOUNCE_MS = 250
const MIN_SEARCH_CHARS = 2

const TIER_LABELS: Record<string, string> = { REGULAR: 'Thường', SILVER: 'Bạc', GOLD: 'Vàng' }

interface PosCustomerComboboxProps {
  onSelect: (customer: Customer) => void
  label?: string
  disabled?: boolean
  /** Rental only: flagged customers are shown but cannot be chosen. */
  blockFlagged?: boolean
  /** Spec A3.5: offer "+ Tạo khách" so a new customer is created without leaving the counter. */
  allowCreate?: boolean
}

/**
 * PDR-012 §1 / spec A1.1: always-visible customer search. Choosing a result hands the customer to the parent
 * immediately; the parent decides how (and whether) to sync it to the server.
 */
const PHONE_LIKE = /^[\d\s.+-]{6,}$/

export function PosCustomerCombobox({ onSelect, label = 'Tìm khách (SĐT hoặc tên)', disabled = false, blockFlagged = false, allowCreate = true }: PosCustomerComboboxProps) {
  const listboxId = useId()
  const optionPrefix = useId()
  const [value, setValue] = useState('')
  const [debounced, setDebounced] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [createDraft, setCreateDraft] = useState<{ fullName: string; phone: string } | null>(null)
  const [createError, setCreateError] = useState<string | null>(null)
  const createMutation = useCreateCustomer()

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value.trim()), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [value])

  const hasTerm = debounced.length >= MIN_SEARCH_CHARS
  const query = usePosCustomerSearchQuery(debounced, hasTerm && isOpen && !disabled)
  const options = hasTerm ? (query.data?.items ?? []) : []
  const showDropdown = isOpen && hasTerm && value.trim().length >= MIN_SEARCH_CHARS && !disabled
  const activeOption = showDropdown && activeIndex >= 0 ? options[activeIndex] : undefined
  const hasCreateRow = allowCreate && showDropdown && !query.isError && !query.isFetching
  const optionCount = options.length + (hasCreateRow ? 1 : 0)
  const isCreateActive = hasCreateRow && activeIndex === options.length
  const createRowId = `${optionPrefix}-create`

  const openCreate = () => {
    const term = value.trim()
    setCreateDraft(PHONE_LIKE.test(term) ? { fullName: '', phone: term.replace(/[\s.]/g, '') } : { fullName: term, phone: '' })
    setCreateError(null)
    setValue('')
    close()
  }

  const submitCreate = async () => {
    if (!createDraft) return
    const fullName = createDraft.fullName.trim()
    const phone = createDraft.phone.trim()
    if (!fullName || !phone) {
      setCreateError('Nhập họ tên và SĐT.')
      return
    }
    setCreateError(null)
    try {
      const created = await createMutation.mutateAsync({ fullName, phone })
      setCreateDraft(null)
      onSelect(created)
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Không tạo được khách.')
    }
  }

  const close = () => {
    setIsOpen(false)
    setActiveIndex(-1)
  }

  const choose = (customer: Customer) => {
    if (blockFlagged && customer.isFlagged) return
    onSelect(customer)
    setValue('')
    close()
  }

  return (
    <div className="relative">
      <TextField
        data-pos-shortcut="customer"
        label={label}
        value={value}
        disabled={disabled}
        variant="outlined"
        autoComplete="off"
        placeholder="Nhập SĐT hoặc họ tên…"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        aria-controls={listboxId}
        aria-activedescendant={isCreateActive ? createRowId : activeOption ? `${optionPrefix}-${activeOption.id}` : undefined}
        onChange={(event) => {
          setValue(event.target.value)
          setIsOpen(true)
          setActiveIndex(-1)
        }}
        onBlur={close}
        onKeyDown={(event) => {
          if (showDropdown && optionCount > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault()
            const step = event.key === 'ArrowDown' ? 1 : -1
            setActiveIndex((current) => (current + step + optionCount) % optionCount)
          } else if (event.key === 'Enter' && isCreateActive) {
            event.preventDefault()
            openCreate()
          } else if (event.key === 'Enter' && activeOption) {
            event.preventDefault()
            choose(activeOption)
          } else if (event.key === 'Escape' && showDropdown) {
            event.preventDefault()
            close()
          }
        }}
        suffix={<Search aria-hidden="true" className="size-4 text-slate-400" />}
      />

      {showDropdown && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          {query.isError ? (
            <p className="px-3 py-2.5 text-xs text-rose-700" role="alert">Không tải được danh sách khách.</p>
          ) : (
            <ul aria-label="Khách hàng" className="max-h-72 divide-y divide-slate-100 overflow-y-auto" id={listboxId} role="listbox">
              {options.length === 0 && (
                <li aria-live="polite" className="px-3 py-2.5 text-xs text-slate-600" role="presentation">
                  {query.isFetching ? 'Đang tìm khách…' : `Không có khách khớp “${debounced}”.`}
                </li>
              )}
              {options.map((customer, index) => {
                const blocked = blockFlagged && customer.isFlagged
                return (
                  <li
                    aria-disabled={blocked || undefined}
                    aria-selected={index === activeIndex}
                    className={cn(
                      'flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-xs',
                      blocked ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
                      index === activeIndex ? 'bg-indigo-50' : !blocked && 'hover:bg-slate-50',
                    )}
                    id={`${optionPrefix}-${customer.id}`}
                    key={customer.id}
                    onClick={() => choose(customer)}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    role="option"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-900">{customer.fullName}</span>
                      <span className="text-slate-500">{customer.phone}</span>
                      {blocked && (
                        <span className="block font-medium text-rose-700">
                          Đang bị chặn thuê{customer.flagReason ? `: ${customer.flagReason}` : ''}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                      {TIER_LABELS[customer.tierName] ?? customer.tierName}
                    </span>
                  </li>
                )
              })}
              {hasCreateRow && (
                <li
                  aria-selected={isCreateActive}
                  className={cn('flex min-h-11 cursor-pointer items-center gap-2 px-3 py-2 text-xs font-semibold text-indigo-700', isCreateActive ? 'bg-indigo-50' : 'hover:bg-slate-50')}
                  id={createRowId}
                  onClick={openCreate}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(options.length)}
                  role="option"
                >
                  <UserPlus aria-hidden="true" className="size-4" />
                  Tạo khách “{value.trim()}”
                </li>
              )}
            </ul>
          )}
        </div>
      )}

      {createDraft && (
        <form
          className="mt-2 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
          aria-label="Tạo khách mới"
          onSubmit={(event) => { event.preventDefault(); void submitCreate() }}
        >
          <p className="text-xs font-semibold text-slate-800">Khách mới</p>
          <TextField
            autoFocus
            label="Họ tên *"
            variant="outlined"
            value={createDraft.fullName}
            maxLength={150}
            onChange={(event) => setCreateDraft({ ...createDraft, fullName: event.target.value })}
          />
          <TextField
            label="SĐT *"
            variant="outlined"
            inputMode="tel"
            value={createDraft.phone}
            maxLength={15}
            onChange={(event) => setCreateDraft({ ...createDraft, phone: event.target.value })}
          />
          {createError && <p className="text-xs text-rose-700" role="alert">{createError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={createMutation.isPending} onClick={() => setCreateDraft(null)}>Hủy</Button>
            <Button type="submit" size="sm" variant="primary" loading={createMutation.isPending}>Tạo và chọn</Button>
          </div>
        </form>
      )}
    </div>
  )
}
