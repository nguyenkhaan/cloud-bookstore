import { AlertTriangle, CalendarDays, CheckCircle2, Loader2, Printer, RotateCcw, X, XCircle } from 'lucide-react'
import { Badge, Button, Card, NumberField, TextField } from '@/components/common'
import { printRentalSlip } from '../pos-print'
import { formatRentalDate, formatRentalDateTime, formatTierName } from '../pos-rental.utils'
import { bookLabel, formatVnd, groupLinesByEdition } from '../pos-transaction.utils'
import { PosCustomerCombobox } from './PosCustomerCombobox'
import { PosPaymentPanel } from './PosPaymentPanel'
import { PosScannerField } from './PosScannerField'
import { CartLineGroup } from './shared/CartLineGroup'
import { usePosRental } from '../hooks/usePosRental'

const IDENTITY_THRESHOLD_VND = 1_000_000

export function PosRentalPanel() {
  const {
    canSuggestCopies, rentalDays, setRentalDays, previewDays, paymentMethod, setPaymentMethod,
    paymentStatus, setPaymentStatus, cashReceived, setCashReceived, bankReference, setBankReference,
    actionError, setActionError, setIdentityDraft, isSavingIdentity, completedSlip, queued,
    setQueued, rejected, setRejected, pickerGroupKey, setPickerGroupKey, paymentQuery,
    createMutation, addLineMutation, removeLineMutation, cancelMutation, completeMutation,
    createPaymentMutation, createPayOsLinkMutation, syncPayOsMutation, slip, isDraft, lines,
    maxRentalDays, totalDeposit, rentalFeePreview, queuedForHold, needsIdentity, identityNationalId,
    identityAddress, projectedDueDate, rentalWarning, resetForNewRental, handleSelectCustomer,
    handleResumeDraft, handleScanCopy, handleRemoveLine, handleCancelDraft, handleCompleteDeposit,
    handleCreatePayOsLink, handleSyncPayOs, drafts, showQueued, rowCount, footerDeposit
  } = usePosRental()

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
      <div className="min-w-0 space-y-4">
        {completedSlip && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900" role="status">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-600" />
              <div>
                <div className="font-semibold">
                  Phiếu {completedSlip.slipNo} đã kích hoạt với {completedSlip.lines.length} bản
                </div>
                <div className="mt-1 text-emerald-800">
                  Cọc {formatVnd(completedSlip.totalDeposit)}, hạn trả {formatRentalDateTime(completedSlip.lines[0]?.dueAt)}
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
                Phiếu thuê mới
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

        {rejected.length > 0 && (
          <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900" role="alert">
            <div className="flex items-center justify-between gap-2">
              <strong>Không giữ được {rejected.length} bản</strong>
              <Button type="button" size="xs" variant="secondary" onClick={() => setRejected([])}>Đã hiểu</Button>
            </div>
            <ul className="space-y-1">
              {rejected.map((item) => (
                <li key={item.copyBarcode}>
                  <span className="font-mono font-semibold">{item.copyBarcode}</span>: {item.reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        <Card
          title={slip ? `Phiếu ${slip.slipNo}` : 'Sách thuê'}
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
                {cancelMutation.isPending ? 'Đang hủy…' : 'Hủy phiếu'}
              </Button>
            ) : undefined
          }
          bodyClassName="space-y-4"
        >
          <PosScannerField
            label="Quét CopyBarcode bản sách"
            placeholder="Quét mã, hoặc gõ mã / tên sách / ISBN để chọn…"
            disabled={Boolean(slip && !isDraft) || addLineMutation.isPending || createMutation.isPending}
            hint={slip ? 'Gõ từ 2 ký tự để chọn bản còn thuê được' : 'Quét trước, chọn khách sau để giữ sách'}
            suggestChannel={canSuggestCopies ? 'RENTAL' : undefined}
            onScan={handleScanCopy}
          />

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-indigo-50/70 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-3">Bản sách / CopyBarcode</th>
                  <th className="px-3 py-3">Grade</th>
                  <th className="px-3 py-3 text-right">Cọc (100% giá bán)</th>
                  <th className="px-3 py-3 text-right">Thuê / ngày</th>
                  <th className="px-3 py-3 text-right">Phí dự kiến</th>
                  <th className="px-3 py-3 text-right"><span className="sr-only">Thao tác</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rowCount === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                      {slip ? 'Phiếu chưa có sách. Quét mã ở ô trên.' : 'Chưa có sách. Quét mã ở ô trên.'}
                    </td>
                  </tr>
                )}
                {showQueued && queued.map((item) => (
                  <tr key={item.key} className={item.status === 'invalid' ? 'bg-rose-50/60' : 'bg-slate-50/60'}>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-slate-800">
                        {item.copy?.titleName ? bookLabel(item.copy.titleName, item.copy.volumeLabel) : item.barcode}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">{item.barcode}</div>
                      {item.status === 'checking' && (
                        <div className="mt-0.5 inline-flex items-center gap-1.5 text-slate-600" role="status">
                          <Loader2 aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />
                          Đang kiểm tra…
                        </div>
                      )}
                      {item.status === 'ready' && <div className="mt-0.5 text-amber-800">Chưa giữ. Chọn khách để giữ.</div>}
                      {item.status === 'invalid' && <div className="mt-0.5 text-rose-700" role="alert">{item.message}</div>}
                    </td>
                    <td className="px-3 py-3">
                      {item.copy && (
                        <Badge variant={item.copy.conditionGrade === 'A' ? 'success' : 'warning'} size="xs">
                          {item.copy.conditionGrade}
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-800">
                      {item.copy?.sellingPrice ? formatVnd(item.copy.sellingPrice) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-600">
                      {item.copy?.rentalRate ? formatVnd(item.copy.rentalRate) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right text-slate-500">—</td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        aria-label={`Bỏ ${item.barcode}`}
                        onClick={() => setQueued((items) => items.filter((candidate) => candidate.key !== item.key))}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                      >
                        <X aria-hidden="true" className="size-4" />
                      </button>
                    </td>
                  </tr>
                ))}
                {!showQueued && groupLinesByEdition(lines).map((group) => {
                  const rates = [...new Set(group.lines.map((line) => line.dailyRate))]
                  return (
                    <CartLineGroup
                      key={group.key}
                      label={bookLabel(group.titleName, group.volumeLabel)}
                      lines={group.lines}
                      editionId={group.editionId}
                      channel="RENTAL"
                      columnCount={6}
                      editable={isDraft}
                      disabled={removeLineMutation.isPending || addLineMutation.isPending}
                      isPickerOpen={pickerGroupKey === group.key}
                      onTogglePicker={() => setPickerGroupKey(pickerGroupKey === group.key ? null : group.key)}
                      onClosePicker={() => setPickerGroupKey(null)}
                      onRemove={(lineId) => void handleRemoveLine(lineId)}
                      onPick={(barcode) => {
                        void handleScanCopy(barcode).then((error) => { if (error) setActionError(error) })
                      }}
                    >
                      <td className="px-3 py-3 text-right align-top font-semibold tabular-nums text-slate-800">
                        {formatVnd(group.lines.reduce((sum, line) => sum + line.depositAmount, 0))}
                      </td>
                      <td className="px-3 py-3 text-right align-top tabular-nums text-slate-600">{rates.length === 1 ? formatVnd(rates[0]) : 'Nhiều mức'}</td>
                      <td className="px-3 py-3 text-right align-top tabular-nums text-slate-600">
                        {formatVnd(group.lines.reduce((sum, line) => sum + line.baseRentFee, 0))}
                      </td>
                    </CartLineGroup>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
            <span className="text-slate-500">{rowCount} bản sách{showQueued && queuedForHold.length > 0 ? ', cọc dự kiến' : ''}</span>
            <strong className="text-lg tabular-nums text-slate-900">{formatVnd(footerDeposit)}</strong>
          </div>
        </Card>

        <Card
          title="Thời hạn thuê"
          bodyClassName="space-y-4"
        >
          <div className="grid gap-3 md:grid-cols-3">
            <TextField
              label="Ngày bắt đầu"
              value={slip ? formatRentalDate(slip.rentDate) : formatRentalDate(new Date().toISOString())}
              readOnly
              variant="outlined"
            />
            <NumberField
              label={maxRentalDays ? `Số ngày thuê (1–${maxRentalDays})` : 'Số ngày thuê'}
              min={1}
              max={maxRentalDays}
              disabled={Boolean(slip && !isDraft)}
              value={rentalDays}
              onValueChange={setRentalDays}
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
            <div className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
              <CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>
                Tối đa {slip.tier.maxBooks} cuốn, {slip.tier.maxRentalDays} ngày, giảm {slip.tier.rentDiscountPct}% phí thuê. Đang giữ {slip.tier.heldBookCount}, còn thuê thêm được {slip.tier.remainingBookQuota}.
              </span>
            </div>
          )}
        </Card>
      </div>

      <div className="min-w-0 space-y-4">
        <Card
          title="Khách thuê"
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
              <PosCustomerCombobox
                blockFlagged
                disabled={createMutation.isPending}
                onSelect={(customer) => void handleSelectCustomer(customer)}
              />
              {createMutation.isPending && (
                <p className="inline-flex items-center gap-1.5 text-xs text-slate-600" role="status">
                  <Loader2 aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />
                  Đang lập phiếu và giữ sách…
                </p>
              )}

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
                      className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-left text-xs hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                    >
                      <span className="min-w-0 truncate">
                        <strong className="font-mono text-slate-800">{draft.slipNo}</strong> {draft.customerName}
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

              {needsIdentity ? (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <p>Cọc trên {formatVnd(IDENTITY_THRESHOLD_VND)}: nhập CCCD và địa chỉ. Thông tin được lưu khi thu cọc.</p>
                  <TextField
                    label="CCCD / CMND *"
                    value={identityNationalId}
                    maxLength={20}
                    onChange={(event) =>
                      setIdentityDraft({ slipId: slip.id, nationalId: event.target.value, address: identityAddress })
                    }
                    variant="outlined"
                  />
                  <TextField
                    label="Địa chỉ hiện tại *"
                    value={identityAddress}
                    maxLength={500}
                    onChange={(event) =>
                      setIdentityDraft({ slipId: slip.id, nationalId: identityNationalId, address: event.target.value })
                    }
                    variant="outlined"
                  />
                </div>
              ) : (
                <dl className="grid gap-1 text-xs text-slate-600">
                  <div><dt className="inline">CCCD: </dt><dd className="inline font-semibold text-slate-900">{slip.customer.nationalId || 'Chưa có'}</dd></div>
                  <div><dt className="inline">Địa chỉ: </dt><dd className="inline font-semibold text-slate-900">{slip.customer.address || 'Chưa có'}</dd></div>
                </dl>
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
          isSubmitting={completeMutation.isPending || createPaymentMutation.isPending || createPayOsLinkMutation.isPending || isSavingIdentity}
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
          title="Thu tiền cọc"
          subtitle={slip ? `Phí thuê dự kiến (${previewDays} ngày): ${formatVnd(rentalFeePreview)}` : undefined}
          actionLabel={paymentMethod === 'payos' ? 'In phiếu thuê' : 'Thu cọc & in phiếu'}
        />
      </div>
    </div>
  )
}
