import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  CircleAlert,
  RefreshCw,
  RotateCcw,
  ScanLine,
} from 'lucide-react'
import { Badge, Button, Card, SelectBox, TextField } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { AuthContext } from '@/context/AuthProvider'
import { normalizeRoleCode } from '@/features/auth/role'
import {
  useRentalDetailQuery,
  useRentalsQuery,
  useReturnQuoteMutation,
  useSettleReturnMutation,
} from '../pos-rental.hook'
import { listRentals } from '../pos-rental.service'
import type {
  RentalLineItem,
  ReturnLineDraftState,
  ReturnLineEvaluationPayload,
  ReturnQuote,
  ReturnSettlement,
} from '../pos-rental.type'
import {
  createIdempotencyKey,
  formatDamageApprovalStatus,
  formatRentalDateTime,
  formatTierName,
  getStandardDamagePolicies,
} from '../pos-rental.utils'
import type { PaymentMethod } from '../pos-transaction.type'
import { formatVnd } from '../pos-transaction.utils'
import { DamageReviewModal } from './DamageReviewModal'
import { PosScannerField } from './PosScannerField'

function buildDefaultDraft(line: RentalLineItem, defaultDamageName: string): ReturnLineDraftState {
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

export function PosReturnPanel() {
  const auth = useContext(AuthContext)
  const isAdmin = normalizeRoleCode(auth?.session?.user?.roleCode) === 'ADMIN'

  const [searchTerm, setSearchTerm] = useState('')
  const [selectedSlipId, setSelectedSlipId] = useState<string | null>(null)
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
          bankReference: paymentMethod === 'vietqr' ? bankReference.trim() || null : null,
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
      { value: 'NORMAL', label: 'Nguyên vẹn (→ AVAILABLE)' },
      ...standardDamagePolicies.map((policyItem) => ({
        value: `DAMAGED_STD:${policyItem.conditionName}`,
        label: `Hư hỏng · ${policyItem.conditionName} (${policyItem.penaltyPct}%)`,
      })),
      { value: 'DAMAGED_CUSTOM', label: 'Hư hỏng ngoại lệ (Cần Admin duyệt)' },
      { value: 'LOST', label: 'Mất sách (Giữ 100% cọc → LOST)' },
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

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
      <div className="space-y-4">
        {settlement && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
            <div className="space-y-1">
              <div className="font-semibold">
                Quyết toán thành công · {settlement.returnNo} ({settlement.slipNo})
              </div>
              <div className="text-emerald-700">
                {settlement.quote.refundAmount > 0
                  ? `Hoàn cọc cho khách: ${formatVnd(settlement.quote.refundAmount)}`
                  : settlement.quote.additionalAmountDue > 0
                    ? `Đã thu bổ sung: ${formatVnd(settlement.quote.additionalAmountDue)}`
                    : 'Khấu trừ vừa đủ tiền cọc.'}{' '}
                · Tổng chi tiêu hợp lệ mới: <strong>{formatVnd(settlement.newEligibleSpend)}</strong> (Hạng{' '}
                <strong>{formatTierName(settlement.newTierName)}</strong>
                {settlement.tierChanged ? ' — đã cập nhật hạng' : ''})
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                setSelectedSlipId(null)
                setSettlement(null)
                setQuote(null)
                setLineDrafts({})
              }}
              icon={<RotateCcw aria-hidden="true" className="size-3.5" />}
            >
              Trả phiếu tiếp theo
            </Button>
          </div>
        )}

        <Card title="Chọn phiếu cần trả sách" bodyClassName="space-y-4">
          <PosScannerField
            label="Tìm phiếu theo mã phiếu / CopyBarcode / SĐT khách"
            placeholder="Nhập RENT-..., CopyBarcode hoặc SĐT khách…"
            onScan={handleLookupScan}
          />

          <div className="grid gap-2 sm:grid-cols-2">
            {activeListQuery.isLoading && <p className="text-xs text-slate-500">Đang tải danh sách phiếu…</p>}
            {!activeListQuery.isLoading && activeSlips.length === 0 && (
              <p className="text-xs text-slate-500">Không có phiếu thuê nào đang mở để trả sách.</p>
            )}
            {activeSlips.map((item) => {
              const isSelected = item.id === selectedSlipId
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSlip(item.id)}
                  className={`flex flex-col gap-1 rounded-xl border p-3 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-50/70'
                      : 'border-slate-200 bg-white hover:border-indigo-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">{item.slipNo}</span>
                    <Badge variant={item.isOverdue ? 'danger' : 'brand'} size="xs" dot>
                      {item.isOverdue ? 'Quá hạn' : `${item.bookCount} cuốn`}
                    </Badge>
                  </div>
                  <div className="truncate text-slate-600">
                    {item.customerName} · {item.customerPhone}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Cọc: {formatVnd(item.totalDeposit)} · Hạn {formatRentalDateTime(item.latestDueAt)}
                  </div>
                </button>
              )
            })}
          </div>
        </Card>

        {detail && (
          <Card
            title={`Kiểm định toàn bộ phiếu · ${detail.slipNo}`}
            subtitle={`${detail.customer.fullName} · ${detail.customer.phone} · Hạng ${formatTierName(detail.tier.name)}`}
            action={
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void handleRefreshApproval()}
                icon={<RefreshCw aria-hidden="true" className="size-3.5" />}
              >
                Tải lại trạng thái duyệt
              </Button>
            }
            bodyClassName="space-y-4"
          >
            <PosScannerField
              label="Quét CopyBarcode từng cuốn khách trả"
              placeholder="Quét CopyBarcode của cuốn trong phiếu…"
              disabled={Boolean(settlement)}
              onScan={handleScanCopy}
            />

            <div className="flex items-center justify-between gap-3 rounded-xl bg-indigo-50 px-3 py-2 text-xs text-indigo-700">
              <span className="inline-flex items-center gap-1.5">
                <ScanLine aria-hidden="true" className="size-4" />
                Đã kiểm định {verifiedCount}/{detail.lines.length} bản (bắt buộc đủ 100% để quyết toán)
              </span>
              <strong>{Math.round((verifiedCount / Math.max(detail.lines.length, 1)) * 100)}%</strong>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-indigo-50/70 text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-3">CopyBarcode / Đầu sách</th>
                    <th className="px-3 py-3 text-right">Cọc</th>
                    <th className="px-3 py-3">Xác nhận</th>
                    <th className="px-3 py-3">Tình trạng kiểm định</th>
                    <th className="px-3 py-3 text-right">Khấu trừ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detail.lines.map((line) => {
                    const draft = lineDrafts[line.id] ?? buildDefaultDraft(line, defaultDamageName)
                    const lineQuote = quoteByLineId.get(line.id)
                    return (
                      <tr key={line.id}>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-slate-800">
                            {line.titleName}
                            {line.volumeLabel ? ` · ${line.volumeLabel}` : ''}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">
                            {line.copyBarcode} · Đơn giá {formatVnd(line.dailyRate)}/ngày
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-semibold">{formatVnd(line.depositAmount)}</td>
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            disabled={Boolean(settlement)}
                            onClick={() => updateLineDraft(line.id, { verified: !draft.verified })}
                            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 rounded-full"
                          >
                            <Badge variant={draft.verified ? 'success' : 'warning'} size="xs" dot>
                              {draft.verified ? 'Đã kiểm định' : 'Chờ quét'}
                            </Badge>
                          </button>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-col gap-1.5">
                            <SelectBox<string>
                              label={`Tình trạng bản sách ${line.copyBarcode}`}
                              hideLabel
                              value={getSelectValue(draft)}
                              disabled={Boolean(settlement)}
                              options={conditionOptions}
                              onChange={(value) => handleConditionSelect(line, value)}
                              searchable={false}
                            />

                            {draft.condition === 'DAMAGED' && draft.isCustomDamage && (
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge
                                  variant={
                                    line.damageApprovalStatus === 'APPROVED'
                                      ? 'success'
                                      : line.damageApprovalStatus === 'REJECTED'
                                        ? 'danger'
                                        : 'warning'
                                  }
                                  size="xs"
                                >
                                  {formatDamageApprovalStatus(line.damageApprovalStatus)}
                                </Badge>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  disabled={Boolean(settlement)}
                                  onClick={() => setDamageModalLine(line)}
                                  icon={<CircleAlert aria-hidden="true" className="size-3.5" />}
                                >
                                  Thẩm định ngoại lệ
                                </Button>
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-rose-600">
                          {lineQuote ? formatVnd(lineQuote.lineTotalObligation) : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {quote && (
          <Card title="Bảng căn cứ khấu trừ (Backend tính chính thức)">
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-2 py-2">Khoản mục</th>
                    <th className="px-2 py-2">Ghi chú tính toán</th>
                    <th className="px-2 py-2 text-right">Số tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="px-2 py-2.5 font-semibold">Phí thuê thực tế</td>
                    <td className="px-2 py-2.5 text-slate-500">Làm tròn lên block 24h, áp giảm hạng</td>
                    <td className="px-2 py-2.5 text-right">{formatVnd(quote.totalRentFee)}</td>
                  </tr>
                  <tr>
                    <td className="px-2 py-2.5 font-semibold">Phí gia hạn thực tế</td>
                    <td className="px-2 py-2.5 text-slate-500">Phần ngày giữ vượt hạn gốc (không tính trùng)</td>
                    <td className="px-2 py-2.5 text-right">{formatVnd(quote.totalExtensionFee)}</td>
                  </tr>
                  <tr>
                    <td className="px-2 py-2.5 font-semibold">Phạt trả trễ</td>
                    <td className="px-2 py-2.5 text-slate-500">Sau miễn phạt {detail?.policy.gracePeriodHours ?? 2}h · {detail?.policy.latePenaltyRatePct ?? 150}% đơn giá</td>
                    <td className="px-2 py-2.5 text-right text-rose-600">{formatVnd(quote.totalLatePenalty)}</td>
                  </tr>
                  <tr>
                    <td className="px-2 py-2.5 font-semibold">Bồi thường hư hỏng</td>
                    <td className="px-2 py-2.5 text-slate-500">Theo khung chính sách hoặc mức Admin duyệt</td>
                    <td className="px-2 py-2.5 text-right text-rose-600">{formatVnd(quote.totalDamagePenalty)}</td>
                  </tr>
                  <tr>
                    <td className="px-2 py-2.5 font-semibold">Giữ cọc sách mất</td>
                    <td className="px-2 py-2.5 text-slate-500">100% cọc cuốn mất (không tính thêm phí thuê/trễ)</td>
                    <td className="px-2 py-2.5 text-right text-rose-600">{formatVnd(quote.totalLostRetained)}</td>
                  </tr>
                  <tr className="bg-slate-50 font-semibold">
                    <td className="px-2 py-2.5">Chi tiêu hợp lệ cộng vào hạng</td>
                    <td className="px-2 py-2.5 text-slate-500">Chỉ gồm phí thuê + phí gia hạn</td>
                    <td className="px-2 py-2.5 text-right text-indigo-700">{formatVnd(quote.eligibleSpendGain)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>

      <div className="space-y-4">
        <Card
          title="Quyết toán tiền cọc"
          action={
            allVerified && !settlement ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={quoteMutation.isPending}
                onClick={() => void requestQuote()}
                icon={<Calculator aria-hidden="true" className="size-3.5" />}
              >
                Tính lại
              </Button>
            ) : undefined
          }
          bodyClassName="space-y-4"
        >
          {!detail ? (
            <p className="text-xs text-slate-500">Chọn một phiếu đang cho thuê ở bên trái để bắt đầu kiểm định trả sách.</p>
          ) : !allVerified ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <AlertTriangle aria-hidden="true" className="mr-1 inline size-4" />
              Cần quét hoặc xác nhận đủ {detail.lines.length}/{detail.lines.length} cuốn sách trước khi xem báo giá quyết toán.
            </div>
          ) : quoteMutation.isPending ? (
            <p className="text-xs text-slate-500">Đang tính nghĩa vụ quyết toán từ máy chủ…</p>
          ) : quoteError ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700" role="alert">
              {quoteError}
            </div>
          ) : quote ? (
            <>
              <div className="rounded-xl bg-indigo-50 p-3 text-xs text-indigo-900">
                <div className="flex justify-between gap-3">
                  <span>Tổng tiền cọc ban đầu</span>
                  <strong>{formatVnd(quote.totalDeposit)}</strong>
                </div>
                <div className="mt-2 flex justify-between gap-3">
                  <span>Tổng nghĩa vụ khấu trừ</span>
                  <strong className="text-rose-600">- {formatVnd(quote.totalObligation)}</strong>
                </div>
                <div className="mt-3 border-t border-indigo-100 pt-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider">
                    {quote.additionalAmountDue > 0 ? 'Khách cần thanh toán bổ sung' : 'Hoàn cọc cho khách'}
                  </div>
                  <div
                    className={`mt-1 text-2xl font-bold ${
                      quote.additionalAmountDue > 0 ? 'text-rose-600' : 'text-emerald-600'
                    }`}
                  >
                    {formatVnd(quote.additionalAmountDue > 0 ? quote.additionalAmountDue : quote.refundAmount)}
                  </div>
                </div>
              </div>

              {!quote.canSettle && quote.blockingReasons.length > 0 && (
                <div className="space-y-1 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700" role="alert">
                  {quote.blockingReasons.map((reason) => (
                    <div key={reason}>
                      <AlertTriangle aria-hidden="true" className="mr-1 inline size-4" />
                      {reason}
                    </div>
                  ))}
                </div>
              )}

              {(quote.refundAmount > 0 || quote.additionalAmountDue > 0) && (
                <>
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-indigo-50 p-1" role="radiogroup" aria-label="Phương thức quyết toán">
                    {(['cash', 'vietqr'] as const).map((option) => (
                      <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={paymentMethod === option}
                        disabled={Boolean(settlement)}
                        className={`min-h-11 rounded-lg text-xs font-semibold transition-colors ${
                          paymentMethod === option
                            ? 'bg-white text-indigo-700 shadow-2xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                        onClick={() => setPaymentMethod(option)}
                      >
                        {option === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}
                      </button>
                    ))}
                  </div>

                  {quote.additionalAmountDue > 0 && paymentMethod === 'cash' && (
                    <TextField
                      label="Tiền khách đưa bổ sung (VNĐ)"
                      type="number"
                      min={0}
                      step={1000}
                      value={cashReceived ? String(cashReceived) : ''}
                      placeholder={String(quote.additionalAmountDue)}
                      disabled={Boolean(settlement)}
                      onChange={(event) => setCashReceived(Math.max(0, Number(event.target.value) || 0))}
                      variant="outlined"
                    />
                  )}

                  {paymentMethod === 'vietqr' && (
                    <TextField
                      label="Mã tham chiếu chuyển khoản (tùy chọn)"
                      value={bankReference}
                      disabled={Boolean(settlement)}
                      onChange={(event) => setBankReference(event.target.value)}
                      placeholder="VD: VCB-REF-001"
                      variant="outlined"
                    />
                  )}
                </>
              )}

              {settleError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700" role="alert">
                  {settleError}
                </div>
              )}

              <Button
                type="button"
                fullWidth
                disabled={!canSettle || settleMutation.isPending}
                variant={quote.additionalAmountDue > 0 ? 'danger' : 'primary'}
                onClick={() => void handleSettle()}
                icon={<CheckCircle2 aria-hidden="true" className="size-4" />}
              >
                {settleMutation.isPending
                  ? 'Đang quyết toán…'
                  : quote.additionalAmountDue > 0
                    ? 'Xác nhận thu bổ sung & Đóng phiếu'
                    : 'Xác nhận trả & Hoàn cọc'}
              </Button>
            </>
          ) : null}
        </Card>
      </div>

      <DamageReviewModal
        key={damageModalLine?.id ?? 'closed'}
        open={damageModalLine !== null}
        slipNo={detail?.slipNo ?? ''}
        line={damageModalLine}
        isAdmin={isAdmin}
        onClose={() => setDamageModalLine(null)}
        onSubmitted={({ approvedImmediately, penaltyAmount, description }) => {
          if (damageModalLine) {
            updateLineDraft(damageModalLine.id, {
              verified: true,
              condition: 'DAMAGED',
              isCustomDamage: true,
              customDamagePenaltyAmount: penaltyAmount,
              damageNote: description,
            })
          }
          setDamageModalLine(null)
          notify.success(
            approvedImmediately
              ? 'Đã tạo và phê duyệt mức phạt hư hỏng ngoại lệ.'
              : 'Đã gửi yêu cầu duyệt hư hỏng tới Trung tâm Phê duyệt.',
          )
          void handleRefreshApproval()
        }}
      />
    </div>
  )
}
