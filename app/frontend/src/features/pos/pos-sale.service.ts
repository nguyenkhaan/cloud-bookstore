import axios from 'axios'
import type { AxiosError, AxiosResponse } from 'axios'
import { privateClient } from '@/api/client'
import type { components } from '@/contract/api-contract'

export type SaleInvoiceDetail = components['schemas']['SaleInvoiceDetailResponse']
export type SaleInvoiceLine = components['schemas']['SaleInvoiceLineResponse']
export type SaleCustomerSummary = components['schemas']['SaleCustomerSummaryResponse']
export type SalePaymentSummary = components['schemas']['SalePaymentSummaryResponse']
export type SaleQuote = components['schemas']['SaleQuoteResponse']
export type SaleQuoteLine = components['schemas']['SaleQuoteLineResponse']
export type SaleInvoiceStatus = components['schemas']['SaleInvoiceStatus']
export type MembershipTierName = components['schemas']['MembershipTierName']
export type CreateSalePayload = components['schemas']['CreateSaleRequest']
export type QuoteSalePayload = {
  customerId?: string | null
  applyToDraft?: boolean
}
export type CompleteSalePayload = components['schemas']['CompleteSaleRequest']

export class PosSaleApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'PosSaleApiError'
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
    if (typeof body.errors === 'object' && body.errors !== null) {
      const first = Object.values(body.errors).flat().find((item): item is string => typeof item === 'string')
      if (first) return first
    }
  }
  return error.message || 'Thao tác bán hàng thất bại.'
}

async function requestData<T>(request: () => Promise<AxiosResponse<T>>): Promise<T> {
  try {
    const response = await request()
    return response.data
  } catch (error) {
    if (axios.isAxiosError(error)) {
      throw new PosSaleApiError(error.response?.status ?? 500, extractMessage(error))
    }
    throw error
  }
}

export function createSale(payload: CreateSalePayload = {}): Promise<SaleInvoiceDetail> {
  return requestData(() => privateClient.post<SaleInvoiceDetail>('/sales', payload))
}

export function getSaleById(id: string): Promise<SaleInvoiceDetail> {
  return requestData(() => privateClient.get<SaleInvoiceDetail>(`/sales/${encodeURIComponent(id)}`))
}

export function updateSaleCustomer(id: string, customerId: string | null): Promise<SaleInvoiceDetail> {
  return requestData(() =>
    privateClient.patch<SaleInvoiceDetail>(`/sales/${encodeURIComponent(id)}`, { customerId }),
  )
}

export function addSaleLine(id: string, copyBarcode: string): Promise<SaleInvoiceDetail> {
  return requestData(() =>
    privateClient.post<SaleInvoiceDetail>(`/sales/${encodeURIComponent(id)}/lines`, { copyBarcode }),
  )
}

export function removeSaleLine(id: string, lineId: string): Promise<SaleInvoiceDetail> {
  return requestData(() =>
    privateClient.delete<SaleInvoiceDetail>(
      `/sales/${encodeURIComponent(id)}/lines/${encodeURIComponent(lineId)}`,
    ),
  )
}

export function cancelSale(id: string, reason?: string): Promise<SaleInvoiceDetail> {
  return requestData(() =>
    privateClient.post<SaleInvoiceDetail>(`/sales/${encodeURIComponent(id)}/cancel`, {
      reason: reason?.trim() || null,
    }),
  )
}

export function quoteSale(id: string, payload: QuoteSalePayload = {}): Promise<SaleQuote> {
  return requestData(() =>
    privateClient.post<SaleQuote>(`/sales/${encodeURIComponent(id)}/quote`, {
      customerId: payload.customerId ?? null,
      applyToDraft: payload.applyToDraft ?? false,
    }),
  )
}

export function completeSale(id: string, payload: CompleteSalePayload): Promise<SaleInvoiceDetail> {
  return requestData(() =>
    privateClient.post<SaleInvoiceDetail>(`/sales/${encodeURIComponent(id)}/complete`, payload),
  )
}

export interface SaleInvoiceSummaryItem {
  id: string
  invoiceNo: string
  status: SaleInvoiceStatus
  customerId: string | null
  customerName: string | null
  customerPhone: string | null
  lineCount: number
  subtotal: number
  discountTotal: number
  totalPayable: number
  createdBy: string
  createdByName: string | null
  createdAt: string
  paidAt: string | null
  hasReversedLines: boolean
  isWithinReversalWindow: boolean
}

export interface SaleInvoiceListPage {
  items: SaleInvoiceSummaryItem[]
  page: number
  pageSize: number
  totalCount: number
}

export interface SaleInvoiceListQuery {
  search?: string
  status?: SaleInvoiceStatus
  page?: number
  pageSize?: number
}

export interface RequestSaleReversalPayload {
  reason: string
  refundMethod: 'CASH' | 'BANK_TRANSFER'
}

export function listSales(query: SaleInvoiceListQuery = {}): Promise<SaleInvoiceListPage> {
  return requestData(() =>
    privateClient.get<SaleInvoiceListPage>('/sales', {
      params: {
        search: query.search?.trim() || undefined,
        status: query.status || undefined,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 20,
      },
    }),
  )
}

export function requestSaleReversal(id: string, payload: RequestSaleReversalPayload): Promise<{ id: string; referenceCode: string; status: string }> {
  return requestData(() =>
    privateClient.post<{ id: string; referenceCode: string; status: string }>(
      `/sales/${encodeURIComponent(id)}/reversal-requests`,
      payload,
    ),
  )
}
