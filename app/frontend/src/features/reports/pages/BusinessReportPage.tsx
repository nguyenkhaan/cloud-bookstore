import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, DataTable, Dialog, Pagination, SelectBox, TextField, type DataTableColumn } from '@/components/common'
import { MainLayout } from '@/components/layout'
import { useAuth } from '@/features/auth/auth.hook'
import { usePermissions } from '@/hooks/usePermissions'
import { workspacePathFor } from '@/features/workspace/workspace.route'
import { ReportsSubNav } from '../components/ReportsSubNav'
import { businessReportConfig, formatReportMetric, type BusinessReportRow, type ReportKind } from '../business-reports.config'
import { useBusinessReportQuery, useReportSourceQuery } from '../reports.hook'
import { getCurrentVnMonthRange } from '../reports.presentation'
import type { BusinessReportFilters } from '../reports.service'

const dateTime = (value: string) => new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
const statusLabels: Record<string, string> = {
  NORMAL: 'Bình thường', PAID: 'Đã thanh toán', UNPAID: 'Chưa trả', COMPLETED: 'Hoàn tất', AVAILABLE: 'Khả dụng',
  PENDING_RECEIPT: 'Chờ định giá', RENTING: 'Đang thuê', RETURNED: 'Đã trả', LOST: 'Mất sách',
  DAMAGED: 'Hư hỏng', DISPOSED: 'Thanh lý', INVENTORY_LOCKED: 'Khóa kiểm kê',
  OPEN: 'Đang mở', CLOSED: 'Đã đóng', PENDING_VARIANCE_APPROVAL: 'Chờ duyệt chênh lệch',
  PRESENT: 'Có mặt', LATE: 'Đi trễ', ABSENT: 'Vắng', ON_LEAVE: 'Nghỉ phép',
  INCOMPLETE: 'Thiếu chấm công', LEAVE: 'Nghỉ phép', EXTENDED: 'Đã gia hạn',
  MISSING: 'Thiếu sách', UNEXPECTED_STATUS: 'Sai trạng thái', DISCONTINUED: 'Ngừng kinh doanh',
}

