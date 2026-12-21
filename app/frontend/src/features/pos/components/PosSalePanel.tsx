import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation } from 'react-router-dom'
import { CheckCircle2, Printer, RefreshCw, Search, Trash2, UserRound, XCircle } from 'lucide-react'
import { Badge, Button, Card, ConfirmationDialog, TextField } from '@/components/common'
import { notify } from '@/components/common/Toast'
import type { Customer } from '@/features/customers/customers.type'
import { useMembershipPolicy } from '@/features/settings/settings.hook'
import {
  useAddSaleLineMutation,
  useCancelSaleMutation,
  useCompleteSaleMutation,
  useCreateSaleMutation,
  usePosCustomerSearchQuery,
  useQuoteSaleMutation,
  useRemoveSaleLineMutation,
  useSaleDetailQuery,
  useUpdateSaleCustomerMutation,
} from '../pos-sale.hook'
import { retireCachedDraftPayment, useCreatePaymentMutation, useCreatePayOsLinkMutation, usePaymentDetailQuery, useSyncPayOsPaymentMutation } from '../pos-payment.hook'
import { printSaleInvoice } from '../pos-print'
import { getPayOsDisplay, parsePayOsReturnState } from '../pos-payment-display'
import { publishDraftChange, publishPaymentSelection } from '../pos-display-channel'
import { PosSaleApiError, type MembershipTierName, type SaleQuote } from '../pos-sale.service'
import type { PaymentMethod, PaymentStatus } from '../pos-transaction.type'
import { formatVnd } from '../pos-transaction.utils'
import { PosPaymentPanel } from './PosPaymentPanel'
import { PosScannerField } from './PosScannerField'

interface PosSalePanelProps {
  resetSignal?: number
}

const ACTIVE_SALE_STORAGE_KEY = 'cloud-bookstore.pos.active-sale-id'

const TIER_LABELS: Record<MembershipTierName, string> = {
  REGULAR: 'Thường',
  SILVER: 'Bạc',
  GOLD: 'Vàng',
}

function normalizeTierName(value?: string | null): MembershipTierName {
  if (value === 'GOLD' || value === 'SILVER' || value === 'REGULAR') return value
  return 'REGULAR'
}

function readStoredSaleId(): string | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(ACTIVE_SALE_STORAGE_KEY) : null
  } catch {
    return null
  }
}

function writeStoredSaleId(id: string | null) {
  try {
    if (typeof window === 'undefined') return
    if (id) window.sessionStorage.setItem(ACTIVE_SALE_STORAGE_KEY, id)
    else window.sessionStorage.removeItem(ACTIVE_SALE_STORAGE_KEY)
  } catch {
    // Ignore storage failures in restricted browser environments.
  }
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pos-sale-${crypto.randomUUID()}`
  }
  return `pos-sale-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function toErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof PosSaleApiError) return error.message
  if (error instanceof Error && error.message.trim()) return error.message
  return fallback
}

