import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { cashSessionKeys } from './cash-session.hook'
import { createPayment, createPayOsLink, getPayment, getPaymentReconciliations, resolvePaymentReconciliation } from './pos-payment.service'
import type { CreatePayOsLinkPayload, PaymentDetail, PaymentReconciliationFilter } from './pos-payment.service'

export const paymentKeys = {
  detail: (id: string) => ['payments', id] as const,
  reconciliations: () => ['payment-reconciliations'] as const,
  reconciliationPage: (status: PaymentReconciliationFilter, page: number) => [...paymentKeys.reconciliations(), status, page] as const,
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
  return useMutation({
    mutationFn: createPayment,
    onSuccess: (payment) => {
      client.setQueryData(paymentKeys.detail(payment.id), payment)
      if (payment.method === 'CASH') void client.invalidateQueries({ queryKey: cashSessionKeys.all })
    },
  })
}

export function useCreatePayOsLinkMutation() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...payload }: CreatePayOsLinkPayload & { id: string }) => createPayOsLink(id, payload),
    onSuccess: async (link) => {
      const queryKey = paymentKeys.detail(link.paymentId)
      await client.cancelQueries({ queryKey })
      client.setQueryData<PaymentDetail>(queryKey, (payment) => {
        if (!payment || (payment.status !== 'PENDING' && payment.status !== 'EXPIRED')) return payment
        return { ...payment, status: link.status, payOsOrderCode: link.payOsOrderCode,
          payOsPaymentLinkId: link.payOsPaymentLinkId, checkoutUrl: link.checkoutUrl,
          payOsExpiresAt: link.payOsExpiresAt, isExpired: false }
      })
      void client.invalidateQueries({ queryKey })
    },
  })
}

export function usePaymentReconciliationsQuery(enabled: boolean, status: PaymentReconciliationFilter = 'PENDING', page = 1) {
  return useQuery({ queryKey: paymentKeys.reconciliationPage(status, page), queryFn: () => getPaymentReconciliations(status, page), enabled, staleTime: 5000, refetchInterval: 5000 })
}

export function useResolvePaymentReconciliationMutation() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ eventId, action, reason, targetPaymentId }: { eventId: string; action: 'APPROVE_AND_SETTLE' | 'MARK_RESOLVED' | 'IGNORE'; reason: string; targetPaymentId?: string }) => resolvePaymentReconciliation(eventId, { action, reason, targetPaymentId }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: paymentKeys.reconciliations() })
      void client.invalidateQueries({ queryKey: ['payments'] })
    },
  })
}
