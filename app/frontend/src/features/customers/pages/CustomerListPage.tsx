import { usePermissions } from '@/hooks/usePermissions'
import { useState, useTransition } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { MainLayout } from '@/components/layout'
import { Button, DataTable, Pagination, SearchInput, SelectBox } from '@/components/common'
import type { DataTableColumn } from '@/components/common'
import { useAuth } from '@/features/auth/auth.hook'
import { workspacePathFor } from '@/features/workspace/workspace.route'
import { notify } from '@/components/common/Toast'
import { AddCustomerDialog } from '../components/AddCustomerDialog'
import { ExportCustomerDialog } from '../components/ExportCustomerDialog'
import { exportCustomersToFile } from '../customers.export'
import type { CustomerExportFormat } from '../customers.export'
import { useCustomers } from '../customers.hook'
import { listCustomers } from '../customers.service'
import {
  formatPhoneNumber,
  formatVnd,
  getInitials,
  getTierBadge,
} from '../customers.presentation'
import { customerPaths } from '../customers.route'
import type { Customer } from '../customers.type'

const PAGE_SIZE = 20

const customerColumns: DataTableColumn<Customer>[] = [
  {
    key: 'customer',
    header: 'Khách hàng',
    className: 'min-w-56',
    render: (customer) => (
      <div className="flex min-w-0 items-center gap-2.5">
        <span aria-hidden="true" className="flex size-8 flex-none items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-600">
          {getInitials(customer.fullName)}
        </span>
        <div className="min-w-0">
          <Link
            className="font-semibold text-slate-900 hover:text-indigo-700 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
            to={customerPaths.customerDetail(customer.id)}
          >
            {customer.fullName}
          </Link>
          {customer.nationalId && <p className="text-[11px] text-slate-500">CCCD {customer.nationalId}</p>}
        </div>
      </div>
    ),
  },
  { key: 'phone', header: 'Số điện thoại', render: (customer) => <span className="font-mono whitespace-nowrap">{formatPhoneNumber(customer.phone)}</span> },
  {
    key: 'tier',
    header: 'Hạng',
    render: (customer) => {
      const badge = getTierBadge(customer.tierName)
      return (
        <span className={`inline-flex flex-none items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.bg} ${badge.text} ${badge.border}`}>
          {badge.label}
        </span>
      )
    },
  },
  { key: 'spend', header: 'Chi tiêu hợp lệ', align: 'right', render: (customer) => <span className="whitespace-nowrap font-medium text-slate-900">{formatVnd(customer.eligibleSpend)}</span> },
  {
    key: 'flag',
    header: 'Tình trạng',
    render: (customer) => customer.isFlagged ? (
      <span className="inline-flex items-center gap-1 font-medium text-rose-700">
        <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
        {customer.flagReason || 'Cần theo dõi'}
      </span>
    ) : (
      <span className="text-slate-500">Bình thường</span>
    ),
  },
]

