import { useEffect, useRef, useState } from 'react'
import { Button, SelectBox, TextField } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { useCreateCashAdjustmentMutation } from '../cash-session.hook'

export function CashAdjustmentModal({ sessionId, isPostClose, onClose }: { sessionId: string; isPostClose: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [direction, setDirection] = useState<'IN' | 'OUT'>('IN')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const mutation = useCreateCashAdjustmentMutation()
  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog?.showModal()
    return () => { dialog?.close(); trigger?.focus() }
  }, [])
  const changePayload = (change: () => void) => { change(); setIdempotencyKey(crypto.randomUUID()); mutation.reset() }
  const valid = Number.isSafeInteger(Number(amount)) && Number(amount) > 0 && reason.trim().length > 0
  const amountInvalid = amount !== '' && (!Number.isSafeInteger(Number(amount)) || Number(amount) <= 0)
  const reasonInvalid = reason !== '' && reason.trim().length === 0
  return <dialog ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="cash-adjustment-title" onCancel={(event) => { event.preventDefault(); if (!mutation.isPending) onClose() }} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl backdrop:bg-slate-900/40">
    <div className="flex items-start justify-between gap-4"><h2 id="cash-adjustment-title" className="text-lg font-bold text-slate-900">Đề nghị điều chỉnh két</h2><button type="button" aria-label="Đóng hộp thoại điều chỉnh két" disabled={mutation.isPending} onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-lg text-xl text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600">×</button></div>
    {isPostClose && <p className="mt-2 text-sm text-slate-600">Điều chỉnh sau đóng ca không thay đổi số kiểm đếm và tiền lý thuyết lịch sử.</p>}
    <form className="mt-5 space-y-4" onSubmit={(event) => {
      event.preventDefault()
      if (!valid || mutation.isPending) return
      mutation.mutate({ id: sessionId, payload: { direction, amount: Number(amount), reason: reason.trim(), idempotencyKey } }, { onSuccess: () => { notify.success('Đã gửi đề nghị điều chỉnh két.'); onClose() } })
    }}>
      <SelectBox label="Chiều điều chỉnh" value={direction} onChange={(value) => changePayload(() => setDirection(value === 'OUT' ? 'OUT' : 'IN'))} options={[{ value: 'IN', label: 'Nạp tiền vào két' }, { value: 'OUT', label: 'Rút tiền khỏi két' }]} />
      <TextField id="cash-adjustment-amount" label="Số tiền (VNĐ)" variant="outlined" className="mt-2" type="number" min="1" step="1" required invalid={amountInvalid} hint={amountInvalid ? 'Số tiền phải là số nguyên dương.' : undefined} value={amount} onChange={(event) => changePayload(() => setAmount(event.target.value))} />
      <TextField id="cash-adjustment-reason" label="Lý do điều chỉnh" variant="outlined" className="mt-2" required maxLength={500} invalid={reasonInvalid} hint={reasonInvalid ? 'Lý do không được để trống.' : undefined} value={reason} onChange={(event) => changePayload(() => setReason(event.target.value))} />
      {mutation.isError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{mutation.error.message}</p>}
      <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="secondary" disabled={mutation.isPending} onClick={onClose}>Hủy</Button><Button type="submit" variant="primary" disabled={!valid || mutation.isPending}>{mutation.isPending ? 'Đang gửi...' : 'Gửi đề nghị điều chỉnh'}</Button></div>
    </form>
  </dialog>
}
