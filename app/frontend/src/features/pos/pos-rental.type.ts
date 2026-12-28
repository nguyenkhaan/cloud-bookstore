import type { components } from '@/contract/api-contract'

type Schemas = components['schemas']

export type RentalSlipStatus = Schemas['RentalSlipStatus']
export type RentalLineStatus = Schemas['RentalLineStatus']
export type ReturnStatus = Schemas['ReturnStatus']
export type ApiPaymentMethod = Schemas['PaymentMethod']
export type ApiCopyCondition = Schemas['CopyCondition']
export type ApiApprovalStatus = Schemas['ApprovalStatus']
export type ApiMembershipTierName = Schemas['MembershipTierName']

export type RentalListItem = Schemas['RentalListItemResponse']
export type PagedRentals = Schemas['PagedResultOfRentalListItemResponse']
export type RentalDetail = Schemas['RentalDetailResponse']
export type RentalLineItem = Schemas['RentalLineItemResponse']
export type RentalExtensionItem = Schemas['RentalExtensionItemResponse']
export type RentalPaymentItem = Schemas['RentalPaymentItemResponse']
export type RentalPolicySnapshot = Schemas['RentalPolicySnapshotResponse']
export type DamagePenaltyPolicyItem = Schemas['DamagePenaltyConfigDto']

export type CreateRentalPayload = Schemas['CreateRentalRequest']
export type AddRentalLinePayload = Schemas['AddRentalLineRequest']
export type CancelRentalPayload = Schemas['CancelRentalRequest']
export type CompleteRentalPayload = Schemas['CompleteRentalRequest']
export type ExtendRentalPayload = Schemas['ExtendRentalRequest']
export type ReturnLineEvaluationPayload = Schemas['ReturnLineEvaluationRequest']
export type ReturnQuotePayload = Schemas['ReturnQuoteRequest']
export type ReturnQuote = Schemas['ReturnQuoteResponse']
export type ReturnLineQuoteItem = Schemas['ReturnLineQuoteItemResponse']
export type SettleReturnPayload = Schemas['SettleReturnRequest']
export type ReturnSettlement = Schemas['ReturnSettlementResponse']

export interface RentalListFilters {
  search?: string
  status?: RentalSlipStatus
  customerId?: string
  overdueOnly?: boolean
  page?: number
  pageSize?: number
}

export interface ReturnLineDraftState {
  verified: boolean
  condition: ApiCopyCondition
  damageConditionName: string
  isCustomDamage: boolean
  customDamagePenaltyAmount: number
  damageNote: string
}
