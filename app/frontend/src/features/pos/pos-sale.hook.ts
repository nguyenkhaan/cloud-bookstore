import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { listCustomers } from '@/features/customers/customers.service'
import { cashSessionKeys } from './cash-session.hook'
import {
  addSaleLine,
  cancelSale,
  completeSale,
  createSale,
  getSaleById,
  listSales,
  quoteSale,
  removeSaleLine,
  requestSaleReversal,
  updateSaleCustomer,
  type CompleteSalePayload,
  type CreateSalePayload,
  type QuoteSalePayload,
  type RequestSaleReversalPayload,
  type SaleInvoiceDetail,
  type SaleInvoiceListQuery,
} from './pos-sale.service'

export const posSaleKeys = {
  all: ['pos-sales'] as const,
  list: (query: SaleInvoiceListQuery) => ['pos-sales', 'list', query] as const,
  detail: (id: string) => ['pos-sales', 'detail', id] as const,
  customers: (search: string) => ['pos-sales', 'customers', search] as const,
}

export function useSalesListQuery(query: SaleInvoiceListQuery, enabled: boolean) {
  return useQuery({
    queryKey: posSaleKeys.list(query),
    queryFn: () => listSales(query),
    enabled,
    placeholderData: (previous) => previous,
  })
}

export function useRequestSaleReversalMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: RequestSaleReversalPayload }) =>
      requestSaleReversal(id, payload),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: posSaleKeys.all })
      void queryClient.invalidateQueries({ queryKey: posSaleKeys.detail(variables.id) })
      void queryClient.invalidateQueries({ queryKey: ['approvals'] })
    },
  })
}

export function useSaleDetailQuery(invoiceId: string | null) {
  return useQuery({
    queryKey: posSaleKeys.detail(invoiceId ?? ''),
    queryFn: () => getSaleById(invoiceId!),
    enabled: Boolean(invoiceId),
    retry: false,
  })
}

export function usePosCustomerSearchQuery(search: string, enabled: boolean) {
  const trimmed = search.trim()
  return useQuery({
    queryKey: posSaleKeys.customers(trimmed),
    queryFn: () => listCustomers({ search: trimmed || undefined, page: 1, pageSize: 8 }),
    enabled,
    staleTime: 30_000,
  })
}

export function useCreateSaleMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: CreateSalePayload = {}) => createSale(payload),
    onSuccess: (invoice) => {
      queryClient.setQueryData<SaleInvoiceDetail>(posSaleKeys.detail(invoice.id), invoice)
    },
  })
}

export function useUpdateSaleCustomerMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, customerId }: { id: string; customerId: string | null }) =>
      updateSaleCustomer(id, customerId),
    onSuccess: (invoice) => {
      queryClient.setQueryData<SaleInvoiceDetail>(posSaleKeys.detail(invoice.id), invoice)
    },
  })
}

export function useAddSaleLineMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, copyBarcode }: { id: string; copyBarcode: string }) =>
      addSaleLine(id, copyBarcode),
    onSuccess: (invoice) => {
      queryClient.setQueryData<SaleInvoiceDetail>(posSaleKeys.detail(invoice.id), invoice)
    },
  })
}

export function useRemoveSaleLineMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, lineId }: { id: string; lineId: string }) => removeSaleLine(id, lineId),
    onSuccess: (invoice) => {
      queryClient.setQueryData<SaleInvoiceDetail>(posSaleKeys.detail(invoice.id), invoice)
    },
  })
}

export function useCancelSaleMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => cancelSale(id, reason),
    onSuccess: (invoice) => {
      queryClient.setQueryData<SaleInvoiceDetail>(posSaleKeys.detail(invoice.id), invoice)
    },
  })
}

export function useQuoteSaleMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload?: QuoteSalePayload }) => quoteSale(id, payload),
    onSuccess: (quote) => {
      if (quote.appliedToDraft) {
        void queryClient.invalidateQueries({ queryKey: posSaleKeys.detail(quote.invoiceId) })
      }
    },
  })
}

export function useCompleteSaleMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: CompleteSalePayload }) =>
      completeSale(id, payload),
    onSuccess: (invoice) => {
      queryClient.setQueryData<SaleInvoiceDetail>(posSaleKeys.detail(invoice.id), invoice)
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      void queryClient.invalidateQueries({ queryKey: ['book-copies'] })
      void queryClient.invalidateQueries({ queryKey: ['audit'] })
      void queryClient.invalidateQueries({ queryKey: ['reports'] })
      void queryClient.invalidateQueries({ queryKey: cashSessionKeys.all })
    },
  })
}