export default function BusinessReportPage({ kind }: { kind: ReportKind }) {
  const config = businessReportConfig[kind]
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const { can } = usePermissions()
  const period = getCurrentVnMonthRange()
  const initial: BusinessReportFilters = { from: period.from, to: period.to, view: config.views[0].value, page: 1, pageSize: 20 }
  const [draft, setDraft] = useState(initial)
  const [filters, setFilters] = useState(initial)
  const [selected, setSelected] = useState<BusinessReportRow | null>(null)
  const [validationError, setValidationError] = useState('')
  const sourceTrigger = useRef<HTMLElement | null>(null)
  const view = config.views.find(item => item.value === filters.view) ?? config.views[0]
  const draftView = config.views.find(item => item.value === draft.view) ?? config.views[0]
  const report = useBusinessReportQuery(kind, filters, can(config.permission))
  const source = useReportSourceQuery(selected)
  const data = report.data
  useEffect(() => {
    if (!selected) return
    const trapTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const dialog = document.querySelector('[role="dialog"]')
      const controls = dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]')
      if (!controls?.length) return
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault(); last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) {
        event.preventDefault(); first.focus()
      }
    }
    document.addEventListener('keydown', trapTab)
    return () => document.removeEventListener('keydown', trapTab)
  }, [selected])
  const update = (key: keyof BusinessReportFilters, value: string) => setDraft(current => ({ ...current, [key]: value }))
  const apply = (event: FormEvent) => {
    event.preventDefault()
    if (!draftView.snapshot && (!draft.from || !draft.to || draft.to < draft.from)) {
      setValidationError('Chọn khoảng ngày hợp lệ, từ ngày không được sau đến ngày.')
      return
    }
    setValidationError('')
    const next = { ...draft, ...(draftView.snapshot ? { from: initial.from, to: initial.to } : {}), employee: draft.view === 'stock' ? undefined : draft.employee, page: 1 }
    setFilters(next)
    if (JSON.stringify(next) === JSON.stringify(filters)) void report.refetch()
  }
  const sourcePermission: Record<string, string> = {
    SALE: 'Sales.GetSaleById', RENTAL: 'Rentals.GetRentalById', RECEIPT: 'StockReceipts.GetStockReceiptById',
    CASH: 'CashSessions.GetById', PAYROLL: 'HrPayslips.GetEmployeePayslip',
  }
  const columns: DataTableColumn<BusinessReportRow>[] = [
    { key: 'date', header: view.snapshot ? 'Thời điểm nguồn' : 'Thời điểm', render: row => <span className="whitespace-nowrap">{dateTime(row.occurredAt)}</span> },
    { key: 'code', header: 'Chứng từ / Bản sách', render: row => {
      const label = row.code || row.subject || row.employee || 'Chi tiết'
      if (row.sourceType === 'COPY') return can('BookCopies.GetBookCopyById') ? <Link className="inline-flex min-h-11 items-center font-semibold text-indigo-700 underline" to={`/catalog/copies/${row.sourceId}`}>{label}</Link> : label
      if (row.sourceType === 'EMPLOYEE') return can('Employees.Get') ? <Link className="inline-flex min-h-11 items-center font-semibold text-indigo-700 underline" to={`/hr/employees/${row.sourceId}`}>{label}</Link> : label
      // Admin remains subject to the source endpoint; a revoked source grant disables drill-down.
      if (!can(sourcePermission[row.sourceType] ?? '')) return label
      return <button className="min-h-11 cursor-pointer text-left font-semibold text-indigo-700 underline focus-visible:ring-2 focus-visible:ring-indigo-600" type="button" onClick={event => { sourceTrigger.current = event.currentTarget; setSelected(row) }}>{label}</button>
    } },
    { key: 'subject', header: kind === 'staff-cash' ? 'Kỳ / Ca' : 'Đầu sách / Nguồn', render: row => <div className="min-w-40 max-w-64 whitespace-normal"><div>{row.title || row.subject || '—'}</div>{row.title && <div className="text-xs text-slate-500">{row.subject === 'SUPPLIER' ? 'Nhập nhà cung cấp' : row.subject === 'CUSTOMER_BUYBACK' ? 'Thu mua từ khách' : row.subject}</div>}{row.category && <div className="text-xs text-slate-500">{row.category}</div>}</div> },
    { key: 'employee', header: 'Nhân viên', render: row => row.employee || '—' },
    { key: 'status', header: 'Trạng thái', render: row => statusLabels[row.status] ?? row.status },
    ...view.metrics.map(metric => ({ key: metric.key, header: metric.label, align: 'right' as const, render: (row: BusinessReportRow) => formatReportMetric(row[metric.key], metric.unit) })),
  ]

  return <MainLayout currentPath="reports" pageTitle={config.title} onSignOut={signOut}
    onNavigate={id => { const target = workspacePathFor(id); if (target) navigate(target) }}
    breadcrumbs={[{ label: 'Báo cáo', to: '/reports' }, { label: config.title }]}
    pageHeaderContent={<ReportsSubNav active={kind} />}>
    <div className="min-w-0 space-y-4">
      <form className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-4" onSubmit={apply}>
        <SelectBox label="Nội dung báo cáo" options={config.views.map(item => ({ value: item.value, label: item.label }))} value={draft.view ?? ''} onChange={value => update('view', value)} />
        <TextField label="Từ ngày (Việt Nam)" type="date" value={draft.from ?? ''} disabled={draftView.snapshot} onChange={event => update('from', event.target.value)} required />
        <TextField label="Đến ngày (Việt Nam)" type="date" value={draft.to ?? ''} disabled={draftView.snapshot} onChange={event => update('to', event.target.value)} required />
        <SelectBox label="Trạng thái" value={draft.status ?? ''} onChange={value => update('status', value)}
          options={[{ value: '', label: 'Tất cả trạng thái' }, ...Object.entries(statusLabels).map(([value, label]) => ({ value, label }))]} />
        <TextField label="Tìm mã / Tên sách" value={draft.search ?? ''} onChange={event => update('search', event.target.value)} />
        {kind !== 'staff-cash' && <>
          <TextField label="Tên đầu sách" value={draft.title ?? ''} onChange={event => update('title', event.target.value)} />
          <TextField label="Thể loại" value={draft.category ?? ''} onChange={event => update('category', event.target.value)} />
        </>}
        {draft.view !== 'stock' && <TextField label="Tên nhân viên" value={draft.employee ?? ''} onChange={event => update('employee', event.target.value)} />}
        <div className="flex items-end gap-2"><Button type="submit" loading={report.isFetching}>Xem báo cáo</Button><Button type="button" variant="outline" onClick={() => { setDraft(initial); setFilters(initial); setValidationError('') }}>Đặt lại</Button></div>
        {validationError && <p className="text-sm text-rose-700 sm:col-span-2 xl:col-span-4" role="alert">{validationError}</p>}
      </form>
      {view.note && <p className="text-sm text-slate-600">{view.note}</p>}
      {view.snapshot && data && <p className="text-sm text-slate-600">Dữ liệu hiện tại lúc {dateTime(data.snapshotAt)}; không phải số liệu lịch sử theo khoảng ngày.</p>}
      {data && !report.isError && <dl className="flex flex-wrap gap-x-8 gap-y-3 rounded-xl bg-slate-50 p-4" aria-label="Tổng toàn bộ kết quả lọc" aria-live="polite">
        {view.metrics.map(metric => <div key={metric.key}><dt className="text-xs text-slate-600">{metric.label}</dt><dd className="mt-1 font-semibold tabular-nums text-slate-900">{formatReportMetric(data.totals[metric.key], metric.unit)}</dd></div>)}
      </dl>}
      <DataTable caption={config.title} columns={columns} rows={report.isError ? [] : data?.rows.items ?? []} getRowKey={row => row.id}
        isLoading={report.isPending} error={report.error?.message} onRetry={() => void report.refetch()} emptyMessage="Không có dữ liệu phù hợp."
        footer={!report.isError && data && <Pagination entityLabel="dòng báo cáo" page={filters.page} pageSize={filters.pageSize} totalCount={data.rows.totalCount} totalPages={data.rows.totalPages ?? Math.ceil(data.rows.totalCount / filters.pageSize)} isFetching={report.isFetching} onPageChange={page => setFilters(current => ({ ...current, page }))} />} />
    </div>
    {selected && <Dialog title={`Chứng từ ${source.data?.code ?? selected.code}`} size="lg" triggerRef={sourceTrigger} onClose={() => setSelected(null)}>
      {source.isPending ? <p role="status">Đang tải chứng từ…</p> : source.isError ? <div><p className="text-rose-700" role="alert">{source.error.message}</p><Button type="button" variant="outline" onClick={() => void source.refetch()}>Thử lại</Button></div> : source.data && <>
        <dl className="grid gap-3 sm:grid-cols-2">{source.data.fields.map(field => <div key={field.label}><dt className="text-xs text-slate-500">{field.label}</dt><dd className="break-words font-semibold">{field.value}</dd></div>)}</dl>
        <ul className="mt-5 divide-y divide-slate-100">{source.data.lines.map((line, index) => <li className="flex flex-wrap justify-between gap-3 py-3" key={index}><span>{line.label}</span><strong>{line.value}</strong></li>)}</ul>
      </>}
    </Dialog>}
  </MainLayout>
}
