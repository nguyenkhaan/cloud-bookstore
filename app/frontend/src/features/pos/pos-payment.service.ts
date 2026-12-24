import axios from 'axios'
import type { AxiosError, AxiosResponse } from 'axios'
import { privateClient } from '@/api/client'
import type { components } from '@/contract/api-contract'

export type PaymentDetail = components['schemas']['PaymentDetailResponse']
export type PayOsLinkResponse = components['schemas']['PayOsLinkResponse']
export type CreatePayOsLinkPayload = components['schemas']['CreatePayOsLinkRequest']
export type PaymentReconciliationItem = components['schemas']['PaymentReconciliationItemResponse']
export type PaymentReconciliationPage = components['schemas']['PaymentReconciliationPageResponse']
export type PaymentReconciliationFilter = 'PENDING' | 'RESOLVED' | 'IGNORED' | 'ALL'
export type CreatePaymentPayload = components['schemas']['CreatePaymentRequest']
export type ResolvePaymentReconciliationPayload = components['schemas']['ResolvePaymentReconciliationRequest']

export class PaymentApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'PaymentApiError'
    this.status = status
  }
}

function errorMessage(error: AxiosError<unknown>): string {
  const body = error.response?.data
  if (typeof body === 'object' && body !== null) {
    const record = body as Record<string, unknown>
    for (const key of ['message', 'detail', 'title']) {
      if (typeof record[key] === 'string') return record[key]
    }
  }
  return error.message || 'Không thể xử lý thanh toán.'
}

async function request<T>(callback: () => Promise<AxiosResponse<T>>): Promise<T> {
  try {
    return (await callback()).data
  } catch (error) {
    if (axios.isAxiosError(error)) throw new PaymentApiError(error.response?.status ?? 500, errorMessage(error))
    throw error
  }
}

export const createPayment = (payload: CreatePaymentPayload) => request(() => privateClient.post<PaymentDetail>('/payments', payload))
export const getPayment = (id: string) => request(() => privateClient.get<PaymentDetail>(`/payments/${encodeURIComponent(id)}`))
export const createPayOsLink = (id: string, payload: CreatePayOsLinkPayload) => request(() => privateClient.post<PayOsLinkResponse>(`/payments/${encodeURIComponent(id)}/payos-link`, payload))
export const syncPayOsPayment = (id: string) => request(() => privateClient.post<PaymentDetail>(`/payments/${encodeURIComponent(id)}/payos-sync`))
export const getPaymentReconciliations = (status: PaymentReconciliationFilter, page: number) => request(() => privateClient.get<PaymentReconciliationPage>('/payments/reconciliations', { params: { status, page } }))
export const resolvePaymentReconciliation = (eventId: string, payload: ResolvePaymentReconciliationPayload) => request(() => privateClient.post<PaymentReconciliationItem>(`/payments/reconciliations/${encodeURIComponent(eventId)}/resolve`, payload))

export interface PaymentSummaryItem {
  id: string
  paymentNo: string
  direction: 'IN' | 'OUT'
  paymentType: 'SALE' | 'RENTAL_DEPOSIT' | 'RETURN_CHARGE' | 'DEPOSIT_REFUND' | 'BUYBACK' | 'PAYROLL'
  method: 'CASH' | 'BANK_TRANSFER'
  status: 'PENDING' | 'SUCCEEDED' | 'EXPIRED' | 'CANCELLED'
  amount: number
  cashSessionId: string | null
  saleInvoiceId: string | null
  rentalSlipId: string | null
  returnId: string | null
  stockReceiptId: string | null
  workRecordId: string | null
  bankReference: string | null
  createdBy: string
  createdByName: string | null
  createdAt: string
  paidAt: string | null
  isReversed: boolean
}

export interface PaymentListPage {
  items: PaymentSummaryItem[]
  page: number
  pageSize: number
  totalCount: number
}

export interface PaymentListQuery {
  search?: string
  direction?: 'IN' | 'OUT'
  method?: 'CASH' | 'BANK_TRANSFER'
  status?: 'PENDING' | 'SUCCEEDED' | 'EXPIRED' | 'CANCELLED'
  page?: number
  pageSize?: number
}

export const listPayments = (query: PaymentListQuery = {}) =>
  request(() =>
    privateClient.get<PaymentListPage>('/payments', {
      params: {
        search: query.search?.trim() || undefined,
        direction: query.direction || undefined,
        method: query.method || undefined,
        status: query.status || undefined,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 15,
      },
    }),
  )

export const requestPaymentReversal = (id: string, reason: string) =>
  request(() =>
    privateClient.post<{ id: string; referenceCode: string; status: string }>(
      `/payments/${encodeURIComponent(id)}/reversal-requests`,
      { reason: reason.trim() },
    ),
  )
