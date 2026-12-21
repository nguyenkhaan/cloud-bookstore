import type { FormEvent } from 'react'
import { Search, Trash2 } from 'lucide-react'
import { Button, Card, SelectBox } from '@/components/common'
import type { SelectOption } from '@/components/common'
import { formatVnd, type DraftReceiptLine } from './stock-receipts.utils'

type StockReceiptCatalogCardProps = {
  canEditDraft: boolean
  editionOptions: SelectOption<string>[]
  effectiveSelectedEditionId: string
  isSearchingEditions?: boolean
  lines: readonly DraftReceiptLine[]
  onAddSelectedEdition: () => void
  onChangeEditionSearch?: (query: string) => void
  onChangeQuickSearch: (value: string) => void
  onChangeSelectedEdition: (editionId: string) => void
  onOpenIsbnModal: () => void
  onOpenSeriesModal: () => void
  onQuickAddSubmit: (event: FormEvent) => void
  onRemoveLine: (lineId: string) => void
  onUpdateLine: (lineId: string, patch: Partial<DraftReceiptLine>) => void
  quickSearch: string
  totalCopies: number
  totalTitles: number
}

export function StockReceiptCatalogCard({
  canEditDraft,
  editionOptions,
  effectiveSelectedEditionId,
  isSearchingEditions = false,
  lines,
  onAddSelectedEdition,
  onChangeEditionSearch,
  onChangeQuickSearch,
  onChangeSelectedEdition,
  onOpenIsbnModal,
  onOpenSeriesModal,
  onQuickAddSubmit,
  onRemoveLine,
  onUpdateLine,
  quickSearch,
  totalCopies,
  totalTitles,
}: StockReceiptCatalogCardProps) {
  return (
    <Card bodyClassName="space-y-5" padding="lg">
      <div>
        <h2 className="text-sm font-bold text-slate-900">Bước 1 - Danh mục nhập từ nhà cung cấp</h2>
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] items-end">
        <SelectBox
          disabled={!canEditDraft}
          isLoading={isSearchingEditions}
          label="Chọn nhanh Ấn bản từ danh mục"
          onChange={onChangeSelectedEdition}
          onSearchChange={onChangeEditionSearch}
          options={editionOptions}
          placeholder="Chọn ấn bản sách..."
          searchPlaceholder="Tìm theo tên đầu sách hoặc ISBN..."
          value={effectiveSelectedEditionId}
        />
        <Button
          disabled={!canEditDraft}
          onClick={onAddSelectedEdition}
          type="button"
          variant="secondary"
        >
          + Thêm ấn bản đã chọn
        </Button>
      </div>

      <form className="flex flex-wrap gap-2" onSubmit={onQuickAddSubmit}>
        <div className="relative min-w-0 flex-1 basis-full sm:basis-60">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            aria-label="Tìm đầu sách hoặc ISBN để thêm vào phiếu"
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-4 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-hidden disabled:opacity-60"
            disabled={!canEditDraft}
            onChange={(e) => onChangeQuickSearch(e.target.value)}
            placeholder="Hoặc quét/nhập tên đầu sách, ISBN để thêm nhanh..."
            type="text"
            value={quickSearch}
          />
        </div>
        <Button disabled={!canEditDraft} type="submit" variant="outline">
          Tìm & Thêm
        </Button>
        <Button
          disabled={!canEditDraft}
          onClick={onOpenIsbnModal}
          type="button"
          variant="secondary"
        >
          Tra cứu ISBN / Google Books
        </Button>
      </form>

      <div className="space-y-1.5">
        <Button
          disabled={!canEditDraft}
          onClick={onOpenSeriesModal}
          type="button"
          variant="outline"
        >
          + Nhập theo Trọn bộ (Boxset / Series)
        </Button>
        <p className="text-[11px] font-semibold text-indigo-700">
          Chọn bộ sách và khoảng tập muốn nhập để thêm nhanh các ấn bản thuộc bộ đó
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 text-slate-600 font-semibold">
            <tr>
              <th className="px-4 py-3 text-left" scope="col">Đầu sách - Tập</th>
              <th className="px-3 py-3 text-left" scope="col">ISBN-13 / Năm tái bản / Khổ sách</th>
              <th className="px-3 py-3 text-left" scope="col">% Chiết khấu NCC</th>
              <th className="px-3 py-3 text-left" scope="col">Số lượng nhập</th>
              <th className="px-3 py-3 text-left" scope="col">Giá vốn</th>
              <th className="px-3 py-3 text-left" scope="col">Giá bìa niêm yết</th>
              <th className="px-2 py-3 text-center" scope="col">
                <span className="sr-only">Xóa</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.length === 0 ? (
              <tr>
                <td className="px-4 py-8 text-center text-slate-400" colSpan={7}>
                  Chưa có dòng sách nào trong phiếu. Hãy chọn ấn bản, tìm theo ISBN hoặc dùng &ldquo;Nhập theo Trọn bộ&rdquo; ở trên.
                </td>
              </tr>
            ) : (
              lines.map((line) => (
                <tr className="hover:bg-slate-50/60" key={line.id}>
                  <td className="px-4 py-3.5 font-bold text-slate-900 align-top">
                    {line.titleName}
                  </td>
                  <td className="px-3 py-3.5 text-slate-500 align-top space-y-0.5">
                    <span className="block font-mono text-[11px] text-slate-700">ISBN {line.isbn}</span>
                    <span className="block text-[11px]">{line.editionInfo}</span>
                    <span className="block text-[11px]">{line.formatInfo}</span>
                  </td>
                  <td className="px-3 py-3.5 text-slate-700 font-medium align-top">
                    {line.discountPct.toFixed(2)}%
                  </td>
                  <td className="px-3 py-3.5 align-top">
                    <input
                      aria-label={`Số lượng nhập ${line.titleName}`}
                      className="w-18 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-hidden disabled:bg-slate-100 disabled:text-slate-500"
                      disabled={!canEditDraft}
                      min={1}
                      onChange={(e) =>
                        onUpdateLine(line.id, { quantity: Math.max(1, Number(e.target.value) || 1) })
                      }
                      type="number"
                      value={line.quantity}
                    />
                  </td>
                  <td className="px-3 py-3.5 align-top">
                    <input
                      aria-label={`Giá vốn ${line.titleName}`}
                      className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-hidden disabled:bg-slate-100 disabled:text-slate-500"
                      disabled={!canEditDraft}
                      min={0}
                      onChange={(e) =>
                        onUpdateLine(line.id, { unitCost: Math.max(0, Number(e.target.value) || 0) })
                      }
                      placeholder="Nhập giá vốn"
                      step={1000}
                      type="number"
                      value={line.unitCost > 0 ? line.unitCost : ''}
                    />
                  </td>
                  <td className="px-3 py-3.5 text-slate-700 font-medium align-top">
                    {line.coverPrice > 0 ? formatVnd(line.coverPrice) : '—'}
                  </td>
                  <td className="px-2 py-3.5 text-center align-top">
                    <button
                      aria-label={`Xóa dòng ${line.titleName}`}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                      disabled={!canEditDraft}
                      onClick={() => onRemoveLine(line.id)}
                      type="button"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900">
        Tổng cộng <strong>{totalCopies} bản sách</strong> trên{' '}
        <strong>{totalTitles} đầu sách</strong> — mỗi bản vật lý sẽ được cấp một mã CopyBarcode duy nhất khi xác nhận nhập kho.
      </div>
    </Card>
  )
}
