import axios from 'axios'
import type { AxiosError, AxiosResponse } from 'axios'
import { privateClient } from '@/api/client'
import type {
  AddRentalLinePayload,
  CancelRentalPayload,
  CompleteRentalPayload,
  CreateRentalPayload,
  ExtendRentalPayload,
  PagedRentals,
  RentalDetail,
  RentalListFilters,
  ReturnQuote,
  ReturnQuotePayload,
  ReturnSettlement,
  SettleReturnPayload,
} from './pos-rental.type'

export class RentalApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'RentalApiError'
    this.status = status
  }
}

function extractMessage(error: AxiosError<unknown>): string {
  const data = error.response?.data
  if (typeof data === 'object' && data !== null) {
    const body = data as Record<string, unknown>
    if (typeof body.message === 'string' && body.message.trim()) return body.message
    if (typeof body.detail === 'string' && body.detail.trim()) return body.detail
    if (typeof body.title === 'string' && body.title.trim()) return body.title
  }
  return error.message || 'Thao tác phiếu thuê thất bại.'
}

async function requestData<T>(request: () => Promise<AxiosResponse<T>>): Promise<T> {
  try {
    const response = await request()
    return response.data
  } catch (error) {
    if (axios.isAxiosError(error)) {
      throw new RentalApiError(error.response?.status ?? 500, extractMessage(error))
    }
    throw error
  }
}

export function listRentals(filters: RentalListFilters = {}): Promise<PagedRentals> {
  const params: Record<string, string | number | boolean> = {}
  if (filters.search?.trim()) params.Search = filters.search.trim()
  if (filters.status) params.Status = filters.status
  if (filters.customerId) params.CustomerId = filters.customerId
  if (typeof filters.overdueOnly === 'boolean') params.OverdueOnly = filters.overdueOnly
  if (filters.page) params.Page = filters.page
  if (filters.pageSize) params.PageSize = filters.pageSize

  return requestData(() => privateClient.get<PagedRentals>('/rentals', { params }))
}

export function getRentalDetail(id: string, previewDays?: number): Promise<RentalDetail> {
  const params = previewDays && previewDays > 0 ? { previewDays } : undefined
  return requestData(() =>
    privateClient.get<RentalDetail>(`/rentals/${encodeURIComponent(id)}`, { params }),
  )
}

export function createRentalDraft(payload: CreateRentalPayload): Promise<RentalDetail> {
  return requestData(() => privateClient.post<RentalDetail>('/rentals', payload))
}

export function addRentalLine(slipId: string, payload: AddRentalLinePayload): Promise<RentalDetail> {
  return requestData(() =>
    privateClient.post<RentalDetail>(`/rentals/${encodeURIComponent(slipId)}/lines`, payload),
  )
}

export function removeRentalLine(slipId: string, lineId: string): Promise<RentalDetail> {
  return requestData(() =>
    privateClient.delete<RentalDetail>(
      `/rentals/${encodeURIComponent(slipId)}/lines/${encodeURIComponent(lineId)}`,
    ),
  )
}

export function cancelRentalDraft(
  slipId: string,
  payload?: CancelRentalPayload,
): Promise<RentalDetail> {
  return requestData(() =>
    privateClient.post<RentalDetail>(`/rentals/${encodeURIComponent(slipId)}/cancel`, payload ?? {}),
  )
}

export function completeRental(
  slipId: string,
  payload: CompleteRentalPayload,
): Promise<RentalDetail> {
  return requestData(() =>
    privateClient.post<RentalDetail>(`/rentals/${encodeURIComponent(slipId)}/complete`, payload),
  )
}

export function extendRental(
  slipId: string,
  payload: ExtendRentalPayload,
): Promise<RentalDetail> {
  return requestData(() =>
    privateClient.post<RentalDetail>(`/rentals/${encodeURIComponent(slipId)}/extensions`, payload),
  )
}

export function quoteRentalReturn(
  slipId: string,
  payload: ReturnQuotePayload,
): Promise<ReturnQuote> {
  return requestData(() =>
    privateClient.post<ReturnQuote>(
      `/rentals/${encodeURIComponent(slipId)}/return-quotes`,
      payload,
    ),
  )
}

export function settleRentalReturn(
  slipId: string,
  payload: SettleReturnPayload,
): Promise<ReturnSettlement> {
  return requestData(() =>
    privateClient.post<ReturnSettlement>(
      `/rentals/${encodeURIComponent(slipId)}/returns`,
      payload,
    ),
  )
}
