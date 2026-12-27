import { Button, ConfirmationDialog } from '@/components/common'

type StockOutReasonDialogProps = {
  confirmLabel: string
  isPending: boolean
  label: string
  message: string
  onChangeReason: (value: string) => void
  onClose: () => void
  onConfirm: () => void
  placeholder: string
  reason: string
  requireReason?: boolean
  title: string
}

export function StockOutReasonDialog({
  confirmLabel,
  isPending,
  label,
  message,
  onChangeReason,
  onClose,
  onConfirm,
  placeholder,
  reason,
  requireReason = false,
  title,
}: StockOutReasonDialogProps) {
  return (
    <ConfirmationDialog
      actions={
        <div className="w-full space-y-3">
          <label className="block text-left text-xs font-medium text-slate-700">
            {label}
            <textarea
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
              onChange={(e) => onChangeReason(e.target.value)}
              placeholder={placeholder}
              rows={2}
              value={reason}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button onClick={onClose} type="button" variant="ghost">
              Quay lại
            </Button>
            <Button
              disabled={(requireReason && !reason.trim()) || isPending}
              loading={isPending}
              onClick={onConfirm}
              type="button"
              variant="danger"
            >
              {confirmLabel}
            </Button>
          </div>
        </div>
      }
      message={message}
      onClose={onClose}
      title={title}
    />
  )
}