export default function CustomerListPage() {
  const { can } = usePermissions()
  const canCreateCustomer = can('Customers.CreateCustomer')
  const navigate = useNavigate()
  const { session, signOut } = useAuth()
  const [, startTransition] = useTransition()

  const [search, setSearch] = useState('')
  const [tierFilter, setTierFilter] = useState<string>('')
  const [flaggedFilter, setFlaggedFilter] = useState<string>('')
  const [page, setPage] = useState(1)
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [isExportDialogOpen, setIsExportDialogOpen] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  const trimmedSearch = search.trim() || undefined
  const normalizedTierFilter = tierFilter.trim() || undefined
  const flaggedQueryParam = flaggedFilter === '' ? undefined : flaggedFilter === 'flagged'

  const customersQuery = useCustomers({
    page,
    pageSize: PAGE_SIZE,
    search: trimmedSearch,
    ...(normalizedTierFilter ? { tierName: normalizedTierFilter } : {}),
    isFlagged: flaggedQueryParam,
  })

  const customerData = customersQuery.data
  const customers = customerData?.items ?? []
  const totalCount = customerData?.totalCount ?? 0
  const totalPages = customerData?.totalPages ?? 1

  const exportableRecordCount = totalCount
  const hasFilters = Boolean(trimmedSearch || normalizedTierFilter || flaggedFilter)

  const handleOpenExport = () => {
    setExportError(null)
    setIsExportDialogOpen(true)
  }

  const handleSelectExportFormat = async (format: CustomerExportFormat) => {
    setExportError(null)
    setIsExporting(true)

    try {
      let allMatching: Customer[] = []

      if (totalPages <= 1 && page === 1 && customerData) {
        allMatching = customerData.items
      } else {
        const firstPage = await listCustomers({
          page: 1,
          pageSize: 100,
          search: trimmedSearch,
          tierName: normalizedTierFilter,
          isFlagged: flaggedQueryParam,
        })
        allMatching = [...firstPage.items]

        for (let nextPage = 2; nextPage <= firstPage.totalPages; nextPage += 1) {
          const pageResult = await listCustomers({
            page: nextPage,
            pageSize: 100,
            search: trimmedSearch,
            tierName: normalizedTierFilter,
            isFlagged: flaggedQueryParam,
          })
          allMatching.push(...pageResult.items)
        }
      }

      if (allMatching.length === 0) {
        setExportError('Không có khách hàng nào khớp với bộ lọc hiện tại để xuất.')
        return
      }

      exportCustomersToFile(allMatching, format)
      notify.success(
        format === 'excel'
          ? `Đã xuất ${allMatching.length} khách hàng ra tệp Excel (.xlsx)`
          : `Đã xuất ${allMatching.length} khách hàng ra tệp CSV (.csv)`,
      )
      setIsExportDialogOpen(false)
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Không thể xuất danh sách khách hàng'
      setExportError(message)
      notify.error(message)
    } finally {
      setIsExporting(false)
    }
  }

  const handleResetFilters = () => {
    setSearch('')
    setTierFilter('')
    setFlaggedFilter('')
    setPage(1)
  }

  const currentUser = session?.user

  const navigateFromSidebar = (id: string) => {
    const targetPath = workspacePathFor(id)
    if (targetPath) navigate(targetPath)
  }

  return (
    <MainLayout
      currentPath="customers"
      pageTitle="Khách hàng"
      breadcrumbs={[{ label: 'Khách hàng' }]}
      onNavigate={navigateFromSidebar}
      onSignOut={signOut}
      user={currentUser}
      actionButton={
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={handleOpenExport} type="button" variant="secondary">
            Xuất danh sách
          </Button>
          {canCreateCustomer && (
            <Button onClick={() => setIsAddDialogOpen(true)} type="button" variant="primary">
              Thêm khách hàng
            </Button>
          )}
        </div>
      }
    >
      <DataTable
        caption="Danh sách khách hàng"
        columns={customerColumns}
        emptyAction={hasFilters ? (
          <Button onClick={handleResetFilters} size="sm" type="button" variant="outline">Xóa bộ lọc</Button>
        ) : undefined}
        emptyMessage={hasFilters ? 'Không có khách hàng khớp bộ lọc.' : 'Chưa có khách hàng nào.'}
        error={customersQuery.error ? 'Không tải được danh sách khách hàng.' : null}
        footer={customerData && (
          <Pagination
            entityLabel="khách hàng"
            isFetching={customersQuery.isFetching}
            onPageChange={setPage}
            page={page}
            pageSize={PAGE_SIZE}
            totalCount={totalCount}
            totalPages={totalPages}
          />
        )}
        getRowKey={(customer) => customer.id}
        isLoading={customersQuery.isLoading}
        onRetry={() => void customersQuery.refetch()}
        rows={customers}
        toolbar={
          <>
            <SearchInput
              className="min-w-0 flex-1 basis-64"
              label="Tìm khách hàng"
              onChange={(e) => {
                setSearch(e.target.value)
                startTransition(() => {
                  setPage(1)
                })
              }}
              placeholder="Số điện thoại hoặc họ tên"
              value={search}
            />
            <SelectBox
              className="w-full sm:w-44"
              label="Hạng"
              onChange={(value) => {
                setTierFilter(value)
                setPage(1)
              }}
              options={[
                { value: '', label: 'Tất cả' },
                { value: 'REGULAR', label: 'Thường' },
                { value: 'SILVER', label: 'Bạc' },
                { value: 'GOLD', label: 'Vàng' },
              ]}
              searchable={false}
              value={tierFilter}
            />
            <SelectBox
              className="w-full sm:w-48"
              label="Tình trạng"
              onChange={(value) => {
                setFlaggedFilter(value)
                setPage(1)
              }}
              options={[
                { value: '', label: 'Tất cả' },
                { value: 'normal', label: 'Bình thường' },
                { value: 'flagged', label: 'Cần theo dõi' },
              ]}
              searchable={false}
              value={flaggedFilter}
            />
          </>
        }
      />

      {/* Add Customer Modal Dialog */}
      <AddCustomerDialog
        isOpen={isAddDialogOpen && canCreateCustomer}
        onClose={() => setIsAddDialogOpen(false)}
        onSuccess={() => {
          setPage(1)
        }}
      />

      {/* Export Customer Dialog */}
      <ExportCustomerDialog
        errorMessage={exportError}
        isExporting={isExporting}
        isOpen={isExportDialogOpen}
        onClose={() => setIsExportDialogOpen(false)}
        onSelectFormat={handleSelectExportFormat}
        recordCount={exportableRecordCount}
      />
    </MainLayout>
  )
}
