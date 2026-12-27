import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  addRentalLine,
  cancelRentalDraft,
  completeRental,
  createRentalDraft,
  extendRental,
  getRentalDetail,
  listRentals,
  quoteRentalReturn,
  removeRentalLine,
  settleRentalReturn,
} from './pos-rental.service'
import type {
  AddRentalLinePayload,
  CancelRentalPayload,
  CompleteRentalPayload,
  CreateRentalPayload,
  ExtendRentalPayload,
  RentalListFilters,
  ReturnQuotePayload,
  SettleReturnPayload,
} from './pos-rental.type'

export const rentalQueryKeys = {
  all: ['rentals'] as const,
  list: (filters: RentalListFilters) => ['rentals', 'list', filters] as const,
  detail: (id: string | null, previewDays?: number) =>
    ['rentals', 'detail', id, previewDays ?? null] as const,
}

export function useRentalsQuery(filters: RentalListFilters, enabled = true) {
  return useQuery({
    queryKey: rentalQueryKeys.list(filters),
    queryFn: () => listRentals(filters),
    enabled,
  })
}

export function useRentalDetailQuery(id: string | null, previewDays?: number, enabled = true) {
  return useQuery({
    queryKey: rentalQueryKeys.detail(id, previewDays),
    queryFn: () => getRentalDetail(id!, previewDays),
    enabled: enabled && Boolean(id),
    // Keep the same slip on screen while a new day count is previewed (spec A1.8); never show another slip.
    placeholderData: (previous) => (previous?.id === id ? previous : undefined),
  })
}

export function useCreateRentalMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: CreateRentalPayload) => createRentalDraft(payload),
    onSuccess: (detail) => {
      queryClient.setQueryData(rentalQueryKeys.detail(detail.id), detail)
      void queryClient.invalidateQueries({ queryKey: rentalQueryKeys.all })
    },
  })
}

export function useAddRentalLineMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ slipId, payload }: { slipId: string; payload: AddRentalLinePayload }) =>
      addRentalLine(slipId, payload),
    onSuccess: (detail) => {
      queryClient.setQueryData(rentalQueryKeys.detail(detail.id), detail)
      void queryClient.invalidateQueries({ queryKey: rentalQueryKeys.all })
    },
  })
}

export function useRemoveRentalLineMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ slipId, lineId }: { slipId: string; lineId: string }) =>
      removeRentalLine(slipId, lineId),
    onSuccess: (detail) => {
      queryClient.setQueryData(rentalQueryKeys.detail(detail.id), detail)
      void queryClient.invalidateQueries({ queryKey: rentalQueryKeys.all })
    },
  })
}

export function useCancelRentalMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ slipId, payload }: { slipId: string; payload?: CancelRentalPayload }) =>
      cancelRentalDraft(slipId, payload),
    onSuccess: (detail) => {
      queryClient.setQueryData(rentalQueryKeys.detail(detail.id), detail)
      void queryClient.invalidateQueries({ queryKey: rentalQueryKeys.all })
    },
  })
}

export function useCompleteRentalMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ slipId, payload }: { slipId: string; payload: CompleteRentalPayload }) =>
      completeRental(slipId, payload),
    onSuccess: (detail) => {
      queryClient.setQueryData(rentalQueryKeys.detail(detail.id), detail)
      void queryClient.invalidateQueries({ queryKey: rentalQueryKeys.all })
      void queryClient.invalidateQueries({ queryKey: ['book-copies'] })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
    },
  })
}

export function useExtendRentalMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ slipId, payload }: { slipId: string; payload: ExtendRentalPayload }) =>
      extendRental(slipId, payload),
    onSuccess: (detail) => {
      queryClient.setQueryData(rentalQueryKeys.detail(detail.id), detail)
      void queryClient.invalidateQueries({ queryKey: rentalQueryKeys.all })
    },
  })
}

export function useReturnQuoteMutation() {
  return useMutation({
    mutationFn: ({ slipId, payload }: { slipId: string; payload: ReturnQuotePayload }) =>
      quoteRentalReturn(slipId, payload),
  })
}

export function useSettleReturnMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ slipId, payload }: { slipId: string; payload: SettleReturnPayload }) =>
      settleRentalReturn(slipId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: rentalQueryKeys.all })
      void queryClient.invalidateQueries({ queryKey: ['book-copies'] })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      void queryClient.invalidateQueries({ queryKey: ['approvals'] })
    },
  })
}
