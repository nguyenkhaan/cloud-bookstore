import { History } from 'lucide-react'
import { Button, Card, SelectBox } from '@/components/common'
import type { StockOutDetail, StockOutType } from '../../catalog.type'
import { STOCK_OUT_TYPE_OPTIONS, formatDateTimeVi } from './stock-out.utils'

type StockOutInfoCardProps = {
  activeSlip: StockOutDetail | null
  actorName: string
  businessReason: string
  canEditDraft: boolean
  onChangeBusinessReason: (value: string) => void
  onChangeStockOutType: (value: StockOutType) => void
  onOpenRecentSlips: () => void
  recentSlipsCount: number
  stockOutType: StockOutType
}

export function StockOutInfoCard({
  activeSlip,
  actorName,
  businessReason,
  canEditDraft,
  onChangeBusinessReason,
  onChangeStockOutType,
  onOpenRecentSlips,
  recentSlipsCount,
  stockOutType,
}: StockOutInfoCardProps) {
  return (
    <Card bodyClassName="space-y-5" padding="lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900">Thông tin phiếu xuất</h2>
        <Button
          icon={<History className="h-4 w-4" />}
          onClick={onOpenRecentSlips}
          type="button"
          variant="outline"
        >
          Phiếu xuất ({recentSlipsCount})
        </Button>
      </div>

      <div className="grid gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <span className="block text-[11px] font-medium text-slate-500">Mã phiếu</span>
          <span className="mt-0.5 block font-mono font-bold text-slate-900">
            {activeSlip?.code ?? 'Tự sinh khi gửi'}
          </span>
        </div>
        <div>
          <span className="block text-[11px] font-medium text-slate-500">Ngày lập</span>
          <span className="mt-0.5 block font-semibold text-slate-800">
            {activeSlip ? formatDateTimeVi(activeSlip.createdAt) : new Date().toLocaleDateString('vi-VN')}
          </span>
        </div>
        <div>
          <span className="block text-[11px] font-medium text-slate-500">Người lập</span>
          <span className="mt-0.5 block font-semibold text-slate-800">
            {activeSlip?.createdByName ?? actorName}
          </span>
        </div>
        <div>
          <span className="block text-[11px] font-medium text-slate-500">
            {activeSlip?.status === 'REJECTED'
              ? 'Người từ chối'
              : activeSlip?.status === 'CANCELLED'
                ? 'Trạng thái duyệt'
                : 'Người phê duyệt'}
          </span>
          <span className="mt-0.5 block font-semibold text-slate-800">
            {activeSlip?.status === 'CANCELLED'
              ? (activeSlip.approvedByName ?? 'Đã hủy (không duyệt)')
              : (activeSlip?.approvedByName ?? 'Chờ Quản trị viên duyệt')}
          </span>
        </div>
      </div>

      <div className="max-w-md">
        <SelectBox
          disabled={!canEditDraft}
          label="Loại xuất kho *"
          onChange={onChangeStockOutType}
          options={STOCK_OUT_TYPE_OPTIONS}
          searchable={false}
          value={stockOutType}
        />
      </div>

      <label className="block rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 focus-within:border-indigo-600 focus-within:ring-3 focus-within:ring-indigo-600/15">
        <span className="block text-xs font-semibold text-slate-500">Lý do nghiệp vụ *</span>
        <textarea
          className="mt-1 block w-full resize-y bg-transparent text-xs text-slate-900 outline-hidden disabled:opacity-60"
          disabled={!canEditDraft}
          onChange={(e) => onChangeBusinessReason(e.target.value)}
          placeholder="Mô tả rõ lý do xuất hủy / hoàn trả nhà cung cấp / thất lạc..."
          rows={2}
          value={businessReason}
        />
      </label>
    </Card>
  )
}
