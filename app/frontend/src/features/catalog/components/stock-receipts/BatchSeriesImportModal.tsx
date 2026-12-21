import { useState } from 'react'
import type { FormEvent } from 'react'
import { Button, SelectBox, TextField } from '@/components/common'
import type { SelectOption } from '@/components/common'
import { CatalogDialog } from '../CatalogDialog'

export type BatchSeriesImportParams = {
  seriesId: string
  fromVol: number
  toVol: number
  quantityEach: number
  unitCost: number
}

type BatchSeriesImportModalProps = {
  isSearchingSeries?: boolean
  onChangeSeriesSearch?: (query: string) => void
  onClose: () => void
  onSubmit: (params: BatchSeriesImportParams) => boolean
  seriesOptions: SelectOption<string>[]
}

export function BatchSeriesImportModal({
  isSearchingSeries = false,
  onChangeSeriesSearch,
  onClose,
  onSubmit,
  seriesOptions,
}: BatchSeriesImportModalProps) {
  const [seriesId, setSeriesId] = useState(() => seriesOptions[0]?.value ?? '')
  const [fromVol, setFromVol] = useState('1')
  const [toVol, setToVol] = useState('5')
  const [quantityEach, setQuantityEach] = useState('5')
  const [unitCost, setUnitCost] = useState('')

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    const parsedFrom = Math.max(1, Number(fromVol) || 1)
    const parsedTo = Math.max(parsedFrom, Number(toVol) || parsedFrom)
    const parsedQty = Math.max(1, Number(quantityEach) || 1)
    const parsedCost = Math.max(0, Number(unitCost) || 0)

    const added = onSubmit({
      seriesId,
      fromVol: parsedFrom,
      toVol: parsedTo,
      quantityEach: parsedQty,
      unitCost: parsedCost,
    })
    if (added) onClose()
  }

  return (
    <CatalogDialog
      onClose={onClose}
      title="Nhập kho theo Trọn bộ (Boxset / Series)"
    >
      <form className="space-y-4" onSubmit={handleSubmit}>
        <SelectBox
          isLoading={isSearchingSeries}
          label="Chọn Bộ sách *"
          onChange={setSeriesId}
          onSearchChange={onChangeSeriesSearch}
          options={seriesOptions}
          placeholder="Chọn bộ sách..."
          searchPlaceholder="Tìm tên bộ sách..."
          value={seriesId}
        />
        <div className="grid grid-cols-3 gap-3">
          <TextField
            label="Từ tập *"
            min={1}
            onChange={(e) => setFromVol(e.target.value)}
            required
            type="number"
            value={fromVol}
          />
          <TextField
            label="Đến tập *"
            min={1}
            onChange={(e) => setToVol(e.target.value)}
            required
            type="number"
            value={toVol}
          />
          <TextField
            label="Số bản / tập *"
            min={1}
            onChange={(e) => setQuantityEach(e.target.value)}
            required
            type="number"
            value={quantityEach}
          />
        </div>
        <TextField
          label="Giá vốn / cuốn (VNĐ)"
          min={0}
          onChange={(e) => setUnitCost(e.target.value)}
          placeholder="Nhập giá vốn thực tế..."
          required
          type="number"
          value={unitCost}
        />
        <p className="text-xs text-slate-500">
          Hệ thống chỉ lấy các ấn bản thuộc bộ sách đã chọn trong khoảng tập tương ứng; ấn bản đã có sẵn trong phiếu sẽ được cộng dồn số lượng.
        </p>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button onClick={onClose} type="button" variant="ghost">
            Hủy
          </Button>
          <Button type="submit" variant="primary">
            Thêm các tập vào phiếu
          </Button>
        </div>
      </form>
    </CatalogDialog>
  )
}
