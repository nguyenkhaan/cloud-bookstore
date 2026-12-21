import { useEffect, useState } from 'react'
import { CheckCircle2, ShieldCheck, X } from 'lucide-react'
import { Button, TextField } from '@/components/common'
import { approvalsService } from '@/features/approvals/approvals.service'
import type { RentalLineItem } from '../pos-rental.type'
import { formatVnd } from '../pos-transaction.utils'

interface DamageReviewModalProps {
  open: boolean
  slipNo: string
  line: RentalLineItem | null
  isAdmin: boolean
  onClose: () => void
  onSubmitted: (summary: { approvedImmediately: boolean; penaltyAmount: number; description: string }) => void
}

export function DamageReviewModal({
  open,
  slipNo,
  line,
  isAdmin,
  onClose,
  onSubmitted,
}: DamageReviewModalProps) {
  const initialPct =
    line && line.bookPriceSnapshot > 0 && line.chargedDamagePenalty > 0
      ? Math.min(100, Math.max(1, Math.round((line.chargedDamagePenalty / line.bookPriceSnapshot) * 100)))
      : 30

  const [description, setDescription] = useState(line?.damageNote ?? '')
  const [penaltyPct, setPenaltyPct] = useState<number>(initialPct)
  const [reason, setReason] = useState('')
  const [approveImmediately, setApproveImmediately] = useState(isAdmin)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return undefined
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isSubmitting, onClose, open])

  if (!open || !line) return null

  const boundedPct = Math.min(100, Math.max(0, Number.isFinite(penaltyPct) ? penaltyPct : 0))
  const penaltyAmount = Math.round((line.bookPriceSnapshot * boundedPct) / 100)

  const handleSubmit = async () => {
    if (isSubmitting) return
    const trimmedDescription = description.trim()
    const trimmedReason = reason.trim()

    if (!trimmedDescription) {
      setError('Vui lòng mô tả cụ thể tình trạng hư hỏng của bản sách.')
      return
    }
    if (boundedPct <= 0 || boundedPct > 100 || penaltyAmount <= 0) {
      setError('Tỷ lệ khấu trừ phải nằm trong khoảng 1% đến 100% giá bán thực tế.')
      return
    }
    if (!trimmedReason) {
      setError('Vui lòng nhập lý do đề xuất mức phạt ngoại lệ.')
      return
    }

    setIsSubmitting(true)
    setError(null)
    try {
      await approvalsService.createDamagePenalty({
        rentalLineId: line.id,
        damageDescription: trimmedDescription,
        penaltyPercentage: boundedPct,
        penaltyAmount,
        reason: trimmedReason,
      })

      if (isAdmin && approveImmediately) {
        await approvalsService.updateDamagePenaltyStatus(line.id, {
          status: 'APPROVED',
          reason: trimmedReason,
        })
      }

      onSubmitted({
        approvedImmediately: isAdmin && approveImmediately,
        penaltyAmount,
        description: trimmedDescription,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể gửi yêu cầu duyệt mức phạt hư hỏng.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/45 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) onClose()
      }}
    >
      <div
        className="my-auto flex max-h-[calc(100vh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="damage-review-title"
      >
        <div className="border-b border-slate-200 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="damage-review-title" className="text-lg font-bold text-slate-900">
                Thẩm định hư hỏng ngoại lệ & Phê duyệt phạt
              </h2>
              <p className="mt-1 font-mono text-xs text-slate-500">
                {slipNo} · {line.copyBarcode}
              </p>
            </div>
            <button
              type="button"
              aria-label="Đóng thẩm định hư hỏng"
              disabled={isSubmitting}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              onClick={onClose}
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-slate-50 p-3">
            <div>
              <div className="text-sm font-bold text-slate-900">
                {line.copyBarcode} · {line.titleName}
                {line.volumeLabel ? ` · ${line.volumeLabel}` : ''}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Giá bán thực tế / cọc: <strong>{formatVnd(line.bookPriceSnapshot)}</strong>
              </div>
            </div>
            <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
              Ngoài khung chuẩn
            </span>
          </div>

          <TextField
            label="Mô tả tình trạng hư hỏng *"
            value={description}
            disabled={isSubmitting}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="VD: Bong gáy sách và ướt 15 trang cuối"
            variant="outlined"
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="Tỷ lệ bồi thường đề xuất (%) *"
              type="number"
              min={1}
              max={100}
              value={String(penaltyPct)}
              disabled={isSubmitting}
              onChange={(event) => setPenaltyPct(Number(event.target.value))}
              variant="outlined"
            />
            <div className="flex flex-col justify-end rounded-xl bg-rose-50 px-4 py-3 text-rose-700">
              <span className="text-[11px] font-medium">Số tiền khấu trừ dự kiến</span>
              <strong className="text-lg font-bold">{formatVnd(penaltyAmount)}</strong>
            </div>
          </div>

          <TextField
            label="Lý do đề xuất mức phạt *"
            value={reason}
            disabled={isSubmitting}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Nêu rõ lý do cần áp mức ngoài khung chuẩn"
            variant="outlined"
          />

          {isAdmin ? (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-3.5">
              <input
                type="checkbox"
                checked={approveImmediately}
                disabled={isSubmitting}
                onChange={(event) => setApproveImmediately(event.target.checked)}
                className="mt-1 accent-indigo-600"
              />
              <span>
                <strong className="block text-sm text-indigo-900">
                  <ShieldCheck aria-hidden="true" className="mr-1 inline size-4" />
                  Admin phê duyệt ngay tại quầy
                </strong>
                <span className="mt-1 block text-xs text-indigo-700">
                  Bỏ chọn nếu muốn gửi về Trung tâm Phê duyệt để xử lý sau.
                </span>
              </span>
            </label>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              Yêu cầu sẽ gửi tới Trung tâm Phê duyệt. Phiếu trả sẽ mở khóa quyết toán ngay sau khi Admin duyệt.
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700" role="alert">
              {error}
            </div>
          )}
        </div>

        <div className="flex flex-col-reverse justify-end gap-2 border-t border-slate-200 p-5 sm:flex-row">
          <Button type="button" variant="secondary" disabled={isSubmitting} onClick={onClose}>
            Hủy bỏ
          </Button>
          <Button
            type="button"
            disabled={isSubmitting}
            variant={isAdmin && approveImmediately ? 'success' : 'primary'}
            onClick={() => void handleSubmit()}
            icon={<CheckCircle2 aria-hidden="true" className="size-4" />}
          >
            {isSubmitting
              ? 'Đang gửi…'
              : isAdmin && approveImmediately
                ? 'Tạo & Phê duyệt ngay'
                : 'Gửi yêu cầu Admin duyệt'}
          </Button>
        </div>
      </div>
    </div>
  )
}
