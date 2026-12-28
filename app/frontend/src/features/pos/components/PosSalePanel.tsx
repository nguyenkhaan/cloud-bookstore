import { Link } from 'react-router-dom'
import { CheckCircle2, Loader2, Printer, UserRound, X, XCircle } from 'lucide-react'
import { Badge, Button, Card, ConfirmationDialog, TextField } from '@/components/common'
import { printSaleInvoice } from '../pos-print'
import { bookLabel, formatVnd } from '../pos-transaction.utils'
import { PosPaymentPanel } from './PosPaymentPanel'
import { PosCustomerCombobox } from './PosCustomerCombobox'
import { PosScannerField } from './PosScannerField'
import { CartLineGroup } from './shared/CartLineGroup'
import { usePosSale, TIER_LABELS } from '../hooks/usePosSale'
import type { PosSalePanelProps } from '../hooks/usePosSale'

export function PosSalePanel({ resetSignal = 0 }: PosSalePanelProps) {
  const {
    canSuggestCopies, returnState, returnedPaymentId, customerError, pendingLines, removingLineIds,
    quoteError, pickerGroupKey, setPickerGroupKey, paymentMethod, setPaymentMethod, setCashReceived,
    activePaymentId, staleLinkNotice, panelError, setPanelError, quotePreview,
    isCancelDialogOpen, setIsCancelDialogOpen, cancelReason, setCancelReason, cancelError,
    setCancelError, cancelSaleMutation, completeSaleMutation, createPaymentMutation,
    createPayOsLinkMutation, syncPayOsMutation, paymentQuery, saleQuery, invoice, resetForNewSale,
    isBusy, isSavingCustomer, holdingLineCount, activeLines, lineGroups, subtotal, discount, total,
    currentSale, isDraftEditable, effectiveTierName, effectiveDiscountPct, effectiveCustomerName,
    effectiveCustomerPhone, isWalkIn, statusMessage, paymentStatus, displayedCashReceived,
    handleScanCopy, dismissPendingLine, handleSelectCustomer, handleRemoveLine, handleCheckQuote,
    handleConfirmCancel, handleCompleteCashSale, handleCreatePayOsLink, handleSyncPayOs,
    paymentDisabledReason, hasQuotePriceDiff
  } = usePosSale({ resetSignal })

  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.6fr)]">
      <div className="min-w-0 space-y-4">
        <Card
          title="Giỏ hàng tại quầy"
          subtitle={invoice?.invoiceNo ? `Hóa đơn ${invoice.invoiceNo}` : undefined}
          headerClassName="flex-wrap"
          action={
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              {invoice?.status === 'DRAFT' && (
                <Button
                  type="button"
                  size="xs"
                  variant="danger"
                  disabled={isBusy || holdingLineCount > 0}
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
            </div>
          )}

          {invoice?.status === 'PAID' && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800"
              role="status"
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <CheckCircle2 aria-hidden="true" className="size-4 text-emerald-600" />
                Đã thanh toán hóa đơn {invoice.invoiceNo}.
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
              Đã hủy hóa đơn. Các bản sách đã được trả lại kho.
            </div>
          )}

          {quoteError && invoice?.status === 'DRAFT' && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800"
              role="alert"
            >
              <span>{quoteError}</span>
              <Button type="button" size="xs" variant="secondary" onClick={() => void handleCheckQuote(false)}>
                Thử lại
              </Button>
            </div>
          )}

          {hasQuotePriceDiff && quotePreview && invoice?.status === 'DRAFT' && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
              role="status"
            >
              <span>Giá vừa thay đổi: tổng mới {formatVnd(quotePreview.totalPayable)}.</span>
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
            placeholder="Quét mã, hoặc gõ mã / tên sách / ISBN để chọn…"
            hint="Gõ từ 2 ký tự để chọn bản còn bán được"
            disabled={!isDraftEditable}
            suggestChannel={canSuggestCopies ? 'SALE' : undefined}
            onScan={handleScanCopy}
          />

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-indigo-50/70 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-3 font-bold">STT</th>
                  <th className="px-3 py-3 font-bold">Sách</th>
                  <th className="px-3 py-3 font-bold">Grade</th>
                  <th className="px-3 py-3 text-right font-bold">Niêm yết</th>
                  <th className="px-3 py-3 text-right font-bold">Giảm</th>
                  <th className="px-3 py-3 text-right font-bold">Thành tiền</th>
                  <th className="px-2 py-3"><span className="sr-only">Thao tác</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lineGroups.map((group, index) => {
                  const label = bookLabel(group.titleName, group.volumeLabel)
                  const lastLine = group.lines[group.lines.length - 1]
                  const discountTotal = group.lines.reduce((sum, line) => sum + line.discountAmount, 0)
                  return (
                    <CartLineGroup
                      key={group.key}
                      index={index}
                      label={label}
                      lines={group.lines}
                      editionId={group.editionId}
                      channel="SALE"
                      columnCount={7}
                      editable={invoice?.status === 'DRAFT'}
                      disabled={isBusy}
                      removingIds={removingLineIds}
                      isPickerOpen={pickerGroupKey === group.key}
                      onTogglePicker={() => setPickerGroupKey(pickerGroupKey === group.key ? null : group.key)}
                      onClosePicker={() => setPickerGroupKey(null)}
                      onRemove={handleRemoveLine}
                      onPick={(barcode) => {
                        // The picker stays open so several copies can be scanned in a row.
                        const error = handleScanCopy(barcode)
                        if (error) setPanelError(error)
                      }}
                    >
                      <td className="px-3 py-3 text-right align-top tabular-nums">{formatVnd(group.lines.reduce((sum, line) => sum + line.listPrice, 0))}</td>
                      <td className="px-3 py-3 text-right align-top tabular-nums">
                        {lastLine.discountPct}%
                        {discountTotal > 0 && <div className="text-[11px] text-emerald-700">-{formatVnd(discountTotal)}</div>}
                      </td>
                      <td className="px-3 py-3 text-right align-top font-semibold tabular-nums text-slate-800">{formatVnd(group.lines.reduce((sum, line) => sum + line.finalPrice, 0))}</td>
                    </CartLineGroup>
                  )
                })}
                {pendingLines.map((line) => (
                  <tr key={line.key} className={line.status === 'error' ? 'bg-rose-50/60' : 'bg-slate-50/60'}>
                    <td className="px-3 py-3 text-slate-400">—</td>
                    <td className="px-3 py-3" colSpan={5}>
                      <div className="font-mono text-[11px] text-slate-600">{line.barcode}</div>
                      {line.status === 'holding' ? (
                        <div className="mt-0.5 inline-flex items-center gap-1.5 text-slate-600" role="status">
                          <Loader2 aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />
                          Đang giữ…
                        </div>
                      ) : (
                        <div className="mt-0.5 text-rose-700" role="alert">{line.message}</div>
                      )}
                    </td>
                    <td className="px-2 py-3">
                      {line.status === 'error' && (
                        <button
                          type="button"
                          aria-label={`Bỏ dòng lỗi ${line.barcode}`}
                          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-100 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                          onClick={() => dismissPendingLine(line.key)}
                        >
                          <X aria-hidden="true" className="size-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {activeLines.length === 0 && pendingLines.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                      {saleQuery.isFetching ? 'Đang tải hóa đơn…' : 'Chưa có bản sách. Quét hoặc gõ mã ở ô trên.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <p className="border-t border-slate-100 pt-3 text-xs text-slate-500">{activeLines.length} bản sách</p>
        </Card>
      </div>
      <div className="min-w-0 space-y-4">
        <Card title="Khách hàng & Thanh toán" bodyClassName="space-y-4">
          <section aria-label="Khách hàng" className="space-y-3 rounded-xl border border-slate-200 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <UserRound aria-hidden="true" className="size-4" />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-slate-900">{effectiveCustomerName}</div>
                  <div className="text-[11px] text-slate-500">
                    {[effectiveCustomerPhone, statusMessage].filter(Boolean).join(', ') || 'Không cần hồ sơ'}
                  </div>
                </div>
              </div>
              <Badge variant={isWalkIn ? 'neutral' : 'brand'} size="xs">
                {isWalkIn ? 'Vãng lai' : TIER_LABELS[effectiveTierName]}
              </Badge>
            </div>
            {isSavingCustomer && (
              <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-500" role="status">
                <Loader2 aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" />
                Đang lưu khách vào hóa đơn…
              </p>
            )}
            {customerError && <p className="text-[11px] text-rose-700" role="alert">{customerError}</p>}
            {isDraftEditable && (
              <div className="space-y-2">
                <PosCustomerCombobox label="Đổi khách (SĐT hoặc tên)" onSelect={(customer) => handleSelectCustomer(customer)} />
                {!isWalkIn && (
                  <Button type="button" size="xs" variant="outline" onClick={() => handleSelectCustomer(null)}>
                    Chuyển sang khách vãng lai
                  </Button>
                )}
              </div>
            )}
          </section>
          <dl className="space-y-1.5 text-xs text-slate-600">
            <div className="flex justify-between">
              <dt>Tạm tính ({activeLines.length} bản)</dt>
              <dd className="tabular-nums">{formatVnd(subtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Giảm thành viên{effectiveDiscountPct ? ` (${effectiveDiscountPct}%)` : ''}</dt>
              <dd className="tabular-nums text-emerald-700">-{formatVnd(discount)}</dd>
            </div>
          </dl>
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
            actionLabel="Thanh toán & in hóa đơn"
          />
        </Card>
      </div>

      {isCancelDialogOpen && (
        <ConfirmationDialog
          title="Hủy hóa đơn bán nháp"
          message="Hóa đơn bị hủy và các bản đang giữ được trả lại kệ ngay."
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
