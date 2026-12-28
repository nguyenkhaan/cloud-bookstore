import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { isNoCashSessionMessage, warnNoCashSession } from '../cash-session-toast'
import { posPaths } from '../pos.route'
import { notify } from '@/components/common/Toast'
import type { Customer } from '@/features/customers/customers.type'
import { useMembershipPolicy } from '@/features/settings/settings.hook'
import { useAddSaleLineMutation, useCancelSaleMutation, useCompleteSaleMutation, useCreateSaleMutation, useQuoteSaleMutation, useRemoveSaleLineMutation, useSaleDetailQuery, useUpdateSaleCustomerMutation } from '../pos-sale.hook'
import { retireCachedDraftPayment, useCreatePaymentMutation, useCreatePayOsLinkMutation, usePaymentDetailQuery, useSyncPayOsPaymentMutation } from '../pos-payment.hook'
import { printSaleInvoice } from '../pos-print'
import { getPayOsDisplay, parsePayOsReturnState } from '../pos-payment-display'
import { publishDraftChange, publishPaymentSelection } from '../pos-display-channel'
import { PosSaleApiError, type MembershipTierName, type SaleQuote } from '../pos-sale.service'
import type { PaymentMethod, PaymentStatus } from '../pos-transaction.type'
import { formatVnd, groupLinesByEdition } from '../pos-transaction.utils'
import { catalogQueryKeys } from '@/features/catalog/catalog.hook'
import { usePermissions } from '@/hooks/usePermissions'

export interface PosSalePanelProps {
  resetSignal?: number
}

export const ACTIVE_SALE_STORAGE_KEY = 'cloud-bookstore.pos.active-sale-id'
export const AUTO_QUOTE_DEBOUNCE_MS = 400

/** A scanned copy shown immediately while the server holds it (PDR-012 §1, spec A1.3). */
export type PendingSaleLine = {
  key: string
  barcode: string
  status: 'holding' | 'error'
  message?: string
}

/** Customer chosen at the counter but not yet confirmed by the server (spec A1.1). */
export type CustomerSync =
  | { status: 'idle' }
  | { status: 'saving'; optimistic: Customer | null; previous: Customer | null }

export const TIER_LABELS: Record<MembershipTierName, string> = {
  REGULAR: 'Thường',
  SILVER: 'Bạc',
  GOLD: 'Vàng',
}

export function normalizeTierName(value?: string | null): MembershipTierName {
  if (value === 'GOLD' || value === 'SILVER' || value === 'REGULAR') return value
  return 'REGULAR'
}

export function readStoredSaleId(): string | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(ACTIVE_SALE_STORAGE_KEY) : null
  } catch {
    return null
  }
}