export function PosSalePanel({ resetSignal = 0 }: PosSalePanelProps) {
  const { search } = useLocation()
  const returnState = parsePayOsReturnState(search)
  const returnedPaymentId = returnState ? new URLSearchParams(search).get('paymentId') : null
  const [selectedSaleId, setActiveSaleId] = useState<string | null>(() => readStoredSaleId())
  const [pendingCustomer, setPendingCustomer] = useState<Customer | null>(null)
  const [isCustomerPickerOpen, setIsCustomerPickerOpen] = useState(false)
  const [customerSearch, setCustomerSearch] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(() => returnedPaymentId ? 'payos' : 'cash')
  const [cashReceived, setCashReceived] = useState<number>(0)
  const [activePaymentId, setActivePaymentId] = useState<string | null>(returnedPaymentId)
  const [staleLinkNotice, setStaleLinkNotice] = useState<string | null>(null)
  const [panelError, setPanelError] = useState<string | null>(null)
  const [needsOpenShift, setNeedsOpenShift] = useState(false)
  const [quotePreview, setQuotePreview] = useState<SaleQuote | null>(null)
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelError, setCancelError] = useState<string | undefined>(undefined)

  const idempotencyKeyRef = useRef<string>(createIdempotencyKey())
  const prevResetSignalRef = useRef<number>(resetSignal)

  const customerSearchQuery = usePosCustomerSearchQuery(customerSearch, isCustomerPickerOpen)
  const { data: membershipPolicy } = useMembershipPolicy()

  const createSaleMutation = useCreateSaleMutation()
  const updateCustomerMutation = useUpdateSaleCustomerMutation()
  const addLineMutation = useAddSaleLineMutation()
  const removeLineMutation = useRemoveSaleLineMutation()
  const cancelSaleMutation = useCancelSaleMutation()
  const quoteSaleMutation = useQuoteSaleMutation()
  const completeSaleMutation = useCompleteSaleMutation()
  const createPaymentMutation = useCreatePaymentMutation()
  const createPayOsLinkMutation = useCreatePayOsLinkMutation()
  const syncPayOsMutation = useSyncPayOsPaymentMutation()
  const paymentQuery = usePaymentDetailQuery(activePaymentId)
  const resumedPayment = returnedPaymentId && returnedPaymentId === activePaymentId
  const activeSaleId = resumedPayment ? paymentQuery.data?.saleInvoiceId ?? null : selectedSaleId
  const saleQuery = useSaleDetailQuery(activeSaleId)
  const queryClient = useQueryClient()

  const saleNotFound =
    saleQuery.isError && saleQuery.error instanceof PosSaleApiError && saleQuery.error.status === 404
  const invoice = saleNotFound ? null : (saleQuery.data ?? null)

  useEffect(() => {
    if (paymentQuery.data?.status === 'SUCCEEDED' && invoice?.status === 'DRAFT') {
      void queryClient.invalidateQueries({ queryKey: ['pos-sales', 'detail', invoice.id] })
      notify.success(`Đã xác nhận thanh toán hóa đơn ${paymentQuery.data.sourceSummary?.sourceCode ?? invoice.invoiceNo ?? paymentQuery.data.paymentNo}.`)
    }
  }, [invoice, paymentQuery.data, queryClient])

  useEffect(() => {
    writeStoredSaleId(saleNotFound ? null : activeSaleId)
  }, [activeSaleId, saleNotFound])

  useEffect(() => {
    if (prevResetSignalRef.current === resetSignal) return
    prevResetSignalRef.current = resetSignal
    setActiveSaleId(null)
    setPendingCustomer(null)
    setIsCustomerPickerOpen(false)
    setCustomerSearch('')
    setCashReceived(0)
    setActivePaymentId(null)
    setStaleLinkNotice(null)
    setPanelError(null)
    setNeedsOpenShift(false)
    setQuotePreview(null)
    idempotencyKeyRef.current = createIdempotencyKey()
  }, [resetSignal])

  const resetForNewSale = () => {
    setActiveSaleId(null)
    setPendingCustomer(null)
    setIsCustomerPickerOpen(false)
    setCustomerSearch('')
    setPaymentMethod('cash')
    setCashReceived(0)
    setActivePaymentId(null)
    setStaleLinkNotice(null)
    setPanelError(null)
    setNeedsOpenShift(false)
    setQuotePreview(null)
    idempotencyKeyRef.current = createIdempotencyKey()
  }

  const isBusy =
    createSaleMutation.isPending ||
    updateCustomerMutation.isPending ||
    addLineMutation.isPending ||
    removeLineMutation.isPending ||
    cancelSaleMutation.isPending ||
    quoteSaleMutation.isPending ||
    completeSaleMutation.isPending
    || createPaymentMutation.isPending
    || createPayOsLinkMutation.isPending

  const activeLines = useMemo(
    () => (invoice?.lines ?? []).filter((line) => line.status === 'ACTIVE'),
    [invoice],
  )
  const subtotal = invoice?.subtotal ?? 0
  const discount = invoice?.discountTotal ?? 0
  const total = invoice?.totalPayable ?? 0
  const currentSale = invoice ? { sourceStatus: invoice.status, totalPayable: total, customerId: invoice.customerId, lines: activeLines } : undefined
  const invoiceStatus = invoice?.status ?? 'DRAFT'
  const isDraftEditable = !invoice || invoiceStatus === 'DRAFT'

  const effectiveTierName: MembershipTierName =
    invoice?.appliedTierName ?? normalizeTierName(pendingCustomer?.tierName)
  const effectiveDiscountPct = invoice?.appliedDiscountPct ?? (pendingCustomer
    ? membershipPolicy?.tiers.find(tier => tier.name === pendingCustomer.tierName)?.saleDiscountPct
    : 0)
  const effectiveCustomerName = invoice
    ? invoice.customer?.fullName ?? 'Khách vãng lai'
    : pendingCustomer?.fullName ?? 'Khách vãng lai'
  const effectiveCustomerPhone = invoice
    ? invoice.customer?.phone ?? 'Không bắt buộc số điện thoại'
    : pendingCustomer?.phone ?? 'Không bắt buộc số điện thoại'
  const isWalkIn = invoice ? invoice.isWalkIn : !pendingCustomer

  const statusMessage = isWalkIn
    ? 'Khách vãng lai · Không bắt buộc tạo hồ sơ'
    : `Hạng ${TIER_LABELS[effectiveTierName]} · ${effectiveDiscountPct === undefined ? 'Đang tải ưu đãi' : `Giảm ${effectiveDiscountPct}% trên giá bán`}`

  const paymentStatus: PaymentStatus = useMemo(() => {
    if (invoice?.status === 'PAID') return 'success'
    if (completeSaleMutation.isError) return 'error'
    return 'idle'
  }, [completeSaleMutation.isError, invoice?.status])

  const lastPayment = invoice?.payments[0] ?? null
  const displayedCashReceived =
    invoice?.status === 'PAID'
      ? (lastPayment?.cashReceived ?? invoice.totalPayable)
      : cashReceived

  const startDraftSale = async (customerId?: string | null) => {
    setPanelError(null)
    setNeedsOpenShift(false)
    try {
      const created = await createSaleMutation.mutateAsync({
        customerId: customerId ?? pendingCustomer?.id ?? null,
      })
      setActiveSaleId(created.id)
      setStaleLinkNotice(null)
      setQuotePreview(null)
      idempotencyKeyRef.current = createIdempotencyKey()
      return created
    } catch (error) {
      const message = toErrorMessage(error, 'Không thể tạo hóa đơn nháp.')
      setPanelError(message)
      if (error instanceof PosSaleApiError && error.status === 409) {
        setNeedsOpenShift(message.toLowerCase().includes('ca thu ngân'))
      }
      throw error
    }
  }

  const resetDraftPayment = (invoiceId: string) => {
    idempotencyKeyRef.current = createIdempotencyKey()
    publishDraftChange(invoiceId, activePaymentId)
    if (!activePaymentId) return
    if (paymentQuery.data?.saleInvoiceId === invoiceId &&
      (paymentQuery.data.status === 'PENDING' || paymentQuery.data.status === 'EXPIRED')) {
      setStaleLinkNotice(invoiceId)
    }
    retireCachedDraftPayment(queryClient, activePaymentId)
    setActiveSaleId(invoiceId)
    setActivePaymentId(null)
  }

  const handleScanCopy = async (barcode: string): Promise<string | undefined> => {
    setPanelError(null)
    setNeedsOpenShift(false)
    try {
      let targetSaleId = invoice?.status === 'DRAFT' ? invoice.id : null
      if (!targetSaleId) {
        const created = await startDraftSale(pendingCustomer?.id ?? null)
        targetSaleId = created.id
      }
      const updated = await addLineMutation.mutateAsync({ id: targetSaleId, copyBarcode: barcode })
      setQuotePreview(null)
      resetDraftPayment(updated.id)
      if (cashReceived === 0 || cashReceived < updated.totalPayable) {
        setCashReceived(updated.totalPayable)
      }
      return undefined
    } catch (error) {
      const message = toErrorMessage(error, `Không thể thêm bản sách ${barcode}.`)
      if (error instanceof PosSaleApiError && error.status === 409 && message.toLowerCase().includes('ca thu ngân')) {
        setNeedsOpenShift(true)
        setPanelError(message)
      }
      return message
    }
  }

  const handleSelectCustomer = async (selected: Customer | null) => {
    setPanelError(null)
    if (!invoice || invoice.status !== 'DRAFT') {
      setPendingCustomer(selected)
      setIsCustomerPickerOpen(false)
      return
    }
    try {
      const updated = await updateCustomerMutation.mutateAsync({
        id: invoice.id,
        customerId: selected?.id ?? null,
      })
      setPendingCustomer(selected)
      setQuotePreview(null)
      setIsCustomerPickerOpen(false)
      resetDraftPayment(updated.id)
      if (cashReceived < updated.totalPayable) {
        setCashReceived(updated.totalPayable)
      }
      notify.success(
        selected
          ? `Đã gắn khách ${selected.fullName} (hạng ${TIER_LABELS[updated.appliedTierName]}).`
          : 'Đã chuyển hóa đơn sang khách vãng lai.',
      )
    } catch (error) {
      const message = toErrorMessage(error, 'Không thể cập nhật khách hàng cho hóa đơn.')
      setPanelError(message)
      notify.error(message)
    }
  }

  const handleRemoveLine = async (lineId: string) => {
    if (!invoice || invoice.status !== 'DRAFT') return
    setPanelError(null)
    try {
      const updated = await removeLineMutation.mutateAsync({ id: invoice.id, lineId })
      setQuotePreview(null)
      resetDraftPayment(updated.id)
      if (updated.totalPayable === 0) setCashReceived(0)
    } catch (error) {
      const message = toErrorMessage(error, 'Không thể xóa dòng hóa đơn.')
      setPanelError(message)
      notify.error(message)
    }
  }

  const handleCheckQuote = async (applyToDraft: boolean) => {
    if (!invoice || invoice.status !== 'DRAFT') return
    setPanelError(null)
    try {
      const result = await quoteSaleMutation.mutateAsync({
        id: invoice.id,
        payload: { applyToDraft },
      })
      setQuotePreview(applyToDraft ? null : result)
      if (applyToDraft) {
        resetDraftPayment(invoice.id)
        if (cashReceived < result.totalPayable) {
          setCashReceived(result.totalPayable)
        }
        notify.success('Đã đồng bộ lại đơn giá hiện tại cho hóa đơn nháp.')
      } else if (!result.lines.some((line) => line.priceChangedSinceScan)) {
        notify.success('Giá tất cả bản sách vẫn khớp với thời điểm quét.')
      }
    } catch (error) {
      const message = toErrorMessage(error, 'Không thể kiểm tra bảng giá.')
      setPanelError(message)
      notify.error(message)
    }
  }

  const handleConfirmCancel = async () => {
    if (!invoice || invoice.status !== 'DRAFT') return
    setCancelError(undefined)
    try {
      await cancelSaleMutation.mutateAsync({ id: invoice.id, reason: cancelReason })
      setStaleLinkNotice(null)
      setIsCancelDialogOpen(false)
      setCancelReason('')
      setQuotePreview(null)
      setCashReceived(0)
      notify.success('Đã hủy hóa đơn nháp và giải phóng các bản sách đã khóa.')
    } catch (error) {
      setCancelError(toErrorMessage(error, 'Không thể hủy hóa đơn nháp.'))
    }
  }

  const handleCompleteCashSale = async () => {
    if (!invoice || invoice.status !== 'DRAFT') return
    setPanelError(null)
    try {
      const completed = await completeSaleMutation.mutateAsync({
        id: invoice.id,
        payload: {
          idempotencyKey: `cash-${idempotencyKeyRef.current}`,
          method: 'CASH',
          cashReceived,
        },
      })
      setStaleLinkNotice(null)
      setQuotePreview(null)
      notify.success(`Đã hoàn tất hóa đơn ${completed.invoiceNo ?? ''}.`)
      printSaleInvoice(completed)
    } catch (error) {
      const message = toErrorMessage(error, 'Hoàn tất thanh toán thất bại.')
      setPanelError(message)
      notify.error(message)
    }
  }

  const handleCreatePayOsLink = async (forceRegenerate = false) => {
    if (!invoice || invoice.status !== 'DRAFT' || activeLines.length === 0) return
    setPanelError(null)
    try {
      let paymentId = activePaymentId
      if (paymentQuery.data && (paymentQuery.data.status === 'CANCELLED' || paymentQuery.data.saleInvoiceId !== invoice.id ||
        getPayOsDisplay(paymentQuery.data, Date.now(), currentSale).sourceMismatch)) {
        paymentId = null
        idempotencyKeyRef.current = createIdempotencyKey()
      }
      if (!paymentId) {
        const payment = await createPaymentMutation.mutateAsync({
          idempotencyKey: `payos-${idempotencyKeyRef.current}`,
          direction: 'IN',
          paymentType: 'SALE',
          method: 'BANK_TRANSFER',
          amount: total,
          cashReceived: null,
          saleInvoiceId: invoice.id,
        })
        paymentId = payment.id
        setActivePaymentId(paymentId)
      }
      const link = await createPayOsLinkMutation.mutateAsync({ id: paymentId, forceRegenerate })
      setStaleLinkNotice(null)
      publishPaymentSelection(link.paymentId)
    } catch (error) {
      const message = toErrorMessage(error, 'Không thể tạo link PayOS.')
      setPanelError(message)
      notify.error(message)
    }
  }

  const handleSyncPayOs = async () => {
    if (!activePaymentId) return
    setPanelError(null)
    try {
      const updated = await syncPayOsMutation.mutateAsync(activePaymentId)
      if (updated.status === 'SUCCEEDED') {
        notify.success('PayOS đã xác nhận thanh toán thành công.')
      } else {
        notify.error('PayOS chưa ghi nhận thanh toán cho mã đơn này.')
      }
    } catch (error) {
      const message = toErrorMessage(error, 'Không thể kiểm tra trạng thái PayOS.')
      setPanelError(message)
      notify.error(message)
    }
  }

  const paymentDisabledReason = useMemo(() => {
    if (invoice?.status === 'CANCELLED') return 'Hóa đơn đã hủy. Hãy tạo giao dịch mới.'
    if (!invoice || activeLines.length === 0) return 'Quét ít nhất 1 bản sách hợp lệ để thanh toán.'
    if (paymentMethod === 'payos') return undefined
    if (cashReceived < total) {
      return `Tiền khách đưa (${formatVnd(cashReceived)}) chưa đủ tổng thanh toán (${formatVnd(total)}).`
    }
    return undefined
  }, [activeLines.length, cashReceived, invoice, paymentMethod, total])

  const hasQuotePriceDiff = quotePreview?.lines.some((line) => line.priceChangedSinceScan) ?? false

  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.6fr)]">
      <div className="min-w-0 space-y-4">
        <Card
          title="Giỏ hàng tại quầy"
          subtitle={
            invoice
              ? invoice.invoiceNo
                ? `Mã hóa đơn: ${invoice.invoiceNo} · ${invoice.status}`
                : `Hóa đơn nháp · ${invoice.status}`
              : undefined
          }
          headerClassName="flex-wrap"
          action={
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              {!invoice && (
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={isBusy}
                  onClick={() => void startDraftSale(pendingCustomer?.id ?? null).catch(() => undefined)}
                >
                  Tạo hóa đơn nháp
                </Button>
              )}
              {invoice?.status === 'DRAFT' && activeLines.length > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={isBusy}
                  onClick={() => void handleCheckQuote(false)}
                  icon={<RefreshCw aria-hidden="true" className="size-3.5" />}
                >
                  Kiểm tra giá
                </Button>
              )}
              {invoice?.status === 'DRAFT' && (
                <Button
                  type="button"
                  size="xs"
                  variant="danger"
                  disabled={isBusy}
                  onClick={() => {
                    setCancelError(undefined)
                    setIsCancelDialogOpen(true)
                  }}
                  icon={<XCircle aria-hidden="true" className="size-3.5" />}
                >
                  Hủy hóa đơn
                </Button>
              )}
              {(invoice?.status === 'PAID' || invoice?.status === 'CANCELLED') && (
                <Button type="button" size="xs" variant="primary" onClick={resetForNewSale}>
                  Giao dịch mới
                </Button>
              )}
            </div>
          }
          bodyClassName="space-y-4"
        >
          {panelError && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800"
              role="alert"
            >
              <span>{panelError}</span>
              {needsOpenShift && (
                <Link
                  to="/pos/shift"
                  className="font-semibold text-indigo-700 underline hover:text-indigo-900"
                >
                  Mở ca két ngay
                </Link>
              )}
            </div>
          )}

          {invoice?.status === 'PAID' && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800"
              role="status"
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <CheckCircle2 aria-hidden="true" className="size-4 text-emerald-600" />
                Hóa đơn {invoice.invoiceNo} đã thanh toán thành công · Bản sách đã chuyển SOLD.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() => printSaleInvoice(invoice)}
                  icon={<Printer aria-hidden="true" className="size-3.5" />}
                >
                  In hóa đơn
                </Button>
                {invoice.customer && (
                  <Link
                    to={`/customers/${invoice.customer.id}`}
                    className="font-semibold text-emerald-900 underline"
                  >
                    Xem hồ sơ khách ({formatVnd(invoice.customer.eligibleSpend)})
                  </Link>
                )}
              </div>
            </div>
          )}

          {invoice?.status === 'CANCELLED' && (
            <div
              className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-xs text-slate-700"
              role="status"
            >
              Hóa đơn nháp đã được hủy và toàn bộ bản sách đã được giải phóng.
            </div>
          )}

          {hasQuotePriceDiff && quotePreview && invoice?.status === 'DRAFT' && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
              role="status"
            >
              <span>
                Giá danh mục có thay đổi: tổng mới {formatVnd(quotePreview.totalPayable)} (đơn hiện tại{' '}
                {formatVnd(total)}).
              </span>
              <Button
                type="button"
                size="xs"
                variant="secondary"
                disabled={isBusy}
                onClick={() => void handleCheckQuote(true)}
              >
                Cập nhật theo giá mới
              </Button>
            </div>
          )}

          <PosScannerField
            label="Quét CopyBarcode bản sách"
            placeholder="Quét mã bản sách hoặc nhập mã (VD: BC-000003)…"
            disabled={!isDraftEditable}
            onScan={handleScanCopy}
          />

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-indigo-50/70 text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-3 font-bold">STT</th>
                  <th className="px-3 py-3 font-bold">CopyBarcode / Đầu sách — Tập</th>
                  <th className="px-3 py-3 font-bold">Grade</th>
                  <th className="px-3 py-3 text-right font-bold">Niêm yết</th>
                  <th className="px-3 py-3 text-right font-bold">Giảm</th>
                  <th className="px-3 py-3 text-right font-bold">Thành tiền</th>
                  <th className="px-2 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeLines.map((line, index) => (
                  <tr key={line.id} className="text-slate-600">
                    <td className="px-3 py-3 text-slate-400">{String(index + 1).padStart(2, '0')}</td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-slate-800">
                        {line.titleName}
                        {line.volumeLabel ? ` · ${line.volumeLabel}` : ''}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400">{line.copyBarcode}</div>
                    </td>
                    <td className="px-3 py-3">
                      <Badge variant={line.conditionGrade === 'A' ? 'success' : 'warning'} size="xs">
                        {line.conditionGrade}
                      </Badge>
                    </td>
                    <td className="px-3 py-3 text-right">{formatVnd(line.listPrice)}</td>
                    <td className="px-3 py-3 text-right">
                      {line.discountPct}%
                      {line.discountAmount > 0 && (
                        <div className="text-[10px] text-emerald-700">-{formatVnd(line.discountAmount)}</div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold text-slate-800">
                      {formatVnd(line.finalPrice)}
                    </td>
                    <td className="px-2 py-3">
                      {invoice?.status === 'DRAFT' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label={`Xóa ${line.titleName} ${line.copyBarcode}`}
                          className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:opacity-50"
                          onClick={() => void handleRemoveLine(line.id)}
                        >
                          <Trash2 aria-hidden="true" className="size-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {activeLines.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                      {saleQuery.isFetching
                        ? 'Đang tải thông tin hóa đơn…'
                        : 'Chưa có bản sách.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
            <span className="text-slate-500">{activeLines.length} bản sách · Tổng tiền hàng</span>
            <strong className="text-lg text-slate-900">{formatVnd(subtotal)}</strong>
          </div>
        </Card>

        <Card title="Xem trước hóa đơn">
          <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            <div className="flex items-center justify-between font-bold text-slate-800">
              <span>NHÀ SÁCH MÂY</span>
              <span className="font-mono">{invoice?.invoiceNo ?? 'NHÁP'}</span>
            </div>
            <div>
              Khách hàng: <strong className="text-slate-800">{effectiveCustomerName}</strong> (
              {TIER_LABELS[effectiveTierName]})
            </div>
            <div className="flex justify-between">
              <span>{activeLines.length} bản sách</span>
              <span>{formatVnd(subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Giảm thành viên ({effectiveDiscountPct === undefined ? '—' : `${effectiveDiscountPct}%`})</span>
              <span>-{formatVnd(discount)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold text-slate-900">
              <span>{invoice?.status === 'PAID' ? 'Đã thanh toán' : 'Tạm tính'}</span>
              <span>{formatVnd(total)}</span>
            </div>
            {invoice?.status === 'PAID' && lastPayment && (
              <div className="flex justify-between text-[11px] text-slate-500">
                <span>Mã giao dịch: {lastPayment.paymentNo}</span>
                <span>Tiền thừa: {formatVnd(lastPayment.changeAmount)}</span>
              </div>
            )}
          </div>
        </Card>
      </div>

      <div className="min-w-0 space-y-4">
        <Card title="Khách hàng & Thanh toán" bodyClassName="space-y-4">
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                  <UserRound aria-hidden="true" className="size-4" />
                </span>
                <div>
                  <div className="text-sm font-semibold text-slate-900">{effectiveCustomerName}</div>
                  <div className="text-[11px] text-slate-500">{effectiveCustomerPhone}</div>
                </div>
              </div>
              <Badge variant={isWalkIn ? 'neutral' : 'brand'} size="xs">
                {isWalkIn ? 'Vãng lai' : TIER_LABELS[effectiveTierName]}
              </Badge>
            </div>

            {isDraftEditable && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={isBusy}
                  onClick={() => setIsCustomerPickerOpen((open) => !open)}
                  icon={<UserRound aria-hidden="true" className="size-3.5" />}
                >
                  {isCustomerPickerOpen ? 'Đóng tìm khách' : 'Chọn khách hàng'}
                </Button>
                {!isWalkIn && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => void handleSelectCustomer(null)}
                  >
                    Dùng khách vãng lai
                  </Button>
                )}
              </div>
            )}

            <div className="mt-2 text-[11px] text-slate-500">{statusMessage}</div>

            {isCustomerPickerOpen && isDraftEditable && (
              <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                <TextField
                  label="Tìm khách hàng (tên hoặc SĐT)"
                  value={customerSearch}
                  onChange={(event) => setCustomerSearch(event.target.value)}
                  placeholder="Nhập SĐT hoặc họ tên…"
                  suffix={<Search aria-hidden="true" className="size-4 text-slate-400" />}
                />
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {customerSearchQuery.isPending && (
                    <div className="px-2 py-2 text-xs text-slate-500">Đang tìm khách hàng…</div>
                  )}
                  {(customerSearchQuery.data?.items ?? []).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSelectCustomer(item)}
                      className="flex w-full items-center justify-between rounded-lg border border-slate-100 px-2.5 py-2 text-left text-xs hover:border-indigo-200 hover:bg-indigo-50/70"
                    >
                      <span>
                        <strong className="block text-slate-800">{item.fullName}</strong>
                        <span className="text-[11px] text-slate-500">{item.phone}</span>
                      </span>
                      <Badge variant="brand" size="xs">
                        {TIER_LABELS[item.tierName as MembershipTierName] ?? item.tierName}
                      </Badge>
                    </button>
                  ))}
                  {!customerSearchQuery.isPending && (customerSearchQuery.data?.items.length ?? 0) === 0 && (
                    <div className="px-2 py-2 text-xs text-slate-500">Không tìm thấy khách hàng phù hợp.</div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-indigo-50/70 p-3 text-xs text-indigo-800">
            <div className="font-semibold">Tổng thanh toán</div>
            <div className="mt-1 text-2xl font-bold text-indigo-600">{formatVnd(total)}</div>
            {discount > 0 && (
              <div className="mt-1 text-emerald-700">
                Đã giảm {formatVnd(discount)} theo hạng thành viên
              </div>
            )}
          </div>

          <PosPaymentPanel
            total={total}
            method={paymentMethod}
            status={paymentStatus}
            payment={paymentQuery.data}
            currentSale={currentSale}
            staleLinkNotice={invoice?.status === 'DRAFT' && staleLinkNotice === invoice.id}
            cashReceived={displayedCashReceived}
            onCashReceivedChange={isDraftEditable ? setCashReceived : undefined}
            loading={completeSaleMutation.isPending || createPaymentMutation.isPending || createPayOsLinkMutation.isPending}
            disabled={Boolean(paymentDisabledReason)}
            disabledReason={paymentDisabledReason}
            onMethodChange={(method) => setPaymentMethod(method)}
            onComplete={() => void handleCompleteCashSale()}
            onCreatePayOsLink={(forceRegenerate) => void handleCreatePayOsLink(forceRegenerate)}
            onSyncPayOsPayment={() => void handleSyncPayOs()}
            isSyncingPayOs={syncPayOsMutation.isPending}
            returnState={returnedPaymentId === activePaymentId ? returnState : null}
            actionLabel="Thanh toán & In hóa đơn"
          />
        </Card>
      </div>

      {isCancelDialogOpen && (
        <ConfirmationDialog
          title="Hủy hóa đơn bán nháp"
          message="Hóa đơn sẽ chuyển sang trạng thái đã hủy và toàn bộ bản sách đang giữ sẽ được giải phóng ngay."
          error={cancelError}
          onClose={() => setIsCancelDialogOpen(false)}
          actions={
            <div className="space-y-3">
              <TextField
                label="Lý do hủy (tùy chọn)"
                maxLength={500}
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                placeholder="VD: Khách đổi ý không mua…"
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setIsCancelDialogOpen(false)}>
                  Đóng
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  loading={cancelSaleMutation.isPending}
                  onClick={() => void handleConfirmCancel()}
                >
                  Xác nhận hủy
                </Button>
              </div>
            </div>
          }
        />
      )}
    </div>
  )
}
