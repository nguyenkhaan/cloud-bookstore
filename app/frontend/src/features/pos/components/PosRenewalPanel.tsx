import { useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, History } from 'lucide-react'
import { Badge, Button, Card, SelectBox, TextField } from '@/components/common'
import { notify } from '@/components/common/Toast'
import {
  useExtendRentalMutation,
  useRentalDetailQuery,
  useRentalsQuery,
} from '../pos-rental.hook'
import { listRentals } from '../pos-rental.service'
import {
  clampRenewalDays,
  formatRentalDate,
  formatRentalDateTime,
  formatTierName,
  resolveDefaultRenewalDays,
} from '../pos-rental.utils'
import { formatVnd } from '../pos-transaction.utils'
import { PosScannerField } from './PosScannerField'

export function PosRenewalPanel() {
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedSlipId, setSelectedSlipId] = useState<string | null>(null)
  const [chosenDays, setChosenDays] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [scannerResetKey, setScannerResetKey] = useState(0)
  const scannerLookupVersion = useRef(0)
  const submitInFlight = useRef(false)

  const activeListQuery = useRentalsQuery({
    status: 'ACTIVE',
    search: searchTerm || undefined,
    page: 1,
    pageSize: 10,
  })
  const detailQuery = useRentalDetailQuery(selectedSlipId)
  const extendMutation = useExtendRentalMutation()

  const detail = detailQuery.data ?? null
  const activeSlips = activeListQuery.data?.items ?? []
  const maxDaysPerRenewal = detail?.policy.extensionDaysPerTime ?? 0
  const requestedDays = chosenDays === null
    ? resolveDefaultRenewalDays(maxDaysPerRenewal)
    : clampRenewalDays(chosenDays, maxDaysPerRenewal)
  const previewQuery = useRentalDetailQuery(selectedSlipId, requestedDays, maxDaysPerRenewal > 0)
  const previewFee = previewQuery.data?.previewFeeForRequestedDays
  const isSubmitting = extendMutation.isPending
  const maxExtensions = detail?.policy.maxExtensions ?? 0
  const currentExtensionCount = detail
    ? detail.lines.reduce((max, line) => Math.max(max, line.extensionCount), 0)
    : 0

  const dayOptions = useMemo(
    () =>
      Array.from({ length: Math.max(1, maxDaysPerRenewal) }, (_, index) => {
        const day = index + 1
        return { value: String(day), label: `${day} ngày` }
      }),
    [maxDaysPerRenewal],
  )

  const currentDueAt = useMemo(() => {
    if (!detail || detail.lines.length === 0) return null
    return detail.lines.reduce((latest, line) => (line.dueAt > latest ? line.dueAt : latest), detail.lines[0].dueAt)
  }, [detail])

  const projectedNewDueAt = useMemo(() => {
    if (!currentDueAt) return '—'
    const date = new Date(currentDueAt)
    if (Number.isNaN(date.getTime())) return '—'
    date.setDate(date.getDate() + requestedDays)
    return formatRentalDateTime(date.toISOString())
  }, [currentDueAt, requestedDays])

  const blockedReason = useMemo(() => {
    if (!detail) return 'Chọn hoặc quét một phiếu đang cho thuê để gia hạn.'
    if (detail.status !== 'ACTIVE') return 'Chỉ phiếu đang ở trạng thái Đang cho thuê mới được gia hạn.'
    if (detail.customer.isFlagged) return 'Khách hàng đang bị chặn thuê, không thể gia hạn.'
    if (detail.isOverdue) return 'Phiếu đã quá hạn, không được gia hạn.'
    if (maxDaysPerRenewal <= 0) return 'Chính sách hiện tại không cho phép gia hạn.'
    if (currentExtensionCount >= maxExtensions) {
      return `Phiếu đã đạt tối đa ${maxExtensions} lần gia hạn.`
    }
    return undefined
  }, [currentExtensionCount, detail, maxDaysPerRenewal, maxExtensions])
  const canSubmit = !blockedReason && !isSubmitting && previewFee != null

  const resetScannerField = () => {
    scannerLookupVersion.current += 1
    setScannerResetKey((key) => key + 1)
  }

  const selectSlip = (slipId: string, { resetScanner = true } = {}) => {
    if (submitInFlight.current) return
    setSelectedSlipId(slipId)
    setChosenDays(null)
    setNote('')
    setSubmitError(null)
    if (resetScanner) resetScannerField()
  }

  const resetForm = () => {
    setSelectedSlipId(null)
    setSearchTerm('')
    setChosenDays(null)
    setNote('')
    setSubmitError(null)
    resetScannerField()
  }

  const handleLookupScan = async (query: string): Promise<string | undefined> => {
    if (submitInFlight.current) return undefined
    const lookupVersion = ++scannerLookupVersion.current
    setSearchTerm(query)
    setSubmitError(null)
    try {
      const result = await listRentals({ status: 'ACTIVE', search: query, page: 1, pageSize: 10 })
      if (lookupVersion !== scannerLookupVersion.current) return undefined
      const match = result.items?.[0]
      if (!match) return `Không tìm thấy phiếu đang cho thuê khớp "${query}".`
      selectSlip(match.id, { resetScanner: false })
    } catch (error) {
      if (lookupVersion === scannerLookupVersion.current) throw error
    }
    return undefined
  }

  const handleConfirmExtend = async () => {
    if (!detail || !canSubmit || submitInFlight.current) return
    submitInFlight.current = true
    scannerLookupVersion.current += 1
    setSubmitError(null)
    try {
      const updated = await extendMutation.mutateAsync({
        slipId: detail.id,
        payload: {
          daysAdded: requestedDays,
          note: note.trim() || null,
        },
      })
      const nextDue = updated.lines[0]?.dueAt ? formatRentalDateTime(updated.lines[0].dueAt) : projectedNewDueAt
      resetForm()
      notify.success(`Đã gia hạn phiếu ${updated.slipNo} thêm ${requestedDays} ngày (hạn mới: ${nextDue}).`)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không thể thực hiện gia hạn phiếu thuê.'
      setSubmitError(message)
      notify.error(message)
    } finally {
      submitInFlight.current = false
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
      <div className="space-y-4">
        <Card title="Tra cứu phiếu đang cho thuê" bodyClassName="space-y-4">
          <PosScannerField
            key={scannerResetKey}
            label="Mã phiếu thuê / CopyBarcode / SĐT khách"
            placeholder="Nhập RENT-..., CopyBarcode hoặc SĐT khách…"
            hint="Tìm theo mã phiếu, CopyBarcode hoặc thông tin khách"
            disabled={isSubmitting}
            onScan={handleLookupScan}
          />

          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Phiếu đang cho thuê ({activeSlips.length})
            </div>
            {activeListQuery.isLoading && <p className="text-xs text-slate-500">Đang tải danh sách phiếu…</p>}
            {activeListQuery.isError && (
              <p className="text-xs text-rose-700" role="alert">
                Không thể tải danh sách phiếu thuê.
              </p>
            )}
            {!activeListQuery.isLoading && activeSlips.length === 0 && (
              <p className="text-xs text-slate-500">Hiện không có phiếu thuê nào ở trạng thái Đang cho thuê.</p>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              {activeSlips.map((item) => {
                const isSelected = item.id === selectedSlipId
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => selectSlip(item.id)}
                    className={`flex flex-col gap-1 rounded-xl border p-3 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50/70'
                        : 'border-slate-200 bg-white hover:border-indigo-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-slate-900">{item.slipNo}</span>
                      <Badge variant={item.isOverdue ? 'danger' : 'success'} size="xs" dot>
                        {item.isOverdue ? 'Quá hạn' : 'Còn hạn'}
                      </Badge>
                    </div>
                    <div className="truncate text-slate-600">
                      {item.customerName} · {item.customerPhone}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {item.bookCount} cuốn · Gia hạn {item.maxExtensionCountUsed}/{item.maxExtensionsAllowed} · Hạn{' '}
                      {formatRentalDateTime(item.latestDueAt)}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {detail && (
            <>
              <div className="rounded-2xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-sm font-semibold text-slate-900">{detail.slipNo}</div>
                    <div className="mt-1 text-xs text-slate-500">
                      {detail.customer.fullName} · {detail.customer.phone} · Hạng {formatTierName(detail.tier.name)}
                    </div>
                  </div>
                  <Badge variant={detail.isOverdue ? 'danger' : 'success'} dot>
                    {detail.isOverdue ? 'Đã quá hạn' : 'Đang cho thuê'}
                  </Badge>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div>
                    <div className="text-[11px] text-slate-500">Ngày thuê</div>
                    <div className="mt-1 text-sm font-semibold text-slate-800">{formatRentalDate(detail.rentDate)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Hạn trả hiện tại</div>
                    <div className="mt-1 text-sm font-semibold text-slate-800">{formatRentalDateTime(currentDueAt)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Số lần đã gia hạn</div>
                    <div className="mt-1 text-sm font-semibold text-slate-800">
                      {currentExtensionCount}/{maxExtensions}
                    </div>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full text-left text-xs">
                  <thead className="bg-indigo-50/70 text-[10px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-3">CopyBarcode / Đầu sách</th>
                      <th className="px-3 py-3 text-right">Cọc (100%)</th>
                      <th className="px-3 py-3 text-right">Đơn giá / ngày</th>
                      <th className="px-3 py-3 text-right">Tổng ngày</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detail.lines.map((line) => (
                      <tr key={line.id}>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-slate-800">
                            {line.titleName}
                            {line.volumeLabel ? ` · ${line.volumeLabel}` : ''}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">{line.copyBarcode}</div>
                        </td>
                        <td className="px-3 py-3 text-right">{formatVnd(line.depositAmount)}</td>
                        <td className="px-3 py-3 text-right">{formatVnd(line.dailyRate)}</td>
                        <td className="px-3 py-3 text-right">{line.totalDays} ngày</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>

        <Card title="Lịch sử gia hạn" action={<History aria-hidden="true" className="size-4 text-slate-400" />}>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-2 py-2">Lần</th>
                  <th className="px-2 py-2">CopyBarcode</th>
                  <th className="px-2 py-2">Thực hiện</th>
                  <th className="px-2 py-2">Hạn cũ → Hạn mới</th>
                  <th className="px-2 py-2 text-right">Phí ghi nhận</th>
                </tr>
              </thead>
              <tbody>
                {!detail || detail.extensions.length === 0 ? (
                  <tr className="border-t border-slate-100">
                    <td colSpan={5} className="px-2 py-6 text-center text-slate-400">
                      Chưa có lịch sử gia hạn nào.
                    </td>
                  </tr>
                ) : (
                  detail.extensions.map((ext) => (
                    <tr key={ext.id} className="border-t border-slate-100">
                      <td className="px-2 py-3 font-semibold">
                        {ext.seq}/{maxExtensions}
                      </td>
                      <td className="px-2 py-3 font-mono">{ext.copyBarcode}</td>
                      <td className="px-2 py-3">
                        {formatRentalDateTime(ext.extendedAt)} · {ext.performedByName}
                      </td>
                      <td className="px-2 py-3">
                        {formatRentalDateTime(ext.oldDueAt)} → {formatRentalDateTime(ext.newDueAt)} (+{ext.daysAdded} ngày)
                      </td>
                      <td className="px-2 py-3 text-right font-semibold">{formatVnd(ext.extensionFee)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="space-y-4">
        <Card
          title="Gia hạn tại quầy"
          bodyClassName="space-y-4"
        >
          <SelectBox<string>
            label={detail ? `Số ngày gia hạn thêm (tối đa ${maxDaysPerRenewal} ngày)` : 'Số ngày gia hạn thêm'}
            value={detail ? String(requestedDays) : '1'}
            options={dayOptions}
            disabled={isSubmitting || Boolean(blockedReason)}
            onChange={(value) => {
              if (!submitInFlight.current) setChosenDays(Number(value))
            }}
            searchable={false}
          />
          <TextField label="Hạn trả mới (dự kiến)" value={projectedNewDueAt} readOnly variant="outlined" />
          <TextField
            label="Ghi chú gia hạn (tùy chọn)"
            value={note}
            disabled={isSubmitting || Boolean(blockedReason)}
            onChange={(event) => {
              if (!submitInFlight.current) setNote(event.target.value)
            }}
            placeholder="VD: Khách gia hạn trực tiếp tại quầy"
            variant="outlined"
          />

          {detail && (
            <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
              <div className="flex justify-between gap-3 text-slate-600">
                <span>Phí thuê gốc dự kiến</span>
                <strong>{formatVnd(detail.estimatedRentFee)}</strong>
              </div>
              <div className="flex justify-between gap-3 text-slate-600">
                <span>Phí gia hạn đã ghi nhận</span>
                <strong>{formatVnd(detail.estimatedExtensionFee)}</strong>
              </div>
              <div className="flex justify-between gap-3 border-t border-slate-200 pt-2 text-indigo-700">
                <span>Phí phát sinh dự kiến (+{requestedDays} ngày)</span>
                <strong className="text-base">
                  {previewFee != null ? formatVnd(previewFee) : (previewQuery.isError ? 'Không tải được phí dự kiến.' : '—')}
                </strong>
              </div>
            </div>
          )}

          {blockedReason && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800" role="alert">
              <AlertTriangle aria-hidden="true" className="mr-1 inline size-4" />
              {blockedReason}
            </div>
          )}

          {submitError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700" role="alert">
              {submitError}
            </div>
          )}

          <Button
            type="button"
            fullWidth
            disabled={!canSubmit}
            onClick={() => void handleConfirmExtend()}
            icon={<CheckCircle2 aria-hidden="true" className="size-4" />}
          >
            {isSubmitting ? 'Đang xử lý gia hạn…' : 'Xác nhận gia hạn'}
          </Button>
        </Card>
      </div>
    </div>
  )
}
