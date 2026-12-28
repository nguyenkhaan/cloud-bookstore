import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, SelectBox, TextField } from '@/components/common'
import { useRequestSaleReversalMutation, useSaleDetailQuery, useSalesListQuery } from '../pos-sale.hook'
import { printSaleInvoice } from '../pos-print'
import type { SaleInvoiceStatus, SaleInvoiceSummaryItem } from '../pos-sale.service'

const statusLabels: Record<SaleInvoiceStatus, string> = {
  DRAFT: 'Nháp',
  PAID: 'Đã thanh toán',
  CANCELLED: 'Đã hủy',
}

const statusBadges: Record<SaleInvoiceStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  PAID: 'bg-emerald-100 text-emerald-800',
  CANCELLED: 'bg-rose-100 text-rose-700',
}

function formatVnd(amount: number): string {
  return `${amount.toLocaleString('vi-VN')} đ`
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function SaleReversalForm({
  invoice,
  onSuccess,
}: {
  invoice: SaleInvoiceSummaryItem
  onSuccess: () => void
}) {
  const [reason, setReason] = useState('')
  const [refundMethod, setRefundMethod] = useState<'CASH' | 'BANK_TRANSFER'>('CASH')
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const mutation = useRequestSaleReversalMutation()

  const handleSubmit = () => {
    if (!reason.trim() || mutation.isPending) return
    setSuccessMessage(null)
    mutation.mutate(
      {
        id: invoice.id,
        payload: {
          reason: reason.trim(),
          refundMethod,
        },
      },
      {
        onSuccess: () => {
          setReason('')
          setSuccessMessage('Đã gửi yêu cầu đảo hóa đơn tới hàng chờ phê duyệt Admin.')
          onSuccess()
        },
      },
    )
  }

  return (
    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
      <div className="text-xs font-semibold text-amber-900">Yêu cầu đảo hóa đơn (trong 24 giờ · cần Admin duyệt)</div>
      <SelectBox<'CASH' | 'BANK_TRANSFER'>
        label="Phương thức hoàn tiền"
        value={refundMethod}
        onChange={setRefundMethod}
        options={[
          { value: 'CASH', label: 'Tiền mặt tại két' },
          { value: 'BANK_TRANSFER', label: 'Chuyển khoản ngân hàng' },
        ]}
        searchable={false}
      />
      <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-800">
        Lý do đảo hóa đơn
        <textarea
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          rows={2}
          maxLength={500}
          placeholder="Nhập lý do khách hoàn trả hoặc nhầm lẫn thu ngân..."
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      {mutation.isError && (
        <p role="alert" className="text-xs font-medium text-rose-700">
          {mutation.error instanceof Error ? mutation.error.message : 'Không thể gửi yêu cầu đảo hóa đơn.'}
        </p>
      )}
      {successMessage && (
        <p role="status" className="text-xs font-medium text-emerald-700">
          {successMessage}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={!reason.trim() || mutation.isPending}
          loading={mutation.isPending}
          onClick={handleSubmit}
        >
          Gửi duyệt đảo hóa đơn
        </Button>
      </div>
    </div>
  )
}

/** `variant="page"` renders inline on the history page (PDR-012 §5); the drawer form stays available. */
export function PosSalesHistoryDrawer({ open = true, onClose, variant = 'drawer' }: { open?: boolean; onClose?: () => void; variant?: 'drawer' | 'page' }) {
  const isPage = variant === 'page'
  const isOpen = isPage || open
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | SaleInvoiceStatus>('ALL')
  const [page, setPage] = useState(1)
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null)
  const [reversingId, setReversingId] = useState<string | null>(null)

  const dialogRef = useRef<HTMLElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const close = useEffectEvent(() => onClose?.())

  const salesQuery = useSalesListQuery(
    {
      search: search.trim() || undefined,
      status: statusFilter === 'ALL' ? undefined : statusFilter,
      page,
      pageSize: 15,
    },
    isOpen,
  )
  const detailQuery = useSaleDetailQuery(isOpen ? selectedInvoiceId : null)

  const totalCount = salesQuery.data?.totalCount ?? 0
  const pageSize = salesQuery.data?.pageSize ?? 15
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (isPage || !open || !dialog) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeButtonRef.current?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [isPage, open])

  const panel = (
    <>
        <header className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="pos-sales-history-title" className="text-lg font-bold text-slate-900">
              Tra cứu hóa đơn bán
            </h2>
            <p className="text-xs text-slate-500">
              Tìm theo mã hóa đơn, khách hàng, số điện thoại hoặc CopyBarcode.
            </p>
          </div>
          {!isPage && (
          <Button ref={closeButtonRef} type="button" variant="secondary" onClick={() => onClose?.()}>
            Đóng
          </Button>
          )}
        </header>

        <div className="grid shrink-0 grid-cols-1 gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <TextField
              label="Tìm kiếm"
              placeholder="Mã HĐ, tên/SĐT khách, CopyBarcode..."
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
            />
          </div>
          <SelectBox<'ALL' | SaleInvoiceStatus>
            label="Trạng thái"
            value={statusFilter}
            onChange={(next) => {
              setStatusFilter(next)
              setPage(1)
            }}
            options={[
              { value: 'ALL', label: 'Tất cả' },
              { value: 'PAID', label: statusLabels.PAID },
              { value: 'DRAFT', label: statusLabels.DRAFT },
              { value: 'CANCELLED', label: statusLabels.CANCELLED },
            ]}
            searchable={false}
          />
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
          {salesQuery.isPending && <p role="status" className="text-sm text-slate-500">Đang tải danh sách hóa đơn…</p>}
          {salesQuery.isError && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              Không thể tải danh sách hóa đơn bán.
            </p>
          )}
          {!salesQuery.isPending && !salesQuery.isError && (salesQuery.data?.items.length ?? 0) === 0 && (
            <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">
              Không có hóa đơn phù hợp bộ lọc.
            </div>
          )}

          {salesQuery.data?.items.map((invoice) => {
            const isSelected = selectedInvoiceId === invoice.id
            const canRequestReversal =
              invoice.status === 'PAID' && invoice.isWithinReversalWindow && !invoice.hasReversedLines

            return (
              <article
                key={invoice.id}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-slate-900">{invoice.invoiceNo}</span>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${statusBadges[invoice.status]}`}>
                        {statusLabels[invoice.status]}
                      </span>
                      {invoice.hasReversedLines && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                          Đã đảo giao dịch
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Khách: <span className="font-medium text-slate-700">{invoice.customerName ?? 'Khách lẻ'}</span>
                      {invoice.customerPhone ? ` · ${invoice.customerPhone}` : ''} · {invoice.lineCount} cuốn
                    </div>
                    <div className="text-xs text-slate-500">
                      Thu ngân: {invoice.createdByName ?? '—'} · Thanh toán: {formatDateTime(invoice.paidAt ?? invoice.createdAt)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-bold text-slate-900">{formatVnd(invoice.totalPayable)}</div>
                    {invoice.discountTotal > 0 && (
                      <div className="text-xs text-slate-500">Giảm: {formatVnd(invoice.discountTotal)}</div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setSelectedInvoiceId(isSelected ? null : invoice.id)}
                  >
                    {isSelected ? 'Ẩn chi tiết' : 'Xem chi tiết'}
                  </Button>
                  {canRequestReversal && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => setReversingId(reversingId === invoice.id ? null : invoice.id)}
                    >
                      {reversingId === invoice.id ? 'Đóng form đảo' : 'Yêu cầu đảo hóa đơn'}
                    </Button>
                  )}
                </div>

                {isSelected && (
                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
                    {detailQuery.isPending && <p className="text-slate-500">Đang tải chi tiết…</p>}
                    {detailQuery.data && detailQuery.data.id === invoice.id && (
                      <div className="space-y-2">
                        <div className="space-y-1.5">
                          {detailQuery.data.lines.map((line) => (
                            <div key={line.id} className="flex items-center justify-between gap-2 border-b border-slate-200/70 pb-1 last:border-b-0 last:pb-0">
                              <div>
                                <span className="font-mono font-semibold text-slate-800">{line.copyBarcode}</span>
                                <span className="ml-2 text-slate-700">{line.titleName}</span>
                                {line.status === 'REVERSED' && (
                                  <span className="ml-2 rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
                                    Đã đảo
                                  </span>
                                )}
                              </div>
                              <span className="font-semibold text-slate-900">{formatVnd(line.finalPrice)}</span>
                            </div>
                          ))}
                        </div>
                        {detailQuery.data.status === 'PAID' && (
                          <div className="flex justify-end pt-1">
                            <Button
                              type="button"
                              size="xs"
                              variant="secondary"
                              onClick={() => printSaleInvoice(detailQuery.data!)}
                            >
                              In lại hóa đơn
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {reversingId === invoice.id && (
                  <SaleReversalForm
                    invoice={invoice}
                    onSuccess={() => {
                      setReversingId(null)
                    }}
                  />
                )}
              </article>
            )
          })}
        </div>

        <footer className="flex shrink-0 items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
          <span>
            Tổng {totalCount} hóa đơn · Trang {page}/{totalPages}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={page <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              Trang trước
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={page >= totalPages}
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
            >
              Trang sau
            </Button>
          </div>
        </footer>
    </>
  )

  if (isPage) {
    return (
      <section aria-labelledby="pos-sales-history-title" className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {panel}
      </section>
    )
  }

  if (!open) return null

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <aside
        ref={dialogRef}
        tabIndex={-1}
        className="fixed inset-y-0 right-0 flex h-full w-full max-w-3xl flex-col bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pos-sales-history-title"
      >
        {panel}
      </aside>
    </div>,
    document.body,
  )
}
