import axios from 'axios'
import { privateClient } from '@/api/client'
import { ApiError } from '@/features/auth/auth.service'
import type { PosBookCopy, PosLookupMode, PosSeriesPickerResponse } from './pos-lookup.type'

export async function getPosSeriesPicker(seriesId: string, mode: PosLookupMode): Promise<PosSeriesPickerResponse> {
  const response = await privateClient.get<PosSeriesPickerResponse>(`/pos/series/${seriesId}/picker`, { params: { mode } })
  return response.data
}

export async function getPosCopyByBarcode(copyBarcode: string): Promise<PosBookCopy> {
  try {
    const response = await privateClient.get<PosBookCopy>(`/book-copies/by-barcode/${encodeURIComponent(copyBarcode)}`)
    return response.data
  } catch (error) {
    if (!axios.isAxiosError(error)) throw error
    const data = error.response?.data as { detail?: string; message?: string; title?: string } | undefined
    throw new ApiError(error.response?.status ?? 0, data?.message ?? data?.detail ?? data?.title ?? error.message)
  }
}
