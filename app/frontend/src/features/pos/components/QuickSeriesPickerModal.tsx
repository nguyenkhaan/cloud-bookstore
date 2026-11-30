import { useEffect, useState } from 'react'
import { Check, Search, X } from 'lucide-react'
import { Button, TextField } from '@/components/common'
import { useBookSeriesListQuery } from '@/features/bookseries/bookseries.hook'
import { usePosSeriesPickerQuery } from '../pos-lookup.hook'
import type { PosLookupMode } from '../pos-lookup.type'
import type { QuickSeriesFixture } from '../pos-transaction.type'
import { formatVnd } from '../pos-transaction.utils'

interface QuickSeriesPickerModalProps {
  open: boolean
  mode?: PosLookupMode
  onClose: () => void
  onApply: (fixture: QuickSeriesFixture) => void
}

export function QuickSeriesPickerModal({ open, mode = 'sale', onClose, onApply }: QuickSeriesPickerModalProps) {
  const [selectedVolumes, setSelectedVolumes] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [seriesId, setSeriesId] = useState<string>()
  const [agreedPrice, setAgreedPrice] = useState(0)
  const seriesQuery = useBookSeriesListQuery({ name: query, isActive: true, pageSize: 30 }, open && !seriesId)
  const pickerQuery = usePosSeriesPickerQuery(seriesId, mode, open)

  useEffect(() => {
    if (!open) return undefined
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose, open])

  if (!open) return null

  const series = seriesQuery.data?.items.find((item) => item.id === seriesId)
  const volumes = pickerQuery.data?.titles ?? []
  const toggleVolume = (volume: string) => setSelectedVolumes((current) => current.includes(volume) ? current.filter((item) => item !== volume) : [...current, volume])
  const result: QuickSeriesFixture = {
    seriesName: pickerQuery.data?.seriesName ?? '', publisher: volumes.flatMap((title) => title.editions).find((edition) => edition.publisher)?.publisher ?? '',
    totalVolumes: volumes.length, selectedVolumes, missingVolumes: [], grade: 'A', proposedPricePerVolume: agreedPrice,
    agreedPricePerVolume: agreedPrice, expectedSalePricePerVolume: volumes.flatMap((title) => title.editions).flatMap((edition) => edition.availableCopies)[0]?.sellingPrice ?? 0,
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/45 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="my-auto flex max-h-[calc(100vh-2rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="quick-series-title">
        <div className="border-b border-slate-200 p-5"><div className="flex items-start justify-between gap-4"><div><h2 id="quick-series-title" className="text-xl font-bold text-slate-900">Bộ chọn nhanh theo bộ truyện</h2></div><button type="button" aria-label="Đóng bộ chọn nhanh" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600" onClick={onClose}><X aria-hidden="true" className="size-5" /></button></div></div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5"><div className="space-y-4"><TextField label="Tìm bộ truyện" placeholder="Tên bộ truyện…" value={query} onChange={(event) => { setQuery(event.target.value); setSeriesId(undefined); setSelectedVolumes([]) }} variant="outlined" suffix={<Search aria-hidden="true" className="size-4 text-slate-400" />} />{!seriesId && (seriesQuery.isPending ? <p role="status">Đang tải bộ truyện…</p> : seriesQuery.isError ? <p role="alert">Không tải được danh sách bộ truyện.</p> : <div className="flex flex-wrap gap-2">{seriesQuery.data?.items.map((item) => <button key={item.id} type="button" className="rounded-lg border px-3 py-2 text-sm hover:border-indigo-500" onClick={() => { setSeriesId(item.id); setSelectedVolumes([]) }}>{item.name}</button>)}</div>)}{seriesId && <><div className="flex items-center justify-between"><div className="text-sm font-semibold text-slate-900">Bộ: {pickerQuery.data?.seriesName ?? series?.name}</div><Button type="button" size="xs" variant="outline" onClick={() => setSeriesId(undefined)}>Đổi bộ</Button></div>{pickerQuery.isPending ? <p role="status">Đang tải tập và bản sách…</p> : pickerQuery.isError ? <p role="alert">Không tải được dữ liệu bộ truyện.</p> : <><div className="flex flex-wrap gap-2">{volumes.map((title) => { const volume = title.volumeLabel ?? title.titleName; const copies = title.editions.flatMap((edition) => edition.availableCopies); const unavailable = mode === 'sale' && copies.length === 0; const selected = selectedVolumes.includes(volume); return <button key={title.titleId} type="button" disabled={unavailable} aria-pressed={selected} title={unavailable ? 'Không có bản sách sẵn bán có CopyBarcode' : undefined} className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${unavailable ? 'cursor-not-allowed border-slate-100 bg-slate-50 text-slate-300' : selected ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300'}`} onClick={() => toggleVolume(volume)}>{volume}{mode === 'sale' && <span>{copies.length} bản</span>}{selected && <Check aria-hidden="true" className="size-3.5" />}</button> })}</div><div className="grid gap-4 rounded-2xl bg-slate-50 p-4 sm:grid-cols-2"><div className="text-xs text-slate-600">Đã chọn {selectedVolumes.length} tập · {mode === 'sale' ? 'Chỉ hiển thị tập có bản vật lý sẵn bán.' : 'Thu mua vẫn chọn theo đầu sách/ấn bản.'}</div><TextField label="Giá thỏa thuận / tập" type="number" value={String(agreedPrice)} onChange={(event) => setAgreedPrice(Number(event.target.value) || 0)} variant="outlined" /></div></>}</>}</div></div>
        <div className="flex flex-col-reverse items-stretch justify-between gap-3 border-t border-slate-200 p-5 sm:flex-row sm:items-center"><div className="text-sm text-slate-600">Đã chọn: <strong>{selectedVolumes.length} tập</strong> · Draft chi trả: <strong className="text-lg text-indigo-600">{formatVnd(selectedVolumes.length * agreedPrice)}</strong></div><div className="flex gap-2"><Button type="button" variant="secondary" onClick={onClose}>Hủy bỏ</Button><Button type="button" disabled={selectedVolumes.length === 0} onClick={() => { onApply(result); onClose() }}>Áp dụng draft preview →</Button></div></div>
      </div>
    </div>
  )
}
