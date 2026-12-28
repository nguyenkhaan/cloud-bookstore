import axios from 'axios'
import { privateClient } from '@/api/client'
import { getSaleById } from '@/features/pos/pos-sale.service'
import { getRentalDetail } from '@/features/pos/pos-rental.service'
import { getStockReceipt } from '@/features/catalog/catalog.service'
import { getCashSession } from '@/features/pos/cash-session.service'
import { getEmployeePayslipDetail } from '@/features/hr/hr-payroll.service'
import type {
  DepositReconciliationFilters,
  DepositReconciliationReportResponse,
  PagedRevenueExpenseDocuments,
  RevenueExpenseDocumentsFilters,
  RevenueExpenseFilters,
  RevenueExpenseReportResponse,
  TaxDeclarationFilters,
  TaxDeclarationReportResponse,
} from './reports.type'

export class ReportsApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ReportsApiError'
    this.status = status
  }
}

function toMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as Record<string, unknown> | undefined
    if (data && typeof data.detail === 'string') return data.detail
    if (data && typeof data.message === 'string') return data.message
    if (data && typeof data.title === 'string') return data.title
    return error.message
  }
  return error instanceof Error ? error.message : 'Không thể tải dữ liệu báo cáo.'
}

export async function getRevenueExpenseReport(
  filters: RevenueExpenseFilters,
): Promise<RevenueExpenseReportResponse> {
  try {
    const params: Record<string, string | number> = {
      Page: filters.page,
      PageSize: filters.pageSize,
    }
    if (filters.from) params.From = filters.from
    if (filters.to) params.To = filters.to
    if (filters.source) params.Source = filters.source
    if (filters.method) params.Method = filters.method
    if (filters.search?.trim()) params.Search = filters.search.trim()

    const response = await privateClient.get<RevenueExpenseReportResponse>('/reports/revenue-expense', {
      params,
    })
    return response.data
  } catch (error) {
    throw new ReportsApiError(axios.isAxiosError(error) ? (error.response?.status ?? 0) : 0, toMessage(error))
  }
}

export async function getRevenueExpenseDocuments(
  filters: RevenueExpenseDocumentsFilters,
): Promise<PagedRevenueExpenseDocuments> {
  try {
    const params: Record<string, string | number> = {
      Source: filters.source,
      Page: filters.page,
      PageSize: filters.pageSize,
    }
    if (filters.from) params.From = filters.from
    if (filters.to) params.To = filters.to
    if (filters.method) params.Method = filters.method
    if (filters.search?.trim()) params.Search = filters.search.trim()

    const response = await privateClient.get<PagedRevenueExpenseDocuments>('/reports/revenue-expense/documents', {
      params,
    })
    return response.data
  } catch (error) {
    throw new ReportsApiError(axios.isAxiosError(error) ? (error.response?.status ?? 0) : 0, toMessage(error))
  }
}

export async function getDepositReconciliationReport(
  filters: DepositReconciliationFilters,
): Promise<DepositReconciliationReportResponse> {
  try {
    const params: Record<string, string | number> = {
      Page: filters.page,
      PageSize: filters.pageSize,
    }
    if (filters.from) params.From = filters.from
    if (filters.to) params.To = filters.to
    if (filters.status) params.Status = filters.status
    if (filters.search?.trim()) params.Search = filters.search.trim()

    const response = await privateClient.get<DepositReconciliationReportResponse>(
      '/reports/deposit-reconciliation',
      { params },
    )
    return response.data
  } catch (error) {
    throw new ReportsApiError(axios.isAxiosError(error) ? (error.response?.status ?? 0) : 0, toMessage(error))
  }
}

export async function getTaxDeclarationReport(
  filters: TaxDeclarationFilters,
): Promise<TaxDeclarationReportResponse> {
  try {
    const response = await privateClient.get<TaxDeclarationReportResponse>('/reports/tax-declaration', {
      params: {
        PeriodType: filters.periodType,
        Year: filters.year,
        PeriodValue: filters.periodValue,
      },
    })
    return response.data
  } catch (error) {
    throw new ReportsApiError(axios.isAxiosError(error) ? (error.response?.status ?? 0) : 0, toMessage(error))
  }
}

