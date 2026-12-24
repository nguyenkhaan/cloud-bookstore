import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getBuybackPolicy,
  getIntegrations,
  getMembershipPolicy,
  getRbacMatrix,
  getRentalPolicy,
  getSettingsHistory,
  previewMembershipPolicyImpact,
  testIsbnIntegration,
  testSmtpIntegration,
  updateBuybackPolicy,
  updateIntegrations,
  updateMembershipPolicy,
  updateRbacMatrix,
  updateRentalPolicy,
  type IntegrationTestResult,
} from './settings.service'
import type {
  BuybackPolicyConfig,
  IntegrationsConfig,
  MembershipPolicyConfig,
  MembershipPolicyImpactPreview,
  PreviewMembershipPolicyRequest,
  RbacMatrixConfig,
  RentalPolicyConfig,
  UpdateBuybackPolicyRequest,
  UpdateIntegrationsRequest,
  UpdateMembershipPolicyRequest,
  UpdateRbacMatrixRequest,
  UpdateRentalPolicyRequest,
} from './settings.type'

export const settingsKeys = {
  all: ['settings'] as const,
  rental: () => [...settingsKeys.all, 'rental'] as const,
  tiers: () => [...settingsKeys.all, 'tiers'] as const,
  buyback: () => [...settingsKeys.all, 'buyback'] as const,
  rbac: () => [...settingsKeys.all, 'rbac'] as const,
  integrations: () => [...settingsKeys.all, 'integrations'] as const,
}

export function useRentalPolicy() {
  return useQuery<RentalPolicyConfig>({
    queryKey: settingsKeys.rental(),
    queryFn: getRentalPolicy,
  })
}

export function useUpdateRentalPolicy() {
  const queryClient = useQueryClient()
  return useMutation<RentalPolicyConfig, Error, UpdateRentalPolicyRequest>({
    mutationFn: updateRentalPolicy,
    onSuccess: (data) => {
      queryClient.setQueryData(settingsKeys.rental(), data)
      void queryClient.invalidateQueries({ queryKey: ['settings-history', 'rental'] })
    },
  })
}

export function useMembershipPolicy() {
  return useQuery<MembershipPolicyConfig>({
    queryKey: settingsKeys.tiers(),
    queryFn: getMembershipPolicy,
  })
}

export function useUpdateMembershipPolicy() {
  const queryClient = useQueryClient()
  return useMutation<MembershipPolicyConfig, Error, UpdateMembershipPolicyRequest>({
    mutationFn: updateMembershipPolicy,
    onSuccess: (data) => {
      queryClient.setQueryData(settingsKeys.tiers(), data)
      void queryClient.invalidateQueries({ queryKey: ['settings-history', 'membership'] })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
    },
  })
}

export function usePreviewMembershipPolicyImpact() {
  return useMutation<MembershipPolicyImpactPreview, Error, PreviewMembershipPolicyRequest>({
    mutationFn: previewMembershipPolicyImpact,
  })
}

export function useBuybackPolicy(enabled = true) {
  return useQuery<BuybackPolicyConfig>({
    queryKey: settingsKeys.buyback(),
    queryFn: getBuybackPolicy,
    enabled,
  })
}

export function useUpdateBuybackPolicy() {
  const queryClient = useQueryClient()
  return useMutation<BuybackPolicyConfig, Error, UpdateBuybackPolicyRequest>({
    mutationFn: updateBuybackPolicy,
    onSuccess: (data) => {
      queryClient.setQueryData(settingsKeys.buyback(), data)
      void queryClient.invalidateQueries({ queryKey: ['settings-history', 'buyback'] })
    },
  })
}

export function useTestIsbnIntegration() {
  return useMutation<IntegrationTestResult, Error, string | undefined>({
    mutationFn: (isbn) => testIsbnIntegration(isbn),
  })
}

export function useTestSmtpIntegration() {
  return useMutation<IntegrationTestResult, Error, string | undefined>({
    mutationFn: (recipientEmail) => testSmtpIntegration(recipientEmail),
  })
}

export function useRbacMatrix() {
  return useQuery<RbacMatrixConfig>({
    queryKey: settingsKeys.rbac(),
    queryFn: getRbacMatrix,
  })
}

export function useUpdateRbacMatrix() {
  const queryClient = useQueryClient()
  return useMutation<RbacMatrixConfig, Error, UpdateRbacMatrixRequest>({
    mutationFn: updateRbacMatrix,
    onSuccess: (data) => {
      queryClient.setQueryData(settingsKeys.rbac(), data)
      void queryClient.invalidateQueries({ queryKey: ['settings-history', 'rbac'] })
      void queryClient.invalidateQueries({ queryKey: ['role-permissions'] })
    },
  })
}

export function useIntegrations() {
  return useQuery<IntegrationsConfig>({
    queryKey: settingsKeys.integrations(),
    queryFn: getIntegrations,
  })
}

export function useUpdateIntegrations() {
  const queryClient = useQueryClient()
  return useMutation<IntegrationsConfig, Error, UpdateIntegrationsRequest>({
    mutationFn: updateIntegrations,
    onSuccess: (data) => {
      queryClient.setQueryData(settingsKeys.integrations(), data)
      void queryClient.invalidateQueries({ queryKey: ['settings-history', 'integrations'] })
    },
  })
}

export function useSettingsHistory(group: string, enabled: boolean) {
  return useQuery({ queryKey: ['settings-history', group], queryFn: () => getSettingsHistory(group), enabled })
}
