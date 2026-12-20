import { useEffect, useRef } from 'react'
import { Badge, Button, TextField } from '@/components/common'

type CloseShiftDialogProps = {
  theoreticalCash: number
  countedCash: number
  explanation: string
  onExplanationChange: (value: string) => void
  onClose: () => void
  onConfirm: () => void
  pending?: boolean
  error?: string
}

const formatVnd = (amount: number) => `${new Intl.NumberFormat('vi-VN').format(amount)}đ`

export function CloseShiftDialog({
  theoreticalCash,
  countedCash,
  explanation,
  onExplanationChange,
  onClose,
  onConfirm,
  pending = false,
  error,
}: CloseShiftDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const variance = countedCash - theoreticalCash
  const requiresExplanation = variance !== 0

  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog?.showModal()
    return () => { dialog?.close(); trigger?.focus() }
  }, [])

  return (
    <dialog ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="close-shift-title" onCancel={(event) => { event.preventDefault(); if (!pending) onClose() }} className="fixed m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl backdrop:bg-slate-900/40">
      <div>
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-lg font-bold text-slate-900" id="close-shift-title">Đóng ca & bàn giao két</h2>
          <button aria-label="Đóng hộp thoại đóng ca" disabled={pending} className="flex h-11 w-11 items-center justify-center rounded-lg text-xl text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600" onClick={onClose} type="button">×</button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">Tiền hệ thống</p><p className="mt-1 font-bold text-slate-900">{formatVnd(theoreticalCash)}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">Tiền thực đếm</p><p className="mt-1 font-bold text-slate-900">{formatVnd(countedCash)}</p></div>
          <div className={`rounded-xl p-3 ${requiresExplanation ? 'bg-rose-50' : 'bg-emerald-50'}`}><p className="text-[11px] text-slate-500">Chênh lệch</p><p className={`mt-1 font-bold ${requiresExplanation ? 'text-rose-600' : 'text-emerald-600'}`}>{formatVnd(variance)}</p></div>
        </div>

        <div className="mt-5">
          {requiresExplanation && <Badge dot size="sm" variant="danger">Cần Admin xử lý chênh lệch</Badge>}
          <TextField
            label={`Giải trình chênh lệch ${requiresExplanation ? '*' : '(không bắt buộc)'}`}
            variant="outlined"
            invalid={requiresExplanation && !explanation.trim()}
            hint={requiresExplanation && !explanation.trim() ? 'Bắt buộc nhập khi chênh lệch khác 0đ.' : undefined}
            className="mt-2"
            id="variance-explanation"
            onChange={(event) => onExplanationChange(event.target.value)}
            placeholder="Nhập lý do và bằng chứng đối soát"
            value={explanation}
          />
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button disabled={pending} onClick={onClose} variant="secondary">Hủy</Button>
          <Button variant={requiresExplanation ? 'danger' : 'primary'} disabled={pending || (requiresExplanation && !explanation.trim())} onClick={onConfirm}>{pending ? 'Đang đóng ca...' : requiresExplanation ? 'Gửi duyệt đóng ca' : 'Xác nhận đóng ca'}</Button>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      </div>
    </dialog>
  )
}
