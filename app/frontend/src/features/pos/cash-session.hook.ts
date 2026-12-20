import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  closeCashSession, createCashAdjustment, decideCashAdjustment, decideCashVariance,
  getCashSession, getCashSessionEntries, getCurrentCashSession, listCashAdjustments, listCashSessions, openCashSession,
} from './cash-session.service'
import type {
  CashAdjustmentDecisionPayload, CashAdjustmentPayload, CashAdjustmentQuery, CashEntriesQuery,
  CashSessionQuery, CashVarianceDecisionPayload, CloseCashSessionPayload, OpenCashSessionPayload,
} from './cash-session.service'

const cashSessionRoot = ['cash-sessions'] as const

export const cashSessionKeys = {
  all: cashSessionRoot,
  current: () => [...cashSessionRoot, 'current'] as const,
  detail: (id: string | null) => [...cashSessionRoot, 'detail', id] as const,
  entries: (id: string | null, query: CashEntriesQuery) => [...cashSessionRoot, 'entries', id, query] as const,
  list: (query: CashSessionQuery) => [...cashSessionRoot, 'list', query] as const,
  adjustments: (query: CashAdjustmentQuery) => [...cashSessionRoot, 'adjustments', query] as const,
}

export function useCurrentCashSessionQuery(enabled = true) {
  return useQuery({ queryKey: cashSessionKeys.current(), queryFn: getCurrentCashSession, enabled, refetchInterval: 15_000 })
}
export function useCashSessionQuery(id: string | null) {
  return useQuery({ queryKey: cashSessionKeys.detail(id), queryFn: () => getCashSession(id!), enabled: Boolean(id) })
}
export function useCashSessionsQuery(query: CashSessionQuery = {}, enabled = true) {
  return useQuery({ queryKey: cashSessionKeys.list(query), queryFn: () => listCashSessions(query), enabled })
}
export function useCashSessionEntriesQuery(id: string | null, query: CashEntriesQuery = {}) {
  return useQuery({ queryKey: cashSessionKeys.entries(id, query), queryFn: () => getCashSessionEntries(id!, query), enabled: Boolean(id), refetchInterval: 15_000 })
}
export function useCashAdjustmentsQuery(query: CashAdjustmentQuery = {}, enabled = true) {
  return useQuery({ queryKey: cashSessionKeys.adjustments(query), queryFn: () => listCashAdjustments(query), enabled, refetchInterval: 15_000 })
}

function useCashInvalidation() {
  const client = useQueryClient()
  return async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: cashSessionKeys.all }),
      client.invalidateQueries({ queryKey: ['approvals'] }),
      client.invalidateQueries({ queryKey: ['reports'] }),
      client.invalidateQueries({ queryKey: ['audit'] }),
      client.invalidateQueries({ queryKey: ['hr-payroll'] }),
    ])
  }
}
export function useOpenCashSessionMutation() {
  const onSuccess = useCashInvalidation()
  return useMutation({ mutationFn: (payload: OpenCashSessionPayload) => openCashSession(payload), onSuccess })
}
export function useCloseCashSessionMutation() {
  const onSuccess = useCashInvalidation()
  return useMutation({ mutationFn: ({ id, payload }: { id: string; payload: CloseCashSessionPayload }) => closeCashSession(id, payload), onSuccess })
}
export function useCreateCashAdjustmentMutation() {
  const onSuccess = useCashInvalidation()
  return useMutation({ mutationFn: ({ id, payload }: { id: string; payload: CashAdjustmentPayload }) => createCashAdjustment(id, payload), onSuccess })
}
export function useCashVarianceDecisionMutation() {
  const onSuccess = useCashInvalidation()
  return useMutation({ mutationFn: ({ id, payload }: { id: string; payload: CashVarianceDecisionPayload }) => decideCashVariance(id, payload), onSuccess })
}
export function useCashAdjustmentDecisionMutation() {
  const onSuccess = useCashInvalidation()
  return useMutation({ mutationFn: ({ id, adjustmentId, payload }: { id: string; adjustmentId: string; payload: CashAdjustmentDecisionPayload }) => decideCashAdjustment(id, adjustmentId, payload), onSuccess })
}
