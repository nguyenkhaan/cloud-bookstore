import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CalendarDays, CheckCircle2, Plus, Printer, RotateCcw, Search, Trash2, UserCheck, XCircle } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Badge, Button, Card, TextField } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { listCustomers, updateCustomer } from '@/features/customers/customers.service'
import type { Customer } from '@/features/customers/customers.type'
import {
  useCreatePaymentMutation,
  useCreatePayOsLinkMutation,
  usePaymentDetailQuery,
  useSyncPayOsPaymentMutation,
} from '../pos-payment.hook'
import { publishPaymentSelection } from '../pos-display-channel'
import { printRentalSlip } from '../pos-print'
import {
  rentalQueryKeys,
  useAddRentalLineMutation,
  useCancelRentalMutation,
  useCompleteRentalMutation,
  useCreateRentalMutation,
  useRemoveRentalLineMutation,
  useRentalDetailQuery,
  useRentalsQuery,
} from '../pos-rental.hook'
import type { RentalDetail } from '../pos-rental.type'
import {
  createIdempotencyKey,
  formatRentalDate,
  formatRentalDateTime,
  formatRentalStatus,
  formatTierName,
} from '../pos-rental.utils'
import type { PaymentMethod, PaymentStatus } from '../pos-transaction.type'
import { formatVnd } from '../pos-transaction.utils'
import { PosPaymentPanel } from './PosPaymentPanel'
import { PosScannerField } from './PosScannerField'

