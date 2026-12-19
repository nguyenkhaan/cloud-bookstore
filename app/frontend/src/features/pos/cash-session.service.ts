import axios from 'axios'
import type { AxiosResponse } from 'axios'
import { privateClient } from '@/api/client'
import type { components } from '@/contract/api-contract'

export type CashSession = components['schemas']['CashSessionDetailResponse']
export type CashSessionSummary = components['schemas']['CashSessionSummaryResponse']
export type CashAdjustment = components['schemas']['CashSessionAdjustmentResponse']
export type CashEntry = components['schemas']['CashSessionEntryResponse']
export type CashSessionStatus = components['schemas']['CashSessionStatus']
export type CashAdjustmentStatus = components['schemas']['CashAdjustmentStatus']
export type OpenCashSessionPayload = components['schemas']['OpenCashSessionRequest']
export type CloseCashSessionPayload = components['schemas']['CloseCashSessionRequest']
export type CashAdjustmentPayload = components['schemas']['CreateCashAdjustmentRequest']
export type CashVarianceDecisionPayload = components['schemas']['CashVarianceApprovalRequest']
export type CashAdjustmentDecisionPayload = components['schemas']['CashAdjustmentDecisionRequest']

export type CashSessionQuery = { status?: CashSessionStatus; page?: number; pageSize?: number }
export type CashAdjustmentQuery = { status?: CashAdjustmentStatus; cashSessionId?: string; page?: number; pageSize?: number }
export type CashEntriesQuery = { direction?: 'IN' | 'OUT'; entryType?: 'PAYMENT' | 'ADJUSTMENT'; page?: number; pageSize?: number }

export class CashSessionApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.name = 'CashSessionApiError'
  }
}

async function requestData<T>(request: Promise<AxiosResponse<T>>): Promise<T> {
  try {
    return (await request).data
  } catch (error) {
    if (axios.isAxiosError<{ message?: string; detail?: string; title?: string }>(error)) {
      throw new CashSessionApiError(error.response?.status ?? 500,
        error.response?.data?.message || error.response?.data?.detail || error.response?.data?.title || 'Không thể xử lý ca két. Vui lòng thử lại.')
    }
    throw error
  }
}

export const cashSessionApiPath = '/api/cash-sessions'
const basePath = cashSessionApiPath.replace(/^\/api/, '')
const sessionPath = (id: string) => `${basePath}/${encodeURIComponent(id)}`

export const getCurrentCashSession = () => requestData(privateClient.get<components['schemas']['CurrentCashSessionResponse']>(basePath + '/current'))
export const getCashSession = (id: string) => requestData(privateClient.get<CashSession>(sessionPath(id)))
export const listCashSessions = (params: CashSessionQuery = {}) => requestData(privateClient.get<components['schemas']['CashSessionListResponse']>(basePath, { params }))
export const openCashSession = (payload: OpenCashSessionPayload) => requestData(privateClient.post<CashSession>(basePath, payload))
export const closeCashSession = (id: string, payload: CloseCashSessionPayload) => requestData(privateClient.post<CashSession>(sessionPath(id) + '/close', payload))
export const getCashSessionEntries = (id: string, params: CashEntriesQuery = {}) => requestData(privateClient.get<components['schemas']['CashSessionEntriesResponse']>(sessionPath(id) + '/entries', { params }))
export const createCashAdjustment = (id: string, payload: CashAdjustmentPayload) => requestData(privateClient.post<CashAdjustment>(sessionPath(id) + '/adjustments', payload))
export const listCashAdjustments = (params: CashAdjustmentQuery = {}) => requestData(privateClient.get<components['schemas']['CashAdjustmentListResponse']>(basePath + '/adjustments', { params }))
export const decideCashAdjustment = (id: string, adjustmentId: string, payload: CashAdjustmentDecisionPayload) => requestData(privateClient.post<CashAdjustment>(sessionPath(id) + `/adjustments/${encodeURIComponent(adjustmentId)}/decision`, payload))
export const decideCashVariance = (id: string, payload: CashVarianceDecisionPayload) => requestData(privateClient.post<CashSession>(sessionPath(id) + '/variance-approval', payload))