export type BusinessReportFilters = {
  from?: string
  to?: string
  view?: string
  status?: string
  search?: string
  title?: string
  category?: string
  employee?: string
  page: number
  pageSize: number
}

export async function getBusinessReport(
  kind: import('./business-reports.config').ReportKind,
  filters: BusinessReportFilters,
): Promise<import('./business-reports.config').BusinessReport> {
  try {
    const response = await privateClient.get<import('./business-reports.config').BusinessReport>(`/reports/${kind}`, { params: filters })
    return response.data
  } catch (error) {
    throw new ReportsApiError(axios.isAxiosError(error) ? (error.response?.status ?? 0) : 0, toMessage(error))
  }
}

export type ReportSourceDocument = { code: string; fields: { label: string; value: string }[]; lines: { label: string; value: string }[] }

export async function getReportSource(row: import('./business-reports.config').BusinessReportRow): Promise<ReportSourceDocument> {
  const money = (amount: number) => `${amount.toLocaleString('vi-VN')}đ`
  switch (row.sourceType) {
    case 'SALE': {
      const source = await getSaleById(row.sourceId)
      return { code: source.invoiceNo ?? 'Hóa đơn', fields: [
        { label: 'Khách hàng', value: source.customer?.fullName ?? 'Khách vãng lai' },
        { label: 'Nhân viên', value: source.createdByName ?? '—' },
        { label: 'Tổng tiền gốc', value: money(source.totalPayable) },
      ], lines: source.lines.map(line => ({ label: `${line.copyBarcode} · ${line.titleName}${line.status === 'REVERSED' ? ' · Đã đảo' : ''}`, value: money(line.finalPrice) })) }
    }
    case 'RENTAL': {
      const source = await getRentalDetail(row.sourceId)
      return { code: source.slipNo, fields: [
        { label: 'Khách hàng', value: source.customer.fullName },
        { label: 'Nhân viên', value: source.createdByName },
        { label: 'Tổng cọc', value: money(source.totalDeposit) },
      ], lines: source.lines.map(line => ({ label: `${line.copyBarcode} · ${line.titleName}`, value: `Cọc ${money(line.depositAmount)}` })) }
    }
    case 'RECEIPT': {
      const source = await getStockReceipt(row.sourceId)
      return { code: source.code, fields: [
        { label: 'Nhà cung cấp', value: source.supplierName ?? 'Thu mua từ khách hàng' },
        { label: 'Nhân viên', value: source.createdByName ?? '—' },
        { label: 'Tổng giá vốn', value: money(source.totalAmount) },
      ], lines: source.lines.map(line => ({ label: `${line.titleName} · ${line.quantity} bản`, value: money(line.unitCost * line.quantity) })) }
    }
    case 'CASH': {
      const source = await getCashSession(row.sourceId)
      return { code: source.sessionCode, fields: [
        { label: 'Người mở ca', value: source.openedByName },
        { label: 'Đầu ca', value: money(source.openingBalance) },
        { label: 'Thu tiền mặt', value: money(source.cashInTotal) },
        { label: 'Chi tiền mặt', value: money(source.cashOutTotal) },
        { label: 'Số dư lý thuyết', value: money(source.theoreticalBalance) },
        { label: 'Đã kiểm đếm', value: source.closingCounted == null ? '—' : money(source.closingCounted) },
      ], lines: source.adjustments.map(a => ({ label: a.reason, value: money(a.amount) })) }
    }
    case 'PAYROLL': {
      const source = await getEmployeePayslipDetail(row.sourceId, row.subject)
      return { code: source.payslipCode, fields: [
        { label: 'Nhân viên', value: source.employeeName },
        { label: 'Kỳ lương', value: source.periodKey },
        { label: 'Tổng thu nhập', value: money(source.totalIncome) },
        { label: 'Tổng khấu trừ', value: money(source.totalDeduction) },
        { label: 'Thực lĩnh', value: money(source.netPay) },
      ], lines: [] }
    }
    default: throw new Error('Không có chứng từ chi tiết cho loại dữ liệu này.')
  }
}
