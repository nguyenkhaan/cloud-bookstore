import { useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Dialog, StatCard } from '@/components/common'
import type { SelectOption } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { usePermissions } from '@/hooks/usePermissions'
import { catalogPaths } from '../catalog.route'
import {
  useEditionStockAlertsQuery,
  useSuppliersQuery,
  useUpdateEditionThresholdsMutation,
} from '../catalog.hook'
import type { EditionStockAlertItem } from '../catalog.type'
import { WarehouseWorkspace } from '../components/WarehouseWorkspace'
import { StockAlertRestockSuggestionCard } from '../components/stock-alerts/StockAlertRestockSuggestionCard'
import { StockAlertsTableCard } from '../components/stock-alerts/StockAlertsTableCard'
import { StockAlertThresholdFormCard } from '../components/stock-alerts/StockAlertThresholdFormCard'
import {
  STOCK_ALERTS_PAGE_SIZE,
  buildRestockReceiptPath,
  formatEditionDisplay,
  paginateAlertItems,
  type AlertSeverity,
  type ChannelFilter,
} from '../components/stock-alerts/stock-alerts.utils'

export default function StockAlertsPage() {
  const navigate = useNavigate()
  const { can } = usePermissions()
  const canConfigureThresholds = can('Editions.UpdateEditionThresholds')
  const canReadSuppliers = can('Suppliers.GetSuppliers')
  const canCreateReceipt = can('StockReceipts.CreateStockReceipt') && can('StockReceipts.GetStockReceipts')

  const [search, setSearch] = useState('')
  const [severityFilter, setSeverityFilter] = useState<AlertSeverity>('ALL')
  const [supplierFilter, setSupplierFilter] = useState('ALL')
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('ALL')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string>('')
  const selectedIdRef = useRef('')

  const [formMinSale, setFormMinSale] = useState<string | null>(null)
  const [formMinRental, setFormMinRental] = useState<string | null>(null)

  const alertsQuery = useEditionStockAlertsQuery()
  const suppliersQuery = useSuppliersQuery({ isActive: true }, canReadSuppliers)
  const updateThresholdsMutation = useUpdateEditionThresholdsMutation()

  const dashboard = alertsQuery.data
  const items = useMemo(() => dashboard?.items ?? [], [dashboard?.items])
  const suppliers = useMemo(() => suppliersQuery.data ?? [], [suppliersQuery.data])

  const supplierFilterOptions = useMemo<SelectOption<string>[]>(() => {
    const base: SelectOption<string>[] = [{ value: 'ALL', label: 'NCC: Tất cả' }]
    const seenIds = new Set<string>()
    for (const s of suppliers) {
      seenIds.add(s.id)
      base.push({ value: s.id, label: s.name })
    }
    for (const item of items) {
      if (item.preferredSupplierId && item.preferredSupplierName && !seenIds.has(item.preferredSupplierId)) {
        seenIds.add(item.preferredSupplierId)
        base.push({ value: item.preferredSupplierId, label: item.preferredSupplierName })
      }
    }
    return base
  }, [items, suppliers])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((item) => {
      if (severityFilter !== 'ALL' && item.severity !== severityFilter) return false
      if (supplierFilter !== 'ALL' && item.preferredSupplierId !== supplierFilter) return false
      if (channelFilter === 'SALE' && !item.isSaleLow) return false
      if (channelFilter === 'RENTAL' && !item.isRentalLow) return false
      if (q) {
        const normalizedIsbnQ = q.replace(/[-\s]/g, '')
        const isbnLower = (item.isbn ?? '').toLowerCase()
        return (
          item.titleName.toLowerCase().includes(q) ||
          isbnLower.includes(q) ||
          (normalizedIsbnQ.length > 0 && isbnLower.replace(/[-\s]/g, '').includes(normalizedIsbnQ)) ||
          (item.publisher ?? '').toLowerCase().includes(q)
        )
      }
      return true
    })
  }, [items, search, severityFilter, supplierFilter, channelFilter])

  const { pageItems, currentPage, totalPages } = useMemo(
    () => paginateAlertItems(filteredItems, page, STOCK_ALERTS_PAGE_SIZE),
    [filteredItems, page],
  )

  const selectedEdition = useMemo(
    () => items.find((i) => i.editionId === selectedId) ?? null,
    [items, selectedId],
  )

  const displayMinSale = formMinSale ?? (selectedEdition ? `${selectedEdition.minStockSale}` : '0')
  const displayMinRental = formMinRental ?? (selectedEdition ? `${selectedEdition.minStockRental}` : '0')

  const handleSelectRow = (item: EditionStockAlertItem) => {
    selectedIdRef.current = item.editionId
    setSelectedId(item.editionId)
    setFormMinSale(`${item.minStockSale}`)
    setFormMinRental(`${item.minStockRental}`)
  }

  const handleCloseDetail = () => {
    selectedIdRef.current = ''
    setSelectedId('')
    setFormMinSale(null)
    setFormMinRental(null)
  }

  const handleSaveThresholds = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedEdition || !canConfigureThresholds) return

    const trimmedSale = displayMinSale.trim()
    const trimmedRental = displayMinRental.trim()
    if (!trimmedSale || !trimmedRental) {
      notify.error('Vui lòng nhập đầy đủ cả Tồn an toàn kênh Bán và Tồn an toàn kênh Thuê.')
      return
    }

    if (!/^\d+$/.test(trimmedSale) || !/^\d+$/.test(trimmedRental)) {
      notify.error('Ngưỡng tồn an toàn phải là số nguyên không âm.')
      return
    }

    const parsedSale = Number.parseInt(trimmedSale, 10)
    const parsedRental = Number.parseInt(trimmedRental, 10)
    if (parsedSale > 100_000 || parsedRental > 100_000) {
      notify.error('Ngưỡng tồn an toàn không được vượt quá 100.000 cuốn.')
      return
    }

    const savingEditionId = selectedEdition.editionId
    try {
      const updated = await updateThresholdsMutation.mutateAsync({
        editionId: savingEditionId,
        request: {
          minStockSale: parsedSale,
          minStockRental: parsedRental,
        },
      })
      if (selectedIdRef.current === savingEditionId) {
        setFormMinSale(`${updated.minStockSale}`)
        setFormMinRental(`${updated.minStockRental}`)
      }
      notify.success(`Đã lưu cấu hình ngưỡng tồn cho "${formatEditionDisplay(updated)}".`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể lưu cấu hình ngưỡng tồn.')
    }
  }

  return (
    <WarehouseWorkspace
      action={canCreateReceipt ? (
        <Button onClick={() => navigate(catalogPaths.stockReceipts)} type="button" variant="primary">
          + Lập Phiếu Nhập NCC
        </Button>
      ) : undefined}
      title="Giám sát Cảnh báo tồn kho chạm min"
    >
      {alertsQuery.isError ? (
        <div
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center justify-between gap-3"
          role="alert"
        >
          <span>Không tải được dữ liệu giám sát cảnh báo tồn kho.</span>
          <button
            className="font-bold text-rose-700 underline hover:text-rose-900"
            onClick={() => void alertsQuery.refetch()}
            type="button"
          >
            Thử lại
          </button>
        </div>
      ) : (
        <section className="grid grid-cols-2 gap-5 lg:grid-cols-4">
          <StatCard
            description="Theo cấu hình tồn an toàn kênh Bán và Thuê"
            label="Ấn bản chạm min"
            value={String(dashboard?.alertEditionCount ?? 0)}
            valueColor="amber"
          />
          <StatCard
            description="Cần nhập bổ sung cho kênh Thuê"
            label="Thiếu kho thuê"
            value={String(dashboard?.rentalLowEditionCount ?? 0)}
            valueColor="rose"
          />
          <StatCard
            description={
              dashboard?.latestPendingReceiptCode
                ? `${dashboard.pendingImportEditionCount} ấn bản - ${dashboard.latestPendingReceiptCode}`
                : `${dashboard?.pendingImportEditionCount ?? 0} ấn bản đang ở phiếu nháp`
            }
            label="Đang chờ nhập"
            value={String(dashboard?.pendingImportCopiesCount ?? 0)}
          />
          <StatCard
            description="Theo ngưỡng tồn an toàn kênh Bán và Thuê"
            label="Đề xuất bổ sung"
            value={String(dashboard?.totalSuggestedRestockCount ?? 0)}
          />
        </section>
      )}

      <StockAlertsTableCard
        channelFilter={channelFilter}
        currentPage={currentPage}
        filteredCount={filteredItems.length}
        isError={alertsQuery.isError}
        isLoading={alertsQuery.isLoading}
        onChangeChannelFilter={(val) => {
          setChannelFilter(val)
          setPage(1)
        }}
        onChangePage={setPage}
        onChangeSearch={(val) => {
          setSearch(val)
          setPage(1)
        }}
        onChangeSeverityFilter={(val) => {
          setSeverityFilter(val)
          setPage(1)
        }}
        onChangeSupplierFilter={(val) => {
          setSupplierFilter(val)
          setPage(1)
        }}
        onRetry={() => void alertsQuery.refetch()}
        onSelectRow={handleSelectRow}
        pageItems={pageItems}
        search={search}
        selectedEditionId={selectedEdition?.editionId}
        severityFilter={severityFilter}
        supplierFilter={supplierFilter}
        supplierFilterOptions={supplierFilterOptions}
        totalCount={items.length}
        totalPages={totalPages}
      />

      {selectedEdition && (
        <Dialog
          description={[selectedEdition.isbn, selectedEdition.publisher].filter(Boolean).join(' · ') || undefined}
          onClose={handleCloseDetail}
          size={canConfigureThresholds ? 'lg' : 'md'}
          title={selectedEdition.titleName}
        >
          <div className={`grid items-start gap-6 ${canConfigureThresholds ? 'lg:grid-cols-2' : ''}`}>
            {canConfigureThresholds && (
              <StockAlertThresholdFormCard
                displayMinRental={displayMinRental}
                displayMinSale={displayMinSale}
                isPending={updateThresholdsMutation.isPending}
                onChangeMinRental={setFormMinRental}
                onChangeMinSale={setFormMinSale}
                onSubmit={(e) => void handleSaveThresholds(e)}
                selectedEdition={selectedEdition}
              />
            )}

            <StockAlertRestockSuggestionCard
              onCreateRestockReceipt={canCreateReceipt ? (edition) => navigate(buildRestockReceiptPath(edition)) : undefined}
              selectedEdition={selectedEdition}
            />
          </div>
        </Dialog>
      )}
    </WarehouseWorkspace>
  )
}
