import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { notify } from '@/components/common/Toast'
import { AuthContext } from '@/context/AuthProvider'
import { normalizeRoleCode } from '@/features/auth/role'
import { useRentalDetailQuery, useRentalsQuery, useReturnQuoteMutation, useSettleReturnMutation } from '../pos-rental.hook'
import { listRentals } from '../pos-rental.service'
import type { RentalLineItem, ReturnLineDraftState, ReturnLineEvaluationPayload, ReturnQuote, ReturnSettlement } from '../pos-rental.type'
import { createIdempotencyKey, getStandardDamagePolicies } from '../pos-rental.utils'
import type { PaymentMethod } from '../pos-transaction.type'

export function buildDefaultDraft(line: RentalLineItem, defaultDamageName: string): ReturnLineDraftState {
  if (line.damageNeedsApproval) {
    return {
      verified: true,
      condition: 'DAMAGED',
      damageConditionName: defaultDamageName,
      isCustomDamage: true,
      customDamagePenaltyAmount: line.chargedDamagePenalty,
      damageNote: line.damageNote ?? '',
    }
  }

  return {
    verified: false,
    condition: 'NORMAL',
    damageConditionName: defaultDamageName,
    isCustomDamage: false,
    customDamagePenaltyAmount: 0,
    damageNote: '',
  }
}

