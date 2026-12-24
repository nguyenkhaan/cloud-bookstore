import { useRef } from 'react'
import { Image as ImageIcon, Paperclip, X } from 'lucide-react'
import { Button, Card } from '@/components/common'
import type { StockOutApprovalStage } from './stock-out.utils'

type StockOutApprovalSidebarProps = {
  approvalStage: StockOutApprovalStage
  canApprove?: boolean
  canCancel?: boolean
  canConfirm: boolean
  canEditDraft: boolean
  canSubmit: boolean
  canUploadEvidence?: boolean
  evidenceLabel: string
  evidencePreviewUrl: string | null
  isApproving?: boolean
  isCancelling?: boolean
  isConfirming: boolean
  isRejecting?: boolean
  isSubmittingApproval: boolean
  isUploadingEvidence: boolean
  onApproveStockOut?: () => void
  onCancelStockOut?: () => void
  onClearEvidence: () => void
  onConfirmStockOut: () => void
  onFileSelected: (file: File | null) => void
  onNavigateApprovals: () => void
  onRejectStockOut?: () => void
  onSendForApproval: () => void
}

const STAGE_BADGE: Record<StockOutApprovalStage, { label: string; className: string }> = {
  COMPLETED: {
    label: 'Đã hoàn tất xuất kho',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  APPROVED: {
    label: 'Đã được Quản lý duyệt',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  PENDING_APPROVAL: {
    label: 'Đang chờ Quản lý duyệt',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  REJECTED: {
    label: 'Đã từ chối',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  CANCELLED: {
    label: 'Phiếu đã hủy',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  DRAFT: {
    label: 'Đang soạn phiếu xuất',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
}

export function StockOutApprovalSidebar({
  approvalStage,
  canApprove = false,
  canCancel = false,
  canConfirm,
  canEditDraft,
  canSubmit,
  canUploadEvidence = true,
  evidenceLabel,
  evidencePreviewUrl,
  isApproving = false,
  isCancelling = false,
  isConfirming,
  isRejecting = false,
  isSubmittingApproval,
  isUploadingEvidence,
  onApproveStockOut,
  onCancelStockOut,
  onClearEvidence,
  onConfirmStockOut,
  onFileSelected,
  onNavigateApprovals,
  onRejectStockOut,
  onSendForApproval,
}: StockOutApprovalSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const badge = STAGE_BADGE[approvalStage]

  return (
    <div className="space-y-6">
      <Card bodyClassName="space-y-4" padding="lg">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">Bằng chứng hiện trạng</h2>
          {canEditDraft && (evidencePreviewUrl || evidenceLabel) && (
            <button
              aria-label="Gỡ ảnh đính kèm"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              onClick={onClearEvidence}
              type="button"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 aspect-16/10 flex items-center justify-center">
          {evidencePreviewUrl ? (
            <img
              alt="Bằng chứng hiện trạng sách xuất kho"
              className="h-full w-full object-cover"
              src={evidencePreviewUrl}
            />
          ) : (
            <div className="p-4 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-slate-200/80 text-slate-500">
                <ImageIcon className="h-5 w-5" />
              </div>
              <p className="mt-2 text-xs font-semibold text-slate-700">
                {evidenceLabel ? 'Tệp đính kèm hiện trạng' : 'Chưa đính kèm ảnh'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {evidenceLabel || 'Hỗ trợ ảnh JPEG, PNG, WebP (tối đa 10 MB)'}
              </p>
            </div>
          )}
        </div>

        {evidencePreviewUrl && evidenceLabel && (
          <p className="truncate text-[11px] font-medium text-slate-600" title={evidenceLabel}>
            {evidenceLabel}
          </p>
        )}

        <input
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            onFileSelected(e.target.files?.[0] ?? null)
            e.target.value = ''
          }}
          ref={fileInputRef}
          type="file"
        />

        {canUploadEvidence && (
          <Button
            disabled={!canEditDraft || isUploadingEvidence}
            icon={<Paperclip className="h-3.5 w-3.5" />}
            loading={isUploadingEvidence}
            onClick={() => fileInputRef.current?.click()}
            type="button"
            variant="outline"
          >
            {isUploadingEvidence ? 'Đang tải ảnh lên...' : 'Tải ảnh bằng chứng'}
          </Button>
        )}
      </Card>

      <Card bodyClassName="space-y-4" padding="lg">
        <h2 className="text-sm font-bold text-slate-900">Trạng thái phê duyệt</h2>

        <div>
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${badge.className}`}
          >
            {badge.label}
          </span>
        </div>

        <div className="space-y-2.5">
          <Button
            className="w-full justify-center"
            disabled={!canSubmit || isSubmittingApproval || isUploadingEvidence}
            loading={isSubmittingApproval}
            onClick={onSendForApproval}
            type="button"
            variant="primary"
          >
            Gửi Quản lý phê duyệt
          </Button>

          <Button
            className="w-full justify-center"
            disabled={!canConfirm || isConfirming}
            loading={isConfirming}
            onClick={onConfirmStockOut}
            type="button"
            variant="outline"
          >
            Xác nhận xuất kho
          </Button>

          {canApprove && approvalStage === 'PENDING_APPROVAL' && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button
                className="w-full justify-center"
                disabled={isApproving || isRejecting}
                loading={isApproving}
                onClick={onApproveStockOut}
                size="sm"
                type="button"
                variant="primary"
              >
                Duyệt phiếu
              </Button>
              <Button
                className="w-full justify-center"
                disabled={isApproving || isRejecting}
                loading={isRejecting}
                onClick={onRejectStockOut}
                size="sm"
                type="button"
                variant="danger"
              >
                Từ chối
              </Button>
            </div>
          )}

          {canCancel && (approvalStage === 'PENDING_APPROVAL' || approvalStage === 'APPROVED') && (
            <Button
              className="w-full justify-center"
              disabled={isCancelling}
              loading={isCancelling}
              onClick={onCancelStockOut}
              size="sm"
              type="button"
              variant="ghost"
            >
              Hủy phiếu xuất (mở khóa sách)
            </Button>
          )}

          {(approvalStage === 'PENDING_APPROVAL' || approvalStage === 'REJECTED') && (
            <button
              className="block w-full text-center text-xs font-semibold text-indigo-600 hover:underline pt-1"
              onClick={onNavigateApprovals}
              type="button"
            >
              Xem tại Phê duyệt
            </button>
          )}
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Chỉ được xác nhận xuất kho sau khi phiếu đã ở trạng thái Đã duyệt. Mọi thao tác được lưu nhật ký kiểm toán.
        </p>
      </Card>
    </div>
  )
}
