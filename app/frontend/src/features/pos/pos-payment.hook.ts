import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createPayment, generateVietQr, getPayment, getPaymentReconciliations, resolvePaymentReconciliation } from './pos-payment.service'

export const paymentKeys = {
  detail: (id: string) => ['payments', id] as const,
  reconciliations: (status?: string) => ['payment-reconciliations', status ?? 'all'] as const,
}

export function usePaymentDetailQuery(id: string | null, enabled = true) {
  return useQuery({
    queryKey: paymentKeys.detail(id ?? ''),
    queryFn: () => getPayment(id!),
    enabled: Boolean(id) && enabled,
    refetchInterval: (query) => query.state.data?.status === 'PENDING' ? 2000 : false,
    retry: 1,
  })
}

export function useCreatePaymentMutation() {
  const client = useQueryClient()
  return useMutation({ mutationFn: createPayment, onSuccess: (payment) => client.setQueryData(paymentKeys.detail(payment.id), payment) })
}

export function useGenerateVietQrMutation() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, forceRegenerate = false }: { id: string; forceRegenerate?: boolean }) => generateVietQr(id, forceRegenerate),
    onSuccess: (qr) => void client.invalidateQueries({ queryKey: paymentKeys.detail(qr.paymentId) }),
  })
}

export function usePaymentReconciliationsQuery(enabled: boolean) {
  return useQuery({ queryKey: paymentKeys.reconciliations(), queryFn: () => getPaymentReconciliations(), enabled, staleTime: 5000 })
}

export function useResolvePaymentReconciliationMutation() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ eventId, action, reason, targetPaymentId }: { eventId: string; action: 'APPROVE_AND_SETTLE' | 'MARK_RESOLVED' | 'IGNORE'; reason: string; targetPaymentId?: string }) => resolvePaymentReconciliation(eventId, { action, reason, targetPaymentId }),
    onSuccess: () => void client.invalidateQueries({ queryKey: paymentKeys.reconciliations() }),
  })
}