export interface PosReturnPanelProps {
  /** Slip chosen on the shared "Phiếu thuê" lookup (spec A3.4); hides this panel's own lookup. */
  initialSlipId?: string | null
  onDone?: () => void
}
export function usePosReturn({ initialSlipId }: PosReturnPanelProps) {
  const isEmbedded = initialSlipId !== undefined
  const auth = useContext(AuthContext)
  const isAdmin = normalizeRoleCode(auth?.session?.user?.roleCode) === 'ADMIN'

  const [searchTerm, setSearchTerm] = useState('')
  const [selectedSlipId, setSelectedSlipId] = useState<string | null>(initialSlipId ?? null)
  const [lineDrafts, setLineDrafts] = useState<Record<string, ReturnLineDraftState>>({})
  const [quote, setQuote] = useState<ReturnQuote | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [settlement, setSettlement] = useState<ReturnSettlement | null>(null)
  const [settleError, setSettleError] = useState<string | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [cashReceived, setCashReceived] = useState<number>(0)
  const [bankReference, setBankReference] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() => createIdempotencyKey('ret'))
  const [damageModalLine, setDamageModalLine] = useState<RentalLineItem | null>(null)

  const activeListQuery = useRentalsQuery({
    status: 'ACTIVE',
    search: searchTerm || undefined,
    page: 1,
    pageSize: 10,
  })
  const detailQuery = useRentalDetailQuery(selectedSlipId, undefined, Boolean(selectedSlipId))
  const quoteMutation = useReturnQuoteMutation()
  const settleMutation = useSettleReturnMutation()

  const detail = detailQuery.data ?? null
  const activeSlips = activeListQuery.data?.items ?? []
  const standardDamagePolicies = useMemo(
    () => getStandardDamagePolicies(detail?.policy.damagePenalties),
    [detail?.policy.damagePenalties],
  )
  const defaultDamageName = standardDamagePolicies[0]?.conditionName ?? ''

  useEffect(() => {
    if (!detail) {
      setLineDrafts({})
      setQuote(null)
      return
    }
    setLineDrafts((previous) => {
      const next: Record<string, ReturnLineDraftState> = {}
      for (const line of detail.lines) {
        const existing = previous[line.id]
        if (existing) {
          next[line.id] = line.damageNeedsApproval
            ? {
                ...existing,
                verified: true,
                condition: 'DAMAGED',
                isCustomDamage: true,
                customDamagePenaltyAmount: line.chargedDamagePenalty,
                damageNote: line.damageNote ?? existing.damageNote,
              }
            : existing
        } else {
          next[line.id] = buildDefaultDraft(line, defaultDamageName)
        }
      }
      return next
    })
  }, [defaultDamageName, detail])

  const verifiedCount = useMemo(() => {
    if (!detail) return 0
    return detail.lines.filter((line) => lineDrafts[line.id]?.verified).length
  }, [detail, lineDrafts])

  const allVerified = Boolean(detail && detail.lines.length > 0 && verifiedCount === detail.lines.length)

  const evaluationItems = useMemo<ReturnLineEvaluationPayload[]>(() => {
    if (!detail) return []
    return detail.lines.map((line) => {
      const draft = lineDrafts[line.id] ?? buildDefaultDraft(line, defaultDamageName)
      return {
        copyBarcode: line.copyBarcode,
        condition: draft.condition,
        damageConditionName:
          draft.condition === 'DAMAGED' && !draft.isCustomDamage ? draft.damageConditionName : null,
        isCustomDamage: draft.condition === 'DAMAGED' && draft.isCustomDamage,
        customDamagePenaltyAmount:
          draft.condition === 'DAMAGED' && draft.isCustomDamage
            ? draft.customDamagePenaltyAmount
            : null,
        damageNote: draft.damageNote.trim() || null,
      }
    })
  }, [defaultDamageName, detail, lineDrafts])

  const requestQuote = useCallback(async () => {
    if (!detail || !allVerified) {
      setQuote(null)
      return
    }
    setQuoteError(null)
    try {
      const result = await quoteMutation.mutateAsync({
        slipId: detail.id,
        payload: { items: evaluationItems },
      })
      setQuote(result)
    } catch (err) {
      setQuote(null)
      setQuoteError(err instanceof Error ? err.message : 'Không thể tính báo giá quyết toán.')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allVerified, detail?.id, evaluationItems])

  useEffect(() => {
    if (!allVerified || !detail || settlement) return
    void requestQuote()
  }, [allVerified, detail, requestQuote, settlement])

  const selectSlip = (slipId: string) => {
    setSelectedSlipId(slipId)
    setLineDrafts({})
    setQuote(null)
    setQuoteError(null)
    setSettlement(null)
    setSettleError(null)
    setCashReceived(0)
    setBankReference('')
    setIdempotencyKey(createIdempotencyKey('ret'))
  }

  const handleLookupScan = async (query: string): Promise<string | undefined> => {
    setSearchTerm(query)
    const result = await listRentals({ status: 'ACTIVE', search: query, page: 1, pageSize: 10 })
    const items = result.items ?? []
    if (items.length === 0) {
      return `Không tìm thấy phiếu đang cho thuê khớp "${query}".`
    }
    selectSlip(items[0].id)
    return undefined
  }

  const handleScanCopy = (barcode: string): string | undefined => {
    if (!detail) return 'Chọn phiếu thuê trước khi quét bản sách trả.'
    const normalized = barcode.trim().toUpperCase()
    const target = detail.lines.find((line) => line.copyBarcode.toUpperCase() === normalized)
    if (!target) return `CopyBarcode "${normalized}" không thuộc phiếu thuê ${detail.slipNo}.`
    if (lineDrafts[target.id]?.verified) return `Bản sách ${target.copyBarcode} đã được xác nhận trong phiếu trả.`

    setLineDrafts((prev) => ({
      ...prev,
      [target.id]: {
        ...(prev[target.id] ?? buildDefaultDraft(target, defaultDamageName)),
        verified: true,
      },
    }))
    return undefined
  }

  const updateLineDraft = (lineId: string, patch: Partial<ReturnLineDraftState>) => {
    setLineDrafts((prev) => {
      const current = prev[lineId]
      if (!current) return prev
      return { ...prev, [lineId]: { ...current, ...patch } }
    })
  }

  const handleConditionSelect = (line: RentalLineItem, rawValue: string) => {
    if (rawValue === 'NORMAL') {
      updateLineDraft(line.id, { verified: true, condition: 'NORMAL', isCustomDamage: false })
      return
    }
    if (rawValue === 'LOST') {
      updateLineDraft(line.id, { verified: true, condition: 'LOST', isCustomDamage: false })
      return
    }
    if (rawValue === 'DAMAGED_CUSTOM') {
      updateLineDraft(line.id, { verified: true, condition: 'DAMAGED', isCustomDamage: true })
      setDamageModalLine(line)
      return
    }
    if (rawValue.startsWith('DAMAGED_STD:')) {
      const name = rawValue.slice('DAMAGED_STD:'.length)
      updateLineDraft(line.id, {
        verified: true,
        condition: 'DAMAGED',
        isCustomDamage: false,
        damageConditionName: name,
      })
    }
  }

  const getSelectValue = (draft: ReturnLineDraftState): string => {
    if (draft.condition === 'NORMAL') return 'NORMAL'
    if (draft.condition === 'LOST') return 'LOST'
    if (draft.isCustomDamage) return 'DAMAGED_CUSTOM'
    return `DAMAGED_STD:${draft.damageConditionName || defaultDamageName}`
  }

  const handleSettle = async () => {
    if (!detail || !quote || !quote.canSettle || settleMutation.isPending) return
    setSettleError(null)

    const needsPayment = quote.refundAmount > 0 || quote.additionalAmountDue > 0
    if (
      quote.additionalAmountDue > 0 &&
      paymentMethod === 'cash' &&
      cashReceived > 0 &&
      cashReceived < quote.additionalAmountDue
    ) {
      setSettleError('Tiền khách đưa nhỏ hơn số tiền cần thu bổ sung.')
      return
    }

    try {
      const result = await settleMutation.mutateAsync({
        slipId: detail.id,
        payload: {
          items: evaluationItems,
          idempotencyKey,
          settlementMethod: needsPayment
            ? paymentMethod === 'cash'
              ? 'CASH'
              : 'BANK_TRANSFER'
            : null,
          cashReceived:
            quote.additionalAmountDue > 0 && paymentMethod === 'cash'
              ? cashReceived > 0
                ? cashReceived
                : quote.additionalAmountDue
              : null,
          bankReference: paymentMethod === 'payos' ? bankReference.trim() || null : null,
        },
      })
      setSettlement(result)
      notify.success(`Đã quyết toán và đóng phiếu ${result.slipNo} (${result.returnNo}).`)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không thể quyết toán phiếu trả sách.'
      setSettleError(message)
      notify.error(message)
    }
  }

  const handleRefreshApproval = async () => {
    if (!detail) return
    await detailQuery.refetch()
    if (allVerified) {
      void requestQuote()
    }
  }

  const conditionOptions = useMemo(
    () => [
      { value: 'NORMAL', label: 'Nguyên vẹn' },
      ...standardDamagePolicies.map((policyItem) => ({
        value: `DAMAGED_STD:${policyItem.conditionName}`,
        label: `Hư hỏng: ${policyItem.conditionName} (${policyItem.penaltyPct}%)`,
      })),
      { value: 'DAMAGED_CUSTOM', label: 'Hư hỏng ngoại lệ (Cần Admin duyệt)' },
      { value: 'LOST', label: 'Mất sách (giữ 100% cọc)' },
    ],
    [standardDamagePolicies],
  )

  const quoteByLineId = useMemo(
    () => new Map((quote?.lines ?? []).map((item) => [item.rentalLineId, item])),
    [quote],
  )

  const canSettle = Boolean(
    detail &&
      allVerified &&
      quote &&
      quote.canSettle &&
      !quoteMutation.isPending &&
      !settlement,
  )
  return {
    isEmbedded,
    isAdmin,
    selectedSlipId,
    setSelectedSlipId,
    lineDrafts,
    setLineDrafts,
    quote,
    setQuote,
    quoteError,
    settlement,
    setSettlement,
    settleError,
    paymentMethod,
    setPaymentMethod,
    cashReceived,
    setCashReceived,
    bankReference,
    setBankReference,
    damageModalLine,
    setDamageModalLine,
    activeListQuery,
    quoteMutation,
    settleMutation,
    detail,
    activeSlips,
    defaultDamageName,
    verifiedCount,
    allVerified,
    requestQuote,
    selectSlip,
    handleLookupScan,
    handleScanCopy,
    updateLineDraft,
    handleConditionSelect,
    getSelectValue,
    handleSettle,
    handleRefreshApproval,
    conditionOptions,
    quoteByLineId,
    canSettle,
  }
}
