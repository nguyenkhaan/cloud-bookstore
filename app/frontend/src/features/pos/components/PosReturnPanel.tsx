import { AlertTriangle, Calculator, CheckCircle2, CircleAlert, RefreshCw, RotateCcw, ScanLine } from 'lucide-react'
import { Badge, Button, Card, MoneyField, SelectBox, TextField, groupMoneyDigits } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { formatDamageApprovalStatus, formatRentalDateTime, formatTierName } from '../pos-rental.utils'
import { bookLabel, formatVnd } from '../pos-transaction.utils'
import { DamageReviewModal } from './DamageReviewModal'
import { PosScannerField } from './PosScannerField'
import { ReturnDeductionsCard } from './ReturnDeductionsCard'
import { usePosReturn, buildDefaultDraft } from '../hooks/usePosReturn'
import type { PosReturnPanelProps } from '../hooks/usePosReturn'

export function PosReturnPanel({ initialSlipId, onDone }: PosReturnPanelProps = {}) {
  const {
    isEmbedded, isAdmin, selectedSlipId, setSelectedSlipId, lineDrafts, setLineDrafts, quote,
    setQuote, quoteError, settlement, setSettlement, settleError, paymentMethod, setPaymentMethod,
    cashReceived, setCashReceived, bankReference, setBankReference, damageModalLine,
    setDamageModalLine, activeListQuery, quoteMutation, settleMutation, detail, activeSlips,
    defaultDamageName, verifiedCount, allVerified, requestQuote, selectSlip, handleLookupScan,
    handleScanCopy, updateLineDraft, handleConditionSelect, getSelectValue, handleSettle,
    handleRefreshApproval, conditionOptions, quoteByLineId, canSettle
  } = usePosReturn({ initialSlipId })

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
      <div className="space-y-4">
        {settlement && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900" role="status">
            <p>
              <strong>Đã quyết toán {settlement.returnNo}</strong> ({settlement.slipNo}).{' '}
              {settlement.quote.refundAmount > 0
                ? `Hoàn cọc ${formatVnd(settlement.quote.refundAmount)}.`
                : settlement.quote.additionalAmountDue > 0
                  ? `Đã thu thêm ${formatVnd(settlement.quote.additionalAmountDue)}.`
                  : 'Khấu trừ vừa đủ tiền cọc.'}{' '}
              Chi tiêu hợp lệ {formatVnd(settlement.newEligibleSpend)}, hạng {formatTierName(settlement.newTierName)}
              {settlement.tierChanged ? ' (hạng mới)' : ''}.
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                if (isEmbedded) {
                  onDone?.()
                  return
                }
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

        {!isEmbedded && <Card title="Chọn phiếu cần trả sách" bodyClassName="space-y-4">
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
                    {item.customerName}, {item.customerPhone}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Cọc {formatVnd(item.totalDeposit)}, hạn {formatRentalDateTime(item.latestDueAt)}
                  </div>
                </button>
              )
            })}
          </div>
        </Card>}

        {detail && (
          <Card
            title={`Kiểm định phiếu ${detail.slipNo}`}
            subtitle={`${detail.customer.fullName}, ${detail.customer.phone}, hạng ${formatTierName(detail.tier.name)}`}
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
                <thead className="bg-indigo-50/70 text-[11px] uppercase tracking-wide text-slate-500">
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
                            {bookLabel(line.titleName, line.volumeLabel)}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {line.copyBarcode}, {formatVnd(line.dailyRate)}/ngày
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

        {quote && <ReturnDeductionsCard quote={quote} detail={detail} />}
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
            <p className="text-xs text-slate-500">Chưa chọn phiếu thuê.</p>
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
                  <div className="text-[11px] font-bold uppercase tracking-wider">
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
                    {(['cash', 'payos'] as const).map((option) => (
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
                    <MoneyField
                      label="Tiền khách đưa bổ sung"
                      value={cashReceived ? String(cashReceived) : ''}
                      placeholder={groupMoneyDigits(String(quote.additionalAmountDue))}
                      disabled={Boolean(settlement)}
                      onValueChange={(digits) => setCashReceived(Number(digits) || 0)}
                      variant="outlined"
                    />
                  )}

                  {paymentMethod === 'payos' && (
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