export function PosRentalPanel() {
  const queryClient = useQueryClient()
  const [customerSearch, setCustomerSearch] = useState('')
  const [activeSlipId, setActiveSlipId] = useState<string | null>(null)
  const [rentalDays, setRentalDays] = useState<number>(7)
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

  const customersQuery = useQuery({
    queryKey: ['pos', 'rental-customers', customerSearch.trim()],
    queryFn: () => listCustomers({ search: customerSearch.trim() || undefined, page: 1, pageSize: 6 }),
  })

  const draftsQuery = useRentalsQuery({ status: 'DRAFT', page: 1, pageSize: 5 })
  const detailQuery = useRentalDetailQuery(activeSlipId, rentalDays > 0 ? rentalDays : undefined, Boolean(activeSlipId))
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
          notify.success(`PayOS đã xác nhận cọc và kích hoạt phiếu thuê ${res.data.slipNo}.`)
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
  const rentalFeePreview =
    slip?.previewFeeForRequestedDays ?? slip?.estimatedRentFee ?? 0
  const identityNationalId =
    slip && identityDraft?.slipId === slip.id ? identityDraft.nationalId : (slip?.customer.nationalId ?? '')
  const identityAddress =
    slip && identityDraft?.slipId === slip.id ? identityDraft.address : (slip?.customer.address ?? '')

  const projectedDueDate = useMemo(() => {
    const target = new Date()
    target.setDate(target.getDate() + effectiveRentalDays)
    return formatRentalDateTime(target.toISOString())
  }, [effectiveRentalDays])

  const rentalWarning = useMemo(() => {
    if (!slip) return 'Chọn khách hàng và lập phiếu thuê nháp trước khi thu cọc.'
    if (!isDraft) return undefined
    if (lines.length === 0) return 'Quét ít nhất 1 CopyBarcode bản sách để tính tiền cọc.'
    if (slip.tier.remainingBookQuota < 0) {
      return `Vượt hạn mức ${slip.tier.maxBooks} cuốn cho hạng ${formatTierName(slip.tier.name)}.`
    }
    if (totalDeposit > 1_000_000 && !slip.hasRequiredIdentity) {
      return 'Tổng tiền cọc vượt 1.000.000đ, bắt buộc cập nhật đầy đủ CCCD và địa chỉ khách hàng.'
    }
    if (paymentMethod === 'cash' && cashReceived > 0 && cashReceived < totalDeposit) {
      return 'Tiền khách đưa đang nhỏ hơn tổng tiền cọc.'
    }
    return undefined
  }, [cashReceived, isDraft, lines.length, paymentMethod, slip, totalDeposit])

  const resetForNewRental = () => {
    setActiveSlipId(null)
    setCompletedSlip(null)
    setActivePaymentId(null)
    setRentalDays(7)
    setPaymentMethod('cash')
    setPaymentStatus('idle')
    setCashReceived(0)
    setBankReference('')
    setActionError(null)
    setIdempotencyKey(createIdempotencyKey('dep'))
  }

  const handleSelectCustomer = async (customer: Customer) => {
    setActionError(null)
    setCompletedSlip(null)
    try {
      const created = await createMutation.mutateAsync({
        customerId: customer.id,
        rentalDays: 7,
      })
      setActiveSlipId(created.id)
      setRentalDays(Math.min(7, created.tier.maxRentalDays))
      setPaymentStatus('idle')
      setIdempotencyKey(createIdempotencyKey('dep'))
      notify.success(`Đã lập phiếu thuê nháp ${created.slipNo} cho ${created.customer.fullName}.`)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không thể lập phiếu thuê cho khách hàng này.'
      setActionError(message)
      notify.error(message)
    }
  }

  const handleResumeDraft = (slipId: string) => {
    setActionError(null)
    setCompletedSlip(null)
    setActiveSlipId(slipId)
    setPaymentStatus('idle')
    setIdempotencyKey(createIdempotencyKey('dep'))
  }

  const handleScanCopy = async (barcode: string): Promise<string | undefined> => {
    if (!slip || !isDraft) return 'Vui lòng chọn khách và lập phiếu nháp trước khi quét bản sách.'
    setActionError(null)
    try {
      const updated = await addLineMutation.mutateAsync({
        slipId: slip.id,
        payload: {
          copyBarcode: barcode,
          rentalDays: Math.min(Math.max(1, rentalDays), slip.tier.maxRentalDays),
        },
      })
      queryClient.setQueryData(rentalQueryKeys.detail(updated.id, rentalDays), updated)
      return undefined
    } catch (err) {
      return err instanceof Error ? err.message : 'Không thể thêm bản sách vào phiếu thuê.'
    }
  }

  const handleRemoveLine = async (lineId: string) => {
    if (!slip || !isDraft) return
    setActionError(null)
    try {
      const updated = await removeLineMutation.mutateAsync({ slipId: slip.id, lineId })
      queryClient.setQueryData(rentalQueryKeys.detail(updated.id, rentalDays), updated)
      notify.success('Đã bỏ bản sách và giải phóng khóa.')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không thể gỡ bản sách khỏi phiếu nháp.'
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
      notify.success(`Đã hủy phiếu nháp ${slip.slipNo} và giải phóng toàn bộ bản sách đã khóa.`)
      resetForNewRental()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không thể hủy phiếu thuê nháp.'
      setActionError(message)
      notify.error(message)
    }
  }

  const handleSaveIdentity = async () => {
    if (!slip) return
    const trimmedId = identityNationalId.trim()
    const trimmedAddress = identityAddress.trim()
    if (!trimmedId || !trimmedAddress) {
      setActionError('Vui lòng nhập đủ cả CCCD/CMND và địa chỉ hiện tại.')
      return
    }

    setIsSavingIdentity(true)
    setActionError(null)
    try {
      await updateCustomer(slip.customer.id, {
        fullName: slip.customer.fullName,
        phone: slip.customer.phone,
        nationalId: trimmedId,
        address: trimmedAddress,
      })
      await detailQuery.refetch()
      notify.success('Đã cập nhật CCCD và địa chỉ cho khách hàng.')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không thể cập nhật CCCD và địa chỉ.'
      setActionError(message)
      notify.error(message)
    } finally {
      setIsSavingIdentity(false)
    }
  }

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
        },
      })
      setCompletedSlip(activated)
      setPaymentStatus('success')
      notify.success(`Đã thu đủ cọc và kích hoạt phiếu thuê ${activated.slipNo}.`)
      printRentalSlip(activated)
    } catch (err) {
      setPaymentStatus('error')
      const message = err instanceof Error ? err.message : 'Không thể hoàn tất thu tiền cọc.'
      setActionError(message)
      notify.error(message)
    }
  }

  const handleCreatePayOsLink = async (forceRegenerate = false) => {
    if (!slip || !isDraft || lines.length === 0) return
    setActionError(null)
    try {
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
      const message = err instanceof Error ? err.message : 'Không thể tạo link PayOS cho tiền cọc.'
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
          notify.success(`PayOS đã xác nhận thanh toán cọc cho phiếu ${refreshed.data.slipNo}.`)
          printRentalSlip(refreshed.data)
        }
      } else {
        notify.error('PayOS chưa ghi nhận thanh toán cho mã đơn này.')
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không thể kiểm tra trạng thái PayOS.'
      setActionError(message)
      notify.error(message)
    }
  }

  const customers = customersQuery.data?.items ?? []
  const drafts = draftsQuery.data?.items ?? []

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
      <div className="space-y-4">
        {completedSlip && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-600" />
              <div>
                <div className="font-semibold">
                  Phiếu thuê {completedSlip.slipNo} đã kích hoạt thành công ({completedSlip.lines.length} bản sách)
                </div>
                <div className="mt-1 text-emerald-700">
                  Cọc đã thu: <strong>{formatVnd(completedSlip.totalDeposit)}</strong> · Hạn trả:{' '}
                  <strong>{formatRentalDateTime(completedSlip.lines[0]?.dueAt)}</strong>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => printRentalSlip(completedSlip)}
                icon={<Printer aria-hidden="true" className="size-3.5" />}
              >
                In phiếu thuê
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={resetForNewRental}
                icon={<RotateCcw aria-hidden="true" className="size-3.5" />}
              >
                Tạo phiếu thuê mới
              </Button>
            </div>
          </div>
        )}

        {actionError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700" role="alert">
            <AlertTriangle aria-hidden="true" className="mr-1.5 inline size-4" />
            {actionError}
          </div>
        )}

        <Card
          title={slip ? `Bản sách khách chọn · ${slip.slipNo}` : 'Bản sách khách chọn'}
          subtitle={slip ? `${formatRentalStatus(slip.status)} · Cọc bằng 100% giá bán thực tế` : 'Chọn khách hàng ở cột phải để lập phiếu thuê nháp'}
          action={
            slip && isDraft ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={cancelMutation.isPending}
                onClick={() => void handleCancelDraft()}
                icon={<XCircle aria-hidden="true" className="size-3.5" />}
              >
                {cancelMutation.isPending ? 'Đang hủy…' : 'Hủy phiếu nháp'}
              </Button>
            ) : undefined
          }
          bodyClassName="space-y-4"
        >
          <PosScannerField
            label="Quét CopyBarcode bản sách"
            placeholder="Quét CopyBarcode bản sách (VD: BC-0001)…"
            disabled={!slip || !isDraft || addLineMutation.isPending}
            hint={slip ? 'Quét CopyBarcode để kiểm tra và khóa bản sách' : 'Lập phiếu nháp trước khi quét bản sách'}
            onScan={handleScanCopy}
          />

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-indigo-50/70 text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-3">Bản sách / CopyBarcode</th>
                  <th className="px-3 py-3">Grade</th>
                  <th className="px-3 py-3 text-right">Cọc (100% giá bán)</th>
                  <th className="px-3 py-3 text-right">Thuê / ngày</th>
                  <th className="px-3 py-3 text-right">Phí dự kiến</th>
                  {isDraft && <th className="px-3 py-3 text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.length === 0 ? (
                  <tr>
                    <td colSpan={isDraft ? 6 : 5} className="px-3 py-8 text-center text-slate-400">
                      {slip ? 'Chưa có bản sách nào trong phiếu. Quét CopyBarcode để thêm.' : 'Chưa chọn phiếu thuê.'}
                    </td>
                  </tr>
                ) : (
                  lines.map((line) => (
                    <tr key={line.id}>
                      <td className="px-3 py-3">
                        <div className="font-semibold text-slate-800">
                          {line.titleName}
                          {line.volumeLabel ? ` · ${line.volumeLabel}` : ''}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">{line.copyBarcode}</div>
                      </td>
                      <td className="px-3 py-3">
                        <Badge variant={line.conditionGrade === 'A' ? 'success' : 'warning'} size="xs">
                          {line.conditionGrade}
                        </Badge>
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-slate-800">
                        {formatVnd(line.depositAmount)}
                      </td>
                      <td className="px-3 py-3 text-right text-slate-600">{formatVnd(line.dailyRate)}</td>
                      <td className="px-3 py-3 text-right text-slate-600">{formatVnd(line.baseRentFee)}</td>
                      {isDraft && (
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            aria-label={`Gỡ bản sách ${line.copyBarcode}`}
                            disabled={removeLineMutation.isPending}
                            onClick={() => void handleRemoveLine(line.id)}
                            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                          >
                            <Trash2 aria-hidden="true" className="size-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
            <span className="text-slate-500">
              {lines.length} bản sách · Tổng giá bán thực tế (Cọc không giảm theo hạng)
            </span>
            <strong className="text-lg text-slate-900">{formatVnd(totalDeposit)}</strong>
          </div>
        </Card>

        <Card
          title={slip ? `Thời hạn thuê · Hạng ${formatTierName(slip.tier.name)}` : 'Thời hạn thuê & Hạn mức'}
          subtitle="Phí thuê và phí gia hạn chỉ quyết toán theo số ngày giữ thực tế khi trả sách"
          bodyClassName="space-y-4"
        >
          <div className="grid gap-3 md:grid-cols-3">
            <TextField
              label="Ngày bắt đầu"
              value={slip ? formatRentalDate(slip.rentDate) : formatRentalDate(new Date().toISOString())}
              readOnly
              variant="outlined"
            />
            <TextField
              label={maxRentalDays ? `Số ngày thuê (1–${maxRentalDays} ngày)` : 'Số ngày thuê'}
              type="number"
              min={1}
              max={maxRentalDays}
              disabled={!slip || !isDraft}
              value={String(rentalDays)}
              onChange={(event) => {
                const parsed = Number(event.target.value)
                if (Number.isFinite(parsed)) {
                  setRentalDays(Math.min(maxRentalDays ?? Number.MAX_SAFE_INTEGER, Math.max(1, Math.trunc(parsed))))
                }
              }}
              variant="outlined"
            />
            <TextField
              label="Hạn trả dự kiến"
              value={slip && !isDraft && lines[0]?.dueAt ? formatRentalDateTime(lines[0].dueAt) : projectedDueDate}
              readOnly
              variant="outlined"
            />
          </div>

          {slip && (
            <div className="flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
              <CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>
                Hạng <strong>{formatTierName(slip.tier.name)}</strong>: tối đa <strong>{slip.tier.maxBooks} cuốn</strong>,{' '}
                <strong>{slip.tier.maxRentalDays} ngày</strong>, giảm <strong>{slip.tier.rentDiscountPct}%</strong> phí thuê.
                Đang giữ {slip.tier.heldBookCount} cuốn · Còn được thuê thêm {slip.tier.remainingBookQuota} cuốn.
              </span>
            </div>
          )}
        </Card>
      </div>

      <div className="space-y-4">
        <Card
          title="Khách thuê sách"
          action={
            slip ? (
              <Button type="button" size="sm" variant="secondary" onClick={resetForNewRental}>
                Đổi khách
              </Button>
            ) : undefined
          }
          bodyClassName="space-y-3"
        >
          {!slip ? (
            <>
              <TextField
                label="Tìm khách hàng theo SĐT hoặc họ tên"
                value={customerSearch}
                onChange={(event) => setCustomerSearch(event.target.value)}
                placeholder="Nhập SĐT hoặc tên khách…"
                variant="outlined"
                suffix={<Search aria-hidden="true" className="size-4 text-slate-400" />}
              />

              <div className="space-y-2">
                {customersQuery.isLoading && (
                  <p className="text-xs text-slate-500">Đang tìm hồ sơ khách hàng…</p>
                )}
                {customersQuery.isError && (
                  <p className="text-xs text-rose-700" role="alert">
                    Không thể tải danh sách khách hàng.
                  </p>
                )}
                {!customersQuery.isLoading && customers.length === 0 && (
                  <p className="text-xs text-slate-500">Không tìm thấy khách hàng phù hợp.</p>
                )}
                {customers.map((customer) => (
                  <div
                    key={customer.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-900">{customer.fullName}</div>
                      <div className="text-xs text-slate-500">
                        {customer.phone} · Hạng {formatTierName(customer.tierName)}
                      </div>
                      {customer.isFlagged && (
                        <div className="mt-0.5 text-[11px] font-medium text-rose-600">
                          Đang bị chặn thuê{customer.flagReason ? `: ${customer.flagReason}` : ''}
                        </div>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={createMutation.isPending}
                      onClick={() => void handleSelectCustomer(customer)}
                      icon={<Plus aria-hidden="true" className="size-3.5" />}
                    >
                      Lập phiếu
                    </Button>
                  </div>
                ))}
              </div>

              {drafts.length > 0 && (
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Phiếu nháp đang mở ({drafts.length})
                  </div>
                  {drafts.map((draft) => (
                    <button
                      key={draft.id}
                      type="button"
                      onClick={() => handleResumeDraft(draft.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/40 px-3 py-2 text-left text-xs hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                    >
                      <span className="min-w-0 truncate">
                        <strong className="font-mono text-indigo-700">{draft.slipNo}</strong> · {draft.customerName}
                      </span>
                      <span className="shrink-0 text-slate-500">{draft.bookCount} cuốn</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-slate-900">{slip.customer.fullName}</div>
                  <div className="text-xs text-slate-500">{slip.customer.phone}</div>
                </div>
                <Badge variant="brand">Hạng {formatTierName(slip.tier.name)}</Badge>
              </div>

              <div className="grid gap-2 text-xs text-slate-600">
                <div>
                  CCCD/CMND:{' '}
                  <strong className="text-slate-900">{slip.customer.nationalId || 'Chưa cập nhật'}</strong>
                </div>
                <div>
                  Địa chỉ:{' '}
                  <strong className="text-slate-900">{slip.customer.address || 'Chưa cập nhật'}</strong>
                </div>
              </div>

              {slip.requiresIdentityVerification && !slip.hasRequiredIdentity && isDraft && (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <div>
                    <AlertTriangle aria-hidden="true" className="mr-1 inline size-4" />
                    Tổng cọc vượt 1.000.000đ: cần cập nhật đủ CCCD và địa chỉ trước khi giao sách.
                  </div>
                  <TextField
                    label="CCCD / CMND *"
                    value={identityNationalId}
                    onChange={(event) =>
                      setIdentityDraft({
                        slipId: slip.id,
                        nationalId: event.target.value,
                        address: identityAddress,
                      })
                    }
                    variant="outlined"
                  />
                  <TextField
                    label="Địa chỉ hiện tại *"
                    value={identityAddress}
                    onChange={(event) =>
                      setIdentityDraft({
                        slipId: slip.id,
                        nationalId: identityNationalId,
                        address: event.target.value,
                      })
                    }
                    variant="outlined"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isSavingIdentity}
                    onClick={() => void handleSaveIdentity()}
                    icon={<UserCheck aria-hidden="true" className="size-3.5" />}
                  >
                    {isSavingIdentity ? 'Đang lưu…' : 'Lưu CCCD & địa chỉ'}
                  </Button>
                </div>
              )}
            </>
          )}
        </Card>
        <PosPaymentPanel
          total={totalDeposit}
          method={paymentMethod}
          status={paymentStatus}
          payment={paymentQuery.data}
          cashReceived={cashReceived}
          bankReference={bankReference}
          disabled={Boolean(rentalWarning) || !isDraft}
          disabledReason={rentalWarning}
          isSubmitting={completeMutation.isPending || createPaymentMutation.isPending || createPayOsLinkMutation.isPending}
          onCashReceivedChange={setCashReceived}
          onBankReferenceChange={setBankReference}
          onMethodChange={(method) => {
            setPaymentMethod(method)
            setPaymentStatus('idle')
          }}
          onComplete={() => void handleCompleteDeposit()}
          onCreatePayOsLink={(forceRegenerate) => void handleCreatePayOsLink(forceRegenerate)}
          onSyncPayOsPayment={() => void handleSyncPayOs()}
          isSyncingPayOs={syncPayOsMutation.isPending}
          title={slip ? `Thu tiền cọc · Hạng ${formatTierName(slip.tier.name)}` : 'Thu tiền cọc (100%)'}
          subtitle={`Phí thuê dự kiến (${rentalDays} ngày): ${formatVnd(rentalFeePreview)}`}
          actionLabel={paymentMethod === 'payos' ? 'In phiếu thuê' : 'Xác nhận & In phiếu thuê'}
        />
      </div>
    </div>
  )
}
