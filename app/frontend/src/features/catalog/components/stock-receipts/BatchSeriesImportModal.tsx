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
  onSubmit: (params: BatchSeriesImportParams) => Promise<boolean> | boolean
  seriesOptions: SelectOption<string>[]
}

export function BatchSeriesImportModal({
  isSearchingSeries = false,
  onChangeSeriesSearch,
  onClose,
  onSubmit,
  seriesOptions,
}: BatchSeriesImportModalProps) {
  const [seriesId, setSeriesId] = useState('')
  const [fromVol, setFromVol] = useState('1')
  const [toVol, setToVol] = useState('')
  const [quantityEach, setQuantityEach] = useState('')
  const [unitCost, setUnitCost] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const effectiveSeriesId = seriesId || (seriesOptions[0]?.value ?? '')

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (isSubmitting) return
    const parsedFrom = Math.max(1, Math.trunc(Number(fromVol) || 1))
    const parsedTo = Math.max(parsedFrom, Math.trunc(Number(toVol) || parsedFrom))
    const parsedQty = Math.max(1, Math.trunc(Number(quantityEach) || 1))
    const parsedCost = Math.max(0, Math.trunc(Number(unitCost) || 0))

    setIsSubmitting(true)
    try {
      const added = await onSubmit({
        seriesId: effectiveSeriesId,
        fromVol: parsedFrom,
        toVol: parsedTo,
        quantityEach: parsedQty,
        unitCost: parsedCost,
      })
      if (added) onClose()
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <CatalogDialog
      onClose={onClose}
      title="Nhập theo bộ sách"
    >
      <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
        <SelectBox
          isLoading={isSearchingSeries}
          label="Chọn Bộ sách *"
          onChange={setSeriesId}
          onSearchChange={onChangeSeriesSearch}
          options={seriesOptions}
          placeholder="Chọn bộ sách..."
          searchPlaceholder="Tìm tên bộ sách..."
          value={effectiveSeriesId}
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
          Ấn bản đã có trong phiếu được cộng dồn số lượng.
        </p>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button onClick={onClose} type="button" variant="ghost">
            Hủy
          </Button>
          <Button disabled={isSubmitting} loading={isSubmitting} type="submit" variant="primary">
            {isSubmitting ? 'Đang thêm...' : 'Thêm các tập vào phiếu'}
          </Button>
        </div>
      </form>
    </CatalogDialog>
  )
}
