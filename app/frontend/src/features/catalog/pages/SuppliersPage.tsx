import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, ConfirmationDialog } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { usePermissions } from '@/hooks/usePermissions'
import { catalogPaths } from '../catalog.route'
import {
  useCreateSupplierMutation,
  useDeleteSupplierMutation,
  useSuppliersPageQuery,
  useUpdateSupplierMutation,
  useUpdateSupplierStatusMutation,
} from '../catalog.hook'
import type { CreateSupplierRequest, UpdateSupplierRequest } from '../catalog.type'
import { WarehouseWorkspace } from '../components/WarehouseWorkspace'
import { CreateSupplierDialog } from '../components/suppliers/CreateSupplierDialog'
import { SupplierProfileCard } from '../components/suppliers/SupplierProfileCard'
import { SuppliersTableCard } from '../components/suppliers/SuppliersTableCard'
import {
  SUPPLIER_PAGE_SIZE,
  type SupplierDebtFilter,
  type SupplierStatusFilter,
} from '../components/suppliers/suppliers.utils'

export default function SuppliersPage() {
  const navigate = useNavigate()
  const { can } = usePermissions()
  const canCreate = can('Suppliers.CreateSupplier')
  const canUpdate = can('Suppliers.UpdateSupplier')
  const canUpdateStatus = can('Suppliers.UpdateSupplierStatus')
  const canDelete = can('Suppliers.DeleteSupplier')
  const canViewReceipts = can('StockReceipts.GetStockReceipts')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<SupplierStatusFilter>('ALL')
  const [debtFilter, setDebtFilter] = useState<SupplierDebtFilter>('ALL')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState('')
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const suppliersQuery = useSuppliersPageQuery({
    search: search.trim() || undefined,
    isActive: statusFilter === 'ALL' ? undefined : statusFilter === 'ACTIVE',
    hasPending: debtFilter === 'ALL' ? undefined : debtFilter === 'HAS_PENDING',
    page,
    pageSize: SUPPLIER_PAGE_SIZE,
  })

  const createSupplier = useCreateSupplierMutation()
  const updateSupplier = useUpdateSupplierMutation()
  const updateStatus = useUpdateSupplierStatusMutation()
  const deleteSupplier = useDeleteSupplierMutation()

  const suppliersPage = suppliersQuery.data
  const suppliers = useMemo(() => suppliersPage?.items ?? [], [suppliersPage?.items])
  const totalSuppliers = suppliersPage?.totalCount ?? suppliers.length
  const totalPages = Math.max(1, suppliersPage?.totalPages ?? 1)
  const currentPage = Math.min(page, totalPages)

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === selectedId) ?? suppliers[0] ?? null,
    [suppliers, selectedId],
  )

  const handleSaveSelected = async (request: UpdateSupplierRequest) => {
    if (!selectedSupplier || !canUpdate) return null
    const updated = await updateSupplier.mutateAsync({ supplierId: selectedSupplier.id, request })
    setSelectedId(updated.id)
    notify.success(`Đã lưu cập nhật hồ sơ nhà cung cấp "${updated.name}".`)
    return updated
  }

  const handleToggleActive = async (): Promise<string | null> => {
    if (!selectedSupplier || !canUpdateStatus) return null
    const nextState = !selectedSupplier.isActive
    try {
      const updated = await updateStatus.mutateAsync({
        supplierId: selectedSupplier.id,
        isActive: nextState,
      })
      if (statusFilter !== 'ALL' && suppliers.length === 1 && currentPage > 1) {
        setPage(currentPage - 1)
        setSelectedId('')
      } else {
        setSelectedId(updated.id)
      }
      notify.success(
        nextState
          ? `Đã mở lại hợp tác với "${updated.name}".`
          : `Đã ngừng hợp tác với "${updated.name}".`,
      )
      return null
    } catch (error) {
      return error instanceof Error ? error.message : 'Không thể đổi trạng thái nhà cung cấp.'
    }
  }

  const handleCreateSupplier = async (request: CreateSupplierRequest) => {
    if (!canCreate) return
    const created = await createSupplier.mutateAsync(request)
    setSelectedId(created.id)
    setIsAddDialogOpen(false)
    notify.success(`Đã thêm nhà cung cấp "${created.name}" (${created.code}).`)
  }

  const handleDelete = async () => {
    if (!selectedSupplier || !canDelete) return
    setDeleteError('')
    try {
      await deleteSupplier.mutateAsync(selectedSupplier.id)
      setConfirmDeleteOpen(false)
      setSelectedId('')
      if (suppliers.length === 1 && currentPage > 1) {
        setPage(currentPage - 1)
      }
      notify.success(`Đã xóa nhà cung cấp "${selectedSupplier.name}".`)
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Không thể xóa nhà cung cấp.')
    }
  }

  return (
    <WarehouseWorkspace
      action={
        canCreate ? (
          <Button onClick={() => setIsAddDialogOpen(true)} variant="primary">
            Thêm nhà cung cấp
          </Button>
        ) : undefined
      }
      title="Nhà cung cấp"
    >
      <SuppliersTableCard
        currentPage={currentPage}
        debtFilter={debtFilter}
        error={suppliersQuery.error}
        isFetching={suppliersQuery.isFetching}
        isLoading={suppliersQuery.isLoading}
        onChangeDebtFilter={(val) => {
          setDebtFilter(val)
          setPage(1)
        }}
        onChangePage={setPage}
        onChangeSearch={(val) => {
          setSearch(val)
          setPage(1)
        }}
        onChangeStatusFilter={(val) => {
          setStatusFilter(val)
          setPage(1)
        }}
        onSelectSupplier={(supplier) => setSelectedId(supplier.id)}
        search={search}
        selectedSupplierId={selectedSupplier?.id}
        statusFilter={statusFilter}
        suppliers={suppliers}
        totalPages={totalPages}
        totalSuppliers={totalSuppliers}
      />

      {selectedSupplier && (
        <SupplierProfileCard
          canDelete={canDelete}
          canUpdate={canUpdate}
          canUpdateStatus={canUpdateStatus}
          canViewReceipts={canViewReceipts}
          isSaving={updateSupplier.isPending}
          isUpdatingStatus={updateStatus.isPending}
          key={selectedSupplier.id}
          onOpenDeleteConfirm={() => {
            setDeleteError('')
            setConfirmDeleteOpen(true)
          }}
          onSave={handleSaveSelected}
          onToggleActive={handleToggleActive}
          onViewReceipts={() =>
            navigate(`${catalogPaths.stockReceipts}?supplierId=${encodeURIComponent(selectedSupplier.id)}`)
          }
          supplier={selectedSupplier}
        />
      )}

      {isAddDialogOpen && canCreate && (
        <CreateSupplierDialog
          isPending={createSupplier.isPending}
          onClose={() => setIsAddDialogOpen(false)}
          onSubmit={handleCreateSupplier}
        />
      )}

      {confirmDeleteOpen && selectedSupplier && (
        <ConfirmationDialog
          actions={
            <>
              <Button onClick={() => setConfirmDeleteOpen(false)} variant="ghost">
                Hủy
              </Button>
              <Button
                loading={deleteSupplier.isPending}
                onClick={() => void handleDelete()}
                variant="danger"
              >
                {deleteSupplier.isPending ? 'Đang xóa…' : 'Xóa nhà cung cấp'}
              </Button>
            </>
          }
          error={deleteError}
          message={`Bạn có chắc chắn muốn xóa nhà cung cấp "${selectedSupplier.name}"? Chỉ nhà cung cấp chưa phát sinh phiếu nhập kho mới có thể xóa.`}
          onClose={() => setConfirmDeleteOpen(false)}
          title={`Xóa ${selectedSupplier.name}`}
        />
      )}
    </WarehouseWorkspace>
  )
}
