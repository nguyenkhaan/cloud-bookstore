import type { FormEvent } from 'react'
import { ExternalLink, History, Search } from 'lucide-react'
import { Button, SelectBox } from '@/components/common'
import type { SelectOption } from '@/components/common'
import {
  INVENTORY_AVAILABILITY_OPTIONS,
  INVENTORY_STATUS_OPTIONS,
  type InventoryAvailabilityFilter,
  type InventoryStatusFilter,
} from './inventory-check.utils'

type InventoryCatalogControlsProps = {
  availabilityFilter: InventoryAvailabilityFilter
  canCreateRequest: boolean
  catalogTotalCount: number
  categoryFilter: string
  categoryOptions: SelectOption<string>[]
  currentUserName: string
  hasActiveFilters: boolean
  isFetchingSeries: boolean
  onChangeAvailabilityFilter: (val: InventoryAvailabilityFilter) => void
  onChangeCategoryFilter: (val: string) => void
  onChangeScanInput: (val: string) => void
  onChangeSearchTerm: (val: string) => void
  onChangeSeriesFilter: (val: string) => void
  onChangeSeriesSearch: (val: string) => void
  onChangeShowSelectedOnly: (next: boolean) => void
  onChangeStatusFilter: (val: InventoryStatusFilter) => void
  onClearSelection: () => void
  onCreateFromSelected: () => void
  onNavigateApprovals: () => void
  onOpenRequestsModal: () => void
  onResetFilters: () => void
  onScanSubmit: (event: FormEvent) => void
  pendingRequestsCount: number
  scanError: string
  scanInput: string
  scanning: boolean
  searchTerm: string
  selectedCount: number
  seriesFilter: string
  seriesOptions: SelectOption<string>[]
  showSelectedOnly: boolean
  statusFilter: InventoryStatusFilter
}

export function InventoryCatalogControls({
  availabilityFilter,
  canCreateRequest,
  catalogTotalCount,
  categoryFilter,
  categoryOptions,
  currentUserName,
  hasActiveFilters,
  isFetchingSeries,
  onChangeAvailabilityFilter,
  onChangeCategoryFilter,
  onChangeScanInput,
  onChangeSearchTerm,
  onChangeSeriesFilter,
  onChangeSeriesSearch,
  onChangeShowSelectedOnly,
  onChangeStatusFilter,
  onClearSelection,
  onCreateFromSelected,
  onNavigateApprovals,
  onOpenRequestsModal,
  onResetFilters,
  onScanSubmit,
  pendingRequestsCount,
  scanError,
  scanInput,
  scanning,
  searchTerm,
  selectedCount,
  seriesFilter,
  seriesOptions,
  showSelectedOnly,
  statusFilter,
}: InventoryCatalogControlsProps) {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Danh mục kiểm kê toàn bộ kho sách</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Người kiểm: <strong className="text-slate-800">{currentUserName}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            icon={<History className="h-4 w-4" />}
            onClick={onOpenRequestsModal}
            type="button"
            variant="outline"
          >
            Đề nghị điều chỉnh{pendingRequestsCount ? ` · ${pendingRequestsCount} chờ duyệt` : ''}
          </Button>
          <Button
            icon={<ExternalLink className="h-4 w-4" />}
            onClick={onNavigateApprovals}
            type="button"
            variant="ghost"
          >
            Trung tâm Phê duyệt
          </Button>
        </div>
      </div>

      <form className="flex flex-wrap gap-2" onSubmit={onScanSubmit}>
        <input
          aria-label="Quét hoặc nhập CopyBarcode để tự động tick chọn"
          className="flex-1 min-w-60 rounded-xl border-2 border-indigo-200 bg-indigo-50/20 py-3 px-4 font-mono text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:bg-white focus:outline-hidden"
          onChange={(e) => onChangeScanInput(e.target.value)}
          placeholder="Quét hoặc nhập CopyBarcode để tự động tick chọn & nhảy tới đúng dòng..."
          type="text"
          value={scanInput}
        />
        <Button disabled={scanning} type="submit" variant="primary">
          {scanning ? 'Đang định vị...' : 'Quét & Chọn'}
        </Button>
      </form>

      {scanError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800" role="alert">
          {scanError}
        </div>
      )}

      <div className="space-y-3 border-t border-slate-100 pt-4">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_180px_180px_185px_150px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
            <input
              aria-label="Tìm theo tên đầu sách hoặc CopyBarcode"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-4 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-hidden disabled:opacity-60"
              disabled={showSelectedOnly}
              onChange={(e) => onChangeSearchTerm(e.target.value)}
              placeholder="Tìm tên đầu sách hoặc CopyBarcode..."
              type="search"
              value={searchTerm}
            />
          </div>

          <SelectBox
            disabled={showSelectedOnly}
            hideLabel
            label="Lọc theo thể loại"
            onChange={onChangeCategoryFilter}
            options={categoryOptions}
            searchPlaceholder="Tìm thể loại..."
            value={categoryFilter}
          />

          <SelectBox
            disabled={showSelectedOnly}
            hideLabel
            isLoading={isFetchingSeries}
            label="Lọc theo bộ sách"
            onChange={onChangeSeriesFilter}
            onSearchChange={onChangeSeriesSearch}
            options={seriesOptions}
            searchPlaceholder="Tìm bộ sách..."
            value={seriesFilter}
          />

          <SelectBox
            disabled={showSelectedOnly}
            hideLabel
            label="Lọc theo trạng thái"
            onChange={onChangeStatusFilter}
            options={INVENTORY_STATUS_OPTIONS}
            searchable={false}
            value={statusFilter}
          />

          <SelectBox
            disabled={showSelectedOnly}
            hideLabel
            label="Lọc theo kênh sử dụng"
            onChange={onChangeAvailabilityFilter}
            options={INVENTORY_AVAILABILITY_OPTIONS}
            searchable={false}
            value={availabilityFilter}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div
              aria-label="Chế độ hiển thị kho kiểm kê"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs"
              role="group"
            >
              <button
                aria-pressed={!showSelectedOnly}
                className={`rounded-md px-3 py-1.5 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                  !showSelectedOnly
                    ? 'bg-white text-indigo-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                onClick={() => onChangeShowSelectedOnly(false)}
                type="button"
              >
                Toàn bộ kho ({catalogTotalCount})
              </button>
              <button
                aria-pressed={showSelectedOnly}
                className={`rounded-md px-3 py-1.5 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                  showSelectedOnly
                    ? 'bg-white text-indigo-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                onClick={() => onChangeShowSelectedOnly(true)}
                type="button"
              >
                Đã chọn ({selectedCount})
              </button>
            </div>

            {hasActiveFilters && !showSelectedOnly && (
              <Button onClick={onResetFilters} size="sm" type="button" variant="ghost">
                Xóa bộ lọc
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedCount > 0 && (
              <>
                <span className="text-xs text-slate-600">
                  Đã chọn <strong className="text-indigo-700">{selectedCount}</strong> bản sách
                </span>
                {canCreateRequest && (
                  <Button onClick={onCreateFromSelected} size="sm" type="button" variant="primary">
                    Lập đề nghị cho {selectedCount} cuốn đã chọn
                  </Button>
                )}
                <Button onClick={onClearSelection} size="sm" type="button" variant="ghost">
                  Bỏ chọn tất cả
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