export function writeStoredSaleId(id: string | null) {
  try {
    if (typeof window === 'undefined') return
    if (id) window.sessionStorage.setItem(ACTIVE_SALE_STORAGE_KEY, id)
    else window.sessionStorage.removeItem(ACTIVE_SALE_STORAGE_KEY)
  } catch {
    // Ignore storage failures in restricted browser environments.
  }
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pos-sale-${crypto.randomUUID()}`
  }
  return `pos-sale-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function toErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof PosSaleApiError) return error.message
  if (error instanceof Error && error.message.trim()) return error.message
  return fallback
}
export function usePosSale({ resetSignal = 0 }: PosSalePanelProps) {
  const { search } = useLocation()
  const navigate = useNavigate()
  const canSuggestCopies = usePermissions().can('Editions.SearchAvailableCopies')
  const returnState = parsePayOsReturnState(search)
  const returnedPaymentId = returnState ? new URLSearchParams(search).get('paymentId') : null
  const [selectedSaleId, setActiveSaleId] = useState<string | null>(() => readStoredSaleId())
  const [pendingCustomer, setPendingCustomer] = useState<Customer | null>(null)
  const [customerSync, setCustomerSync] = useState<CustomerSync>({ status: 'idle' })
  const [customerError, setCustomerError] = useState<string | null>(null)
  const [pendingLines, setPendingLines] = useState<PendingSaleLine[]>([])
  const [removingLineIds, setRemovingLineIds] = useState<ReadonlySet<string>>(new Set())
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [pickerGroupKey, setPickerGroupKey] = useState<string | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(() => returnedPaymentId ? 'payos' : 'cash')
  const [cashReceived, setCashReceived] = useState<number>(0)
  const [activePaymentId, setActivePaymentId] = useState<string | null>(returnedPaymentId)
  const [staleLinkNotice, setStaleLinkNotice] = useState<string | null>(null)
  const [panelError, setPanelError] = useState<string | null>(null)
  const [quotePreview, setQuotePreview] = useState<SaleQuote | null>(null)
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelError, setCancelError] = useState<string | undefined>(undefined)

  const idempotencyKeyRef = useRef<string>(createIdempotencyKey())
  const prevResetSignalRef = useRef<number>(resetSignal)
  /** Latest customer the cashier picked, read by async work started before the pick. */
  const pendingCustomerRef = useRef<Customer | null>(null)
  /** One draft creation shared by scans that arrive before the first draft exists. */
  const draftPromiseRef = useRef<Promise<string> | null>(null)
  /** Line adds/removes run one at a time so the server recalculates totals from a consistent cart. */
  const lineQueueRef = useRef<Promise<unknown>>(Promise.resolve())
  const pendingKeyRef = useRef(0)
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

  function clearSaleState() {
    setActiveSaleId(null)
    setPendingCustomer(null)
    pendingCustomerRef.current = null
    setCustomerSync({ status: 'idle' })
    setCustomerError(null)
    setPendingLines([])
    setRemovingLineIds(new Set())
    setQuoteError(null)
    setCashReceived(0)
    setActivePaymentId(null)
    setStaleLinkNotice(null)
    setPanelError(null)
    setQuotePreview(null)
    draftPromiseRef.current = null
    idempotencyKeyRef.current = createIdempotencyKey()
  }

  useEffect(() => {
    if (prevResetSignalRef.current === resetSignal) return
    prevResetSignalRef.current = resetSignal
    clearSaleState()
  }, [resetSignal])

  const resetForNewSale = () => {
    clearSaleState()
    setPaymentMethod('cash')
  }

  // Only money and cancellation lock the panel; scans, removals and customer changes lock their own row (spec A1.1, A1.3).
  const isBusy =
    cancelSaleMutation.isPending ||
    completeSaleMutation.isPending ||
    createPaymentMutation.isPending ||
    createPayOsLinkMutation.isPending
  const isSavingCustomer = customerSync.status === 'saving'
  const holdingLineCount = pendingLines.filter((line) => line.status === 'holding').length

  const activeLines = useMemo(
    () => (invoice?.lines ?? []).filter((line) => line.status === 'ACTIVE'),
    [invoice],
  )
  const lineGroups = useMemo(() => groupLinesByEdition(activeLines), [activeLines])
  const subtotal = invoice?.subtotal ?? 0
  const discount = invoice?.discountTotal ?? 0
  const total = invoice?.totalPayable ?? 0
  const currentSale = invoice ? { sourceStatus: invoice.status, totalPayable: total, customerId: invoice.customerId, lines: activeLines } : undefined
  const invoiceStatus = invoice?.status ?? 'DRAFT'
  const isDraftEditable = !invoice || invoiceStatus === 'DRAFT'

  // While the server confirms a customer change, show the cashier's pick and its policy discount.
  const localCustomer = customerSync.status === 'saving' ? customerSync.optimistic : invoice ? undefined : pendingCustomer
  const usesLocalCustomer = localCustomer !== undefined
  const localDiscountPct = (customer: Customer | null) => customer
    ? membershipPolicy?.tiers.find(tier => tier.name === customer.tierName)?.saleDiscountPct
    : 0
  const effectiveTierName: MembershipTierName = usesLocalCustomer
    ? normalizeTierName(localCustomer?.tierName)
    : invoice?.appliedTierName ?? 'REGULAR'
  const effectiveDiscountPct = usesLocalCustomer ? localDiscountPct(localCustomer) : invoice?.appliedDiscountPct
  const effectiveCustomerName = usesLocalCustomer
    ? localCustomer?.fullName ?? 'Khách vãng lai'
    : invoice?.customer?.fullName ?? 'Khách vãng lai'
  const effectiveCustomerPhone = usesLocalCustomer ? localCustomer?.phone : invoice?.customer?.phone
  const isWalkIn = usesLocalCustomer ? !localCustomer : invoice ? invoice.isWalkIn : true

  const statusMessage = isWalkIn
    ? null
    : `Hạng ${TIER_LABELS[effectiveTierName]}, ${effectiveDiscountPct === undefined ? 'đang tải ưu đãi' : `giảm ${effectiveDiscountPct}%`}`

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

  /** Creates the draft once, even when several scans arrive before it exists. Resolves the draft id. */
  const ensureDraftSale = (): Promise<string> => {
    if (invoice?.status === 'DRAFT') return Promise.resolve(invoice.id)
    if (draftPromiseRef.current) return draftPromiseRef.current
    setPanelError(null)
    const requestedCustomer = pendingCustomerRef.current
    const promise = createSaleMutation.mutateAsync({ customerId: requestedCustomer?.id ?? null })
      .then((created) => {
        setActiveSaleId(created.id)
        setStaleLinkNotice(null)
        setQuotePreview(null)
        idempotencyKeyRef.current = createIdempotencyKey()
        // The cashier may have picked a customer while the draft was being created.
        const latest = pendingCustomerRef.current
        if ((latest?.id ?? null) !== (created.customerId ?? null)) {
          syncCustomerToServer(created.id, latest, requestedCustomer)
        }
        return created.id
      })
      .catch((error: unknown) => {
        const message = toErrorMessage(error, 'Không thể tạo hóa đơn.')
        if (error instanceof PosSaleApiError && error.status === 409 && isNoCashSessionMessage(message)) {
          warnNoCashSession(() => navigate(posPaths.cash))
        } else {
          setPanelError(message)
        }
        throw error
      })
      .finally(() => {
        draftPromiseRef.current = null
      })
    draftPromiseRef.current = promise
    return promise
  }

  /** Runs line changes one after another; the UI never waits on this chain. */
  const enqueueLineChange = <T,>(task: () => Promise<T>): Promise<T> => {
    const run = lineQueueRef.current.then(task, task)
    lineQueueRef.current = run.catch(() => undefined)
    return run
  }

  const applyServerTotals = (totalPayable: number) => {
    setCashReceived((current) => (current === 0 || current < totalPayable ? totalPayable : current))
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

  /** Shows the copy at once and holds it in the background (spec A1.3). */
  const handleScanCopy = (barcode: string): string | undefined => {
    const normalized = barcode.trim().toUpperCase()
    if (activeLines.some((line) => line.copyBarcode.toUpperCase() === normalized) ||
      pendingLines.some((line) => line.barcode.toUpperCase() === normalized && line.status === 'holding')) {
      return `${barcode} đã có trong giỏ.`
    }
    setPanelError(null)
    const key = `pending-${pendingKeyRef.current++}`
    setPendingLines((lines) => [...lines.filter((line) => line.barcode.toUpperCase() !== normalized), { key, barcode, status: 'holding' }])

    void ensureDraftSale()
      .then((saleId) => enqueueLineChange(() => addLineMutation.mutateAsync({ id: saleId, copyBarcode: barcode })))
      .then((updated) => {
        setPendingLines((lines) => lines.filter((line) => line.key !== key))
        void queryClient.invalidateQueries({ queryKey: catalogQueryKeys.availabilityAll })
        setQuotePreview(null)
        resetDraftPayment(updated.id)
        applyServerTotals(updated.totalPayable)
      })
      .catch((error: unknown) => {
        const message = toErrorMessage(error, `Không thêm được ${barcode}.`)
        if (error instanceof PosSaleApiError && error.status === 409 && isNoCashSessionMessage(message)) {
          warnNoCashSession(() => navigate(posPaths.cash))
        }
        setPendingLines((lines) => lines.map((line) => (line.key === key ? { ...line, status: 'error', message } : line)))
      })
    return undefined
  }

  const dismissPendingLine = (key: string) => {
    setPendingLines((lines) => lines.filter((line) => line.key !== key))
  }

  /** Sends a customer change without blocking the counter; restores the previous customer on failure. */
  const syncCustomerToServer = (saleId: string, selected: Customer | null, previous: Customer | null) => {
    setCustomerSync({ status: 'saving', optimistic: selected, previous })
    setCustomerError(null)
    void updateCustomerMutation.mutateAsync({ id: saleId, customerId: selected?.id ?? null })
      .then((updated) => {
        // Ignore a stale response if the cashier picked someone else meanwhile.
        if ((pendingCustomerRef.current?.id ?? null) !== (selected?.id ?? null)) return
        setCustomerSync({ status: 'idle' })
        setQuotePreview(null)
        resetDraftPayment(updated.id)
        applyServerTotals(updated.totalPayable)
        void queryClient.invalidateQueries({ queryKey: ['pos-sales', 'detail', updated.id] })
      })
      .catch((error: unknown) => {
        if ((pendingCustomerRef.current?.id ?? null) !== (selected?.id ?? null)) return
        pendingCustomerRef.current = previous
        setPendingCustomer(previous)
        setCustomerSync({ status: 'idle' })
        setCustomerError(toErrorMessage(error, 'Không đổi được khách. Đã giữ khách cũ.'))
      })
  }

  const handleSelectCustomer = (selected: Customer | null) => {
    setPanelError(null)
    setCustomerError(null)
    const previous = customerSync.status === 'saving'
      ? customerSync.previous
      : invoice ? (invoice.customer ? pendingCustomer : null) : pendingCustomer
    pendingCustomerRef.current = selected
    setPendingCustomer(selected)
    if (invoice?.status === 'DRAFT') syncCustomerToServer(invoice.id, selected, previous)
  }

  const handleRemoveLine = (lineId: string) => {
    if (!invoice || invoice.status !== 'DRAFT' || removingLineIds.has(lineId)) return
    setPanelError(null)
    setRemovingLineIds((ids) => new Set(ids).add(lineId))
    const saleId = invoice.id
    void enqueueLineChange(() => removeLineMutation.mutateAsync({ id: saleId, lineId }))
      .then((updated) => {
        void queryClient.invalidateQueries({ queryKey: catalogQueryKeys.availabilityAll })
        setQuotePreview(null)
        resetDraftPayment(updated.id)
        if (updated.totalPayable === 0) setCashReceived(0)
      })
      .catch((error: unknown) => {
        setPanelError(toErrorMessage(error, 'Không bỏ được dòng này.'))
      })
      .finally(() => {
        setRemovingLineIds((ids) => {
          const next = new Set(ids)
          next.delete(lineId)
          return next
        })
      })
  }

  const handleCheckQuote = async (applyToDraft: boolean) => {
    if (!invoice || invoice.status !== 'DRAFT') return
    setQuoteError(null)
    try {
      const result = await quoteSaleMutation.mutateAsync({
        id: invoice.id,
        payload: { applyToDraft },
      })
      setQuotePreview(applyToDraft ? null : result)
      if (applyToDraft) {
        resetDraftPayment(invoice.id)
        applyServerTotals(result.totalPayable)
        notify.success('Đã cập nhật theo giá mới.')
      }
    } catch (error) {
      setQuoteError(toErrorMessage(error, 'Chưa kiểm tra được giá.'))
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
    if (holdingLineCount > 0) return 'Đang giữ sách, chờ một chút.'
    if (!invoice || activeLines.length === 0) return 'Quét ít nhất 1 bản sách để thanh toán.'
    if (isSavingCustomer) return 'Đang cập nhật khách hàng.'
    if (quoteError) return 'Chưa kiểm tra được giá. Bấm “Thử lại”.'
    if (paymentMethod === 'payos') return undefined
    if (cashReceived < total) {
      return `Tiền khách đưa (${formatVnd(cashReceived)}) chưa đủ tổng thanh toán (${formatVnd(total)}).`
    }
    return undefined
  }, [activeLines.length, cashReceived, holdingLineCount, invoice, isSavingCustomer, paymentMethod, quoteError, total])

  // Price check runs by itself whenever the confirmed cart changes (spec A1.4).
  const quoteRef = useRef(handleCheckQuote)
  useEffect(() => {
    quoteRef.current = handleCheckQuote
  })
  const cartSignature = invoice?.status === 'DRAFT' && holdingLineCount === 0
    ? `${invoice.id}:${activeLines.map((line) => line.id).join(',')}`
    : ''
  useEffect(() => {
    if (!cartSignature || cartSignature.endsWith(':')) return
    const timer = window.setTimeout(() => void quoteRef.current(false), AUTO_QUOTE_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [cartSignature])

  const hasQuotePriceDiff = quotePreview?.lines.some((line) => line.priceChangedSinceScan) ?? false
  return {
    canSuggestCopies,
    returnState,
    returnedPaymentId,
    customerError,
    pendingLines,
    removingLineIds,
    quoteError,
    pickerGroupKey,
    setPickerGroupKey,
    paymentMethod,
    setPaymentMethod,
    setCashReceived,
    activePaymentId,
    staleLinkNotice,
    panelError,
    setPanelError,
    quotePreview,
    isCancelDialogOpen,
    setIsCancelDialogOpen,
    cancelReason,
    setCancelReason,
    cancelError,
    setCancelError,
    cancelSaleMutation,
    completeSaleMutation,
    createPaymentMutation,
    createPayOsLinkMutation,
    syncPayOsMutation,
    paymentQuery,
    saleQuery,
    invoice,
    resetForNewSale,
    isBusy,
    isSavingCustomer,
    holdingLineCount,
    activeLines,
    lineGroups,
    subtotal,
    discount,
    total,
    currentSale,
    isDraftEditable,
    effectiveTierName,
    effectiveDiscountPct,
    effectiveCustomerName,
    effectiveCustomerPhone,
    isWalkIn,
    statusMessage,
    paymentStatus,
    displayedCashReceived,
    handleScanCopy,
    dismissPendingLine,
    handleSelectCustomer,
    handleRemoveLine,
    handleCheckQuote,
    handleConfirmCancel,
    handleCompleteCashSale,
    handleCreatePayOsLink,
    handleSyncPayOs,
    paymentDisabledReason,
    hasQuotePriceDiff,
  }
}
