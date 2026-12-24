import { useQuery } from '@tanstack/react-query'
import {
  getBusinessReport,
  getReportSource,
  getDepositReconciliationReport,
  getRevenueExpenseDocuments,
  getRevenueExpenseReport,
  getTaxDeclarationReport,
} from './reports.service'
import type {
  DepositReconciliationFilters,
  RevenueExpenseDocumentsFilters,
  RevenueExpenseFilters,
  TaxDeclarationFilters,
} from './reports.type'

export const reportsQueryKeys = {
  all: ['reports'] as const,
  revenueExpense: (filters: RevenueExpenseFilters) =>
    ['reports', 'revenue-expense', filters] as const,
  revenueExpenseDocuments: (filters: RevenueExpenseDocumentsFilters) =>
    ['reports', 'revenue-expense', 'documents', filters] as const,
  depositReconciliation: (filters: DepositReconciliationFilters) =>
    ['reports', 'deposit-reconciliation', filters] as const,
  taxDeclaration: (filters: TaxDeclarationFilters) =>
    ['reports', 'tax-declaration', filters] as const,
}

export function useRevenueExpenseReportQuery(filters: RevenueExpenseFilters) {
  return useQuery({
    queryKey: reportsQueryKeys.revenueExpense(filters),
    queryFn: () => getRevenueExpenseReport(filters),
  })
}

export function useRevenueExpenseDocumentsQuery(
  filters: RevenueExpenseDocumentsFilters,
  enabled: boolean,
) {
  return useQuery({
    queryKey: reportsQueryKeys.revenueExpenseDocuments(filters),
    queryFn: () => getRevenueExpenseDocuments(filters),
    enabled,
  })
}

export function useDepositReconciliationQuery(filters: DepositReconciliationFilters) {
  return useQuery({
    queryKey: reportsQueryKeys.depositReconciliation(filters),
    queryFn: () => getDepositReconciliationReport(filters),
  })
}

export function useTaxDeclarationQuery(filters: TaxDeclarationFilters) {
  return useQuery({
    queryKey: reportsQueryKeys.taxDeclaration(filters),
    queryFn: () => getTaxDeclarationReport(filters),
  })
}

export function useBusinessReportQuery(
  kind: import('./business-reports.config').ReportKind,
  filters: import('./reports.service').BusinessReportFilters,
  enabled = true,
) {
  return useQuery({
    queryKey: ['reports', kind, filters],
    queryFn: () => getBusinessReport(kind, filters),
    enabled,
  })
}

export function useReportSourceQuery(row: import('./business-reports.config').BusinessReportRow | null) {
  return useQuery({
    queryKey: ['reports', 'source', row?.sourceType, row?.sourceId, row?.subject],
    queryFn: () => getReportSource(row!),
    enabled: Boolean(row),
    retry: false,
  })
}
