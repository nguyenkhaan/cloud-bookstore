import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { notify } from '@/components/common/Toast'
import { catalogQueryKeys } from '@/features/catalog/catalog.hook'
import { CatalogApiError, getCopyByBarcode } from '@/features/catalog/catalog.service'
import type { BookCopy } from '@/features/catalog/catalog.type'
import { updateCustomer } from '@/features/customers/customers.service'
import type { Customer } from '@/features/customers/customers.type'
import { useMembershipPolicy } from '@/features/settings/settings.hook'
import { usePermissions } from '@/hooks/usePermissions'
import { useCreatePaymentMutation, useCreatePayOsLinkMutation, usePaymentDetailQuery, useSyncPayOsPaymentMutation } from '../pos-payment.hook'
import { publishPaymentSelection } from '../pos-display-channel'
import { printRentalSlip } from '../pos-print'
import { rentalQueryKeys, useAddRentalLineMutation, useCancelRentalMutation, useCompleteRentalMutation, useCreateRentalMutation, useRemoveRentalLineMutation, useRentalDetailQuery, useRentalsQuery } from '../pos-rental.hook'
import type { RentalDetail } from '../pos-rental.type'
import { createIdempotencyKey, formatRentalDateTime, formatTierName, rentableProblem } from '../pos-rental.utils'
import type { PaymentMethod, PaymentStatus } from '../pos-transaction.type'

export const DAYS_DEBOUNCE_MS = 300
export const DEFAULT_RENTAL_DAYS = 7

/**
 * A copy scanned before a customer is chosen (PDR-012 §2). It is checked on the client but not held;
 * it is held together with the others when the customer is picked.
 */
export type QueuedRentalCopy = {
  key: string
  barcode: string
  status: 'checking' | 'ready' | 'invalid'
  message?: string
  copy?: BookCopy
}

export type RejectedCopy = { copyBarcode: string; reason: string }

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback
}
export function usePosRental() {
  const queryClient = useQueryClient()
  const canSuggestCopies = usePermissions().can('Editions.SearchAvailableCopies')
  const { data: membershipPolicy } = useMembershipPolicy()
  const [activeSlipId, setActiveSlipId] = useState<string | null>(null)
  const [rentalDays, setRentalDays] = useState<number>(DEFAULT_RENTAL_DAYS)
  const [previewDays, setPreviewDays] = useState<number>(DEFAULT_RENTAL_DAYS)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('idle')
  const [cashReceived, setCashReceived] = useState<number>(0)
  const [bankReference, setBankReference] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() => createIdempotencyKey('dep'))
  const [actionError, setActionError] = useState<string | null>(null)
  const [identityDraft, setIdentityDraft] = useState<{ slipId: string; nationalId: string; address: string } | null>(null)
  const [isSavingIdentity, setIsSavingIdentity] = useState(false)
  const [completedSlip, setCompletedSlip] = useState<RentalDetail | null>(null)
  const [activePaymentId, setActivePaymentId] = useState<string | null>(null)
  const [queued, setQueued] = useState<QueuedRentalCopy[]>([])
  const [rejected, setRejected] = useState<RejectedCopy[]>([])
  const [pickerGroupKey, setPickerGroupKey] = useState<string | null>(null)
  const queueKeyRef = useRef(0)

  // The fee preview follows the day count only after typing pauses (spec A1.8).
  useEffect(() => {
    const timer = window.setTimeout(() => setPreviewDays(rentalDays), DAYS_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [rentalDays])

  const draftsQuery = useRentalsQuery({ status: 'DRAFT', page: 1, pageSize: 5 })
  const detailQuery = useRentalDetailQuery(activeSlipId, previewDays > 0 ? previewDays : undefined, Boolean(activeSlipId))
  const paymentQuery = usePaymentDetailQuery(activePaymentId, Boolean(activePaymentId))

  const createMutation = useCreateRentalMutation()
  const addLineMutation = useAddRentalLineMutation()
  const removeLineMutation = useRemoveRentalLineMutation()
  const cancelMutation = useCancelRentalMutation()
  const completeMutation = useCompleteRentalMutation()
  const createPaymentMutation = useCreatePaymentMutation()
  const createPayOsLinkMutation = useCreatePayOsLinkMutation()
  const syncPayOsMutation = useSyncPayOsPaymentMutation()

  useEffect(() => {
    if (paymentQuery.data?.status === 'SUCCEEDED' && activeSlipId && !completedSlip) {
      void detailQuery.refetch().then((res) => {
        if (res.data && res.data.status === 'ACTIVE') {
          setCompletedSlip(res.data)
          setPaymentStatus('success')
          notify.success(`Đã thu cọc qua PayOS cho phiếu ${res.data.slipNo}.`)
        }
      })
    }
  }, [paymentQuery.data?.status, activeSlipId, completedSlip, detailQuery])

  const slip = completedSlip ?? detailQuery.data ?? null
  const isDraft = slip?.status === 'DRAFT' || slip?.status === 'AWAITING_DEPOSIT'
  const lines = slip?.lines ?? []
  const maxRentalDays = slip?.tier.maxRentalDays
  const effectiveRentalDays = Math.min(Math.max(1, rentalDays), maxRentalDays ?? rentalDays)
  const totalDeposit = slip?.totalDeposit ?? 0
  const rentalFeePreview = slip?.previewFeeForRequestedDays ?? slip?.estimatedRentFee ?? 0
  const queuedForHold = queued.filter((item) => item.status !== 'invalid')
  const queuedDeposit = queuedForHold.reduce((sum, item) => sum + (item.copy?.sellingPrice ?? 0), 0)
  const needsIdentity = Boolean(slip && isDraft && slip.requiresIdentityVerification && !slip.hasRequiredIdentity)
  const identityNationalId =
    slip && identityDraft?.slipId === slip.id ? identityDraft.nationalId : (slip?.customer.nationalId ?? '')
  const identityAddress =
    slip && identityDraft?.slipId === slip.id ? identityDraft.address : (slip?.customer.address ?? '')
  const identityComplete = identityNationalId.trim().length > 0 && identityAddress.trim().length > 0

  const projectedDueDate = useMemo(() => {
    const target = new Date()
    target.setDate(target.getDate() + effectiveRentalDays)
    return formatRentalDateTime(target.toISOString())
  }, [effectiveRentalDays])

  const rentalWarning = useMemo(() => {
    if (!slip) return queuedForHold.length > 0 ? 'Chọn khách để giữ sách và thu cọc.' : 'Quét sách và chọn khách để thu cọc.'
    if (!isDraft) return undefined
    if (lines.length === 0) return 'Quét ít nhất 1 bản sách để tính cọc.'
    if (slip.tier.remainingBookQuota < 0) {
      return `Vượt hạn mức ${slip.tier.maxBooks} cuốn của hạng ${formatTierName(slip.tier.name)}.`
    }
    if (needsIdentity && !identityComplete) return 'Nhập CCCD và địa chỉ (cọc trên 1.000.000đ).'
    if (previewDays !== rentalDays) return 'Đang tính lại phí thuê…'
    if (paymentMethod === 'cash' && cashReceived > 0 && cashReceived < totalDeposit) {
      return 'Tiền khách đưa ít hơn tiền cọc.'
    }
    return undefined
  }, [cashReceived, identityComplete, isDraft, lines.length, needsIdentity, paymentMethod, previewDays, queuedForHold.length, rentalDays, slip, totalDeposit])

  const resetForNewRental = () => {
    setActiveSlipId(null)
    setCompletedSlip(null)
    setActivePaymentId(null)
    setRentalDays(DEFAULT_RENTAL_DAYS)
    setPreviewDays(DEFAULT_RENTAL_DAYS)
    setPaymentMethod('cash')
    setPaymentStatus('idle')
    setCashReceived(0)
    setBankReference('')
    setActionError(null)
    setQueued([])
    setRejected([])
    setIdempotencyKey(createIdempotencyKey('dep'))
  }

  /** Picking the customer creates the draft and holds every queued copy in one request (spec A1.7). */
  const handleSelectCustomer = async (customer: Customer) => {
    if (createMutation.isPending) return
    setActionError(null)
    setCompletedSlip(null)
    const tierMaxDays = membershipPolicy?.tiers.find((tier) => tier.name === customer.tierName)?.maxRentalDays
    const days = Math.max(1, tierMaxDays ? Math.min(rentalDays, tierMaxDays) : rentalDays)
    const toHold = queued.filter((item) => item.status !== 'invalid')
    const invalid = queued.filter((item) => item.status === 'invalid')
    try {
      const created = await createMutation.mutateAsync({
        customerId: customer.id,
        rentalDays: days,
        copyBarcodes: toHold.map((item) => item.barcode),
      })
      const clampedDays = Math.min(days, created.tier.maxRentalDays)
      queryClient.setQueryData(rentalQueryKeys.detail(created.id, clampedDays), created)
      setRentalDays(clampedDays)
      setPreviewDays(clampedDays)
      setActiveSlipId(created.id)
      setPaymentStatus('idle')
      setIdempotencyKey(createIdempotencyKey('dep'))
      setQueued([])
      setRejected([
        ...(created.rejectedLines ?? []),
        ...invalid.map((item) => ({ copyBarcode: item.barcode, reason: item.message ?? 'Không thuê được.' })),
      ])
      notify.success(`Đã lập phiếu ${created.slipNo} và giữ ${created.lines.length} bản cho ${created.customer.fullName}.`)
    } catch (err) {
      const message = errorText(err, 'Không lập được phiếu cho khách này.')
      setActionError(message)
      notify.error(message)
    }
  }

  const handleResumeDraft = (slipId: string) => {
    setActionError(null)
    setCompletedSlip(null)
    setQueued([])
    setRejected([])
    setActiveSlipId(slipId)
    setPaymentStatus('idle')
    setIdempotencyKey(createIdempotencyKey('dep'))
  }

  /** Before a customer is chosen: check the copy and queue it without holding (spec A1.6). */
  const queueCopy = (barcode: string): string | undefined => {
    const normalized = barcode.trim().toUpperCase()
    if (queued.some((item) => item.barcode.toUpperCase() === normalized && item.status !== 'invalid')) {
      return `${barcode} đã có trong danh sách.`
    }
    const key = `queued-${queueKeyRef.current++}`
    setQueued((items) => [
      ...items.filter((item) => item.barcode.toUpperCase() !== normalized),
      { key, barcode, status: 'checking' },
    ])
    void queryClient
      .query({ queryKey: catalogQueryKeys.copyByBarcode(barcode), queryFn: () => getCopyByBarcode(barcode), staleTime: 0 })
      .then((copy) => {
        const problem = rentableProblem(copy)
        setQueued((items) => items.map((item) => (item.key === key
          ? { ...item, barcode: copy.copyBarcode, copy, status: problem ? 'invalid' : 'ready', message: problem ?? undefined }
          : item)))
      })
      .catch((error: unknown) => {
        const message = error instanceof CatalogApiError && error.status === 404
          ? `Không tìm thấy bản sách ${barcode}.`
          : errorText(error, `Không kiểm tra được ${barcode}.`)
        setQueued((items) => items.map((item) => (item.key === key ? { ...item, status: 'invalid', message } : item)))
      })
    return undefined
  }

  const handleScanCopy = async (barcode: string): Promise<string | undefined> => {
    if (!slip) return queueCopy(barcode)
    if (!isDraft) return 'Phiếu đã kích hoạt. Tạo phiếu mới để thuê thêm.'
    setActionError(null)
    try {
      const updated = await addLineMutation.mutateAsync({
        slipId: slip.id,
        payload: {
          copyBarcode: barcode,
          rentalDays: Math.min(Math.max(1, rentalDays), slip.tier.maxRentalDays),
        },
      })
      queryClient.setQueryData(rentalQueryKeys.detail(updated.id, previewDays), updated)
      void queryClient.invalidateQueries({ queryKey: catalogQueryKeys.availabilityAll })
      return undefined
    } catch (err) {
      return errorText(err, 'Không thêm được bản này vào phiếu.')
    }
  }

  const handleRemoveLine = async (lineId: string) => {
    if (!slip || !isDraft) return
    setActionError(null)
    try {
      const updated = await removeLineMutation.mutateAsync({ slipId: slip.id, lineId })
      queryClient.setQueryData(rentalQueryKeys.detail(updated.id, previewDays), updated)
      void queryClient.invalidateQueries({ queryKey: catalogQueryKeys.availabilityAll })
    } catch (err) {
      const message = errorText(err, 'Không bỏ được bản này khỏi phiếu.')
      setActionError(message)
      notify.error(message)
    }
  }

  const handleCancelDraft = async () => {
    if (!slip || !isDraft) return
    setActionError(null)
    try {
      await cancelMutation.mutateAsync({
        slipId: slip.id,
        payload: { reason: 'Hủy phiếu thuê nháp tại quầy POS' },
      })
      notify.success(`Đã hủy phiếu ${slip.slipNo}.`)
      resetForNewRental()
    } catch (err) {
      const message = errorText(err, 'Không hủy được phiếu.')
      setActionError(message)
      notify.error(message)
    }
  }

  const identityPayload = () => (needsIdentity
    ? { nationalId: identityNationalId.trim(), address: identityAddress.trim() }
    : {})

  const handleCompleteDeposit = async () => {
    if (!slip || !isDraft || completeMutation.isPending) return
    setActionError(null)
    try {
      const activated = await completeMutation.mutateAsync({
        slipId: slip.id,
        payload: {
          paymentMethod: paymentMethod === 'cash' ? 'CASH' : 'BANK_TRANSFER',
          idempotencyKey,
          cashReceived: paymentMethod === 'cash' ? (cashReceived > 0 ? cashReceived : totalDeposit) : null,
          bankReference: paymentMethod === 'payos' ? bankReference.trim() || null : null,
          rentalDays: Math.min(Math.max(1, rentalDays), slip.tier.maxRentalDays),
          // CCCD/address travel with the deposit instead of a separate save (spec A1.9).
          ...identityPayload(),
        },
      })
      setCompletedSlip(activated)
      setPaymentStatus('success')
      notify.success(`Đã thu cọc phiếu ${activated.slipNo}.`)
      printRentalSlip(activated)
    } catch (err) {
      setPaymentStatus('error')
      const message = errorText(err, 'Không thu được tiền cọc.')
      setActionError(message)
      notify.error(message)
    }
  }

  const handleCreatePayOsLink = async (forceRegenerate = false) => {
    if (!slip || !isDraft || lines.length === 0) return
    setActionError(null)
    try {
      // PayOS confirms by webhook, so identity must be on the profile before the link is created.
      if (needsIdentity) {
        setIsSavingIdentity(true)
        try {
          await updateCustomer(slip.customer.id, {
            fullName: slip.customer.fullName,
            phone: slip.customer.phone,
            nationalId: identityNationalId.trim(),
            address: identityAddress.trim(),
          })
        } finally {
          setIsSavingIdentity(false)
        }
        await detailQuery.refetch()
      }
      let paymentId = activePaymentId
      if (paymentQuery.data && (paymentQuery.data.status === 'CANCELLED' || paymentQuery.data.rentalSlipId !== slip.id || paymentQuery.data.amount !== totalDeposit)) {
        paymentId = null
        setIdempotencyKey(createIdempotencyKey('dep'))
      }
      if (!paymentId) {
        const payment = await createPaymentMutation.mutateAsync({
          idempotencyKey: `payos-${idempotencyKey}`,
          direction: 'IN',
          paymentType: 'RENTAL_DEPOSIT',
          method: 'BANK_TRANSFER',
          amount: totalDeposit,
          cashReceived: null,
          rentalSlipId: slip.id,
        })
        paymentId = payment.id
        setActivePaymentId(paymentId)
      }
      const link = await createPayOsLinkMutation.mutateAsync({ id: paymentId, forceRegenerate })
      publishPaymentSelection(link.paymentId)
    } catch (err) {
      const message = errorText(err, 'Không tạo được link PayOS.')
      setActionError(message)
      notify.error(message)
    }
  }

  const handleSyncPayOs = async () => {
    if (!activePaymentId) return
    setActionError(null)
    try {
      const updated = await syncPayOsMutation.mutateAsync(activePaymentId)
      if (updated.status === 'SUCCEEDED') {
        const refreshed = await detailQuery.refetch()
        if (refreshed.data) {
          setCompletedSlip(refreshed.data)
          setPaymentStatus('success')
          notify.success(`Đã thu cọc qua PayOS cho phiếu ${refreshed.data.slipNo}.`)
          printRentalSlip(refreshed.data)
        }
      } else {
        notify.error('PayOS chưa ghi nhận thanh toán.')
      }
    } catch (err) {
      const message = errorText(err, 'Không kiểm tra được PayOS.')
      setActionError(message)
      notify.error(message)
    }
  }

  const drafts = draftsQuery.data?.items ?? []
  const showQueued = !slip
  const rowCount = showQueued ? queued.length : lines.length
  const footerDeposit = showQueued ? queuedDeposit : totalDeposit
  return {
    canSuggestCopies,
    rentalDays,
    setRentalDays,
    previewDays,
    paymentMethod,
    setPaymentMethod,
    paymentStatus,
    setPaymentStatus,
    cashReceived,
    setCashReceived,
    bankReference,
    setBankReference,
    actionError,
    setActionError,
    setIdentityDraft,
    isSavingIdentity,
    completedSlip,
    queued,
    setQueued,
    rejected,
    setRejected,
    pickerGroupKey,
    setPickerGroupKey,
    paymentQuery,
    createMutation,
    addLineMutation,
    removeLineMutation,
    cancelMutation,
    completeMutation,
    createPaymentMutation,
    createPayOsLinkMutation,
    syncPayOsMutation,
    slip,
    isDraft,
    lines,
    maxRentalDays,
    totalDeposit,
    rentalFeePreview,
    queuedForHold,
    needsIdentity,
    identityNationalId,
    identityAddress,
    projectedDueDate,
    rentalWarning,
    resetForNewRental,
    handleSelectCustomer,
    handleResumeDraft,
    handleScanCopy,
    handleRemoveLine,
    handleCancelDraft,
    handleCompleteDeposit,
    handleCreatePayOsLink,
    handleSyncPayOs,
    drafts,
    showQueued,
    rowCount,
    footerDeposit,
  }
}
