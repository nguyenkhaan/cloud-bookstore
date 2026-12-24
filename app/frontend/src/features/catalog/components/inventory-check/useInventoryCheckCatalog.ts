import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type { SelectOption } from '@/components/common'
import { notify } from '@/components/common/Toast'
import {
  useBookCopiesPageQuery,
  useCategoriesQuery,
  useSeriesQuery,
} from '../../catalog.hook'
import { getCopyByBarcode, listBookCopiesPage } from '../../catalog.service'
import type { BookCopyListFilters } from '../../catalog.type'
import {
  INVENTORY_LOOKUP_BATCH_SIZE,
  INVENTORY_LOOKUP_MAX_BATCHES,
  INVENTORY_PAGE_SIZE,
  calculatePageForIndex,
  isLikelyBarcodeSearch,
  toSelectedInventoryCopy,
  toggleSelectedCopy,
  toggleVisibleCopiesSelection,
  upsertSelectedCopy,
  type InventoryAvailabilityFilter,
  type InventoryStatusFilter,
  type SelectedInventoryCopy,
} from './inventory-check.utils'

async function locateCopyPageInCatalog(
  baseFilters: Omit<BookCopyListFilters, 'page' | 'pageSize'>,
  targetCopyId: string,
): Promise<number | null> {
  for (let batchPage = 1; batchPage <= INVENTORY_LOOKUP_MAX_BATCHES; batchPage++) {
    const batch = await listBookCopiesPage({
      ...baseFilters,
      page: batchPage,
      pageSize: INVENTORY_LOOKUP_BATCH_SIZE,
    })
    const localIndex = batch.items.findIndex((item) => item.id === targetCopyId)
    if (localIndex >= 0) {
      const globalIndex = (batchPage - 1) * INVENTORY_LOOKUP_BATCH_SIZE + localIndex
      return calculatePageForIndex(globalIndex, INVENTORY_PAGE_SIZE)
    }
    if (!batch.hasNextPage || batch.items.length === 0) {
      return null
    }
  }
  return null
}

export function useInventoryCheckCatalog() {
  const [scanInput, setScanInput] = useState('')
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState('')
  const [lastScannedCopyId, setLastScannedCopyId] = useState<string | null>(null)

  const [searchTerm, setSearchTerm] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [seriesFilter, setSeriesFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<InventoryStatusFilter>('')
  const [availabilityFilter, setAvailabilityFilter] = useState<InventoryAvailabilityFilter>('')
  const [page, setPage] = useState(1)
  const [showSelectedOnly, setShowSelectedOnly] = useState(false)
  const [selectedMap, setSelectedMap] = useState<Record<string, SelectedInventoryCopy>>({})

  const [seriesSearch, setSeriesSearch] = useState('')
  const categoriesQuery = useCategoriesQuery()
  const seriesQuery = useSeriesQuery(seriesSearch.trim())

  const trimmedSearch = searchTerm.trim()
  const catalogFilterBase = useMemo<Omit<BookCopyListFilters, 'page' | 'pageSize'>>(() => ({
    copyBarcode: trimmedSearch && isLikelyBarcodeSearch(trimmedSearch) ? trimmedSearch : undefined,
    name: trimmedSearch && !isLikelyBarcodeSearch(trimmedSearch) ? trimmedSearch : undefined,
    categoryId: categoryFilter || undefined,
    seriesId: seriesFilter || undefined,
    status: statusFilter || undefined,
    availability: availabilityFilter || undefined,
  }), [availabilityFilter, categoryFilter, seriesFilter, statusFilter, trimmedSearch])

  const copiesQuery = useBookCopiesPageQuery(
    {
      ...catalogFilterBase,
      page,
      pageSize: INVENTORY_PAGE_SIZE,
    },
    !showSelectedOnly,
  )

  const categoryOptions = useMemo<SelectOption<string>[]>(() => {
    const list = categoriesQuery.data ?? []
    return [{ value: '', label: 'Thể loại: Tất cả' }, ...list.map((c) => ({ value: c.id, label: c.name }))]
  }, [categoriesQuery.data])

  const seriesOptions = useMemo<SelectOption<string>[]>(() => {
    const list = seriesQuery.data ?? []
    return [{ value: '', label: 'Bộ sách: Tất cả' }, ...list.map((s) => ({ value: s.id, label: s.name }))]
  }, [seriesQuery.data])

  const catalogPage = copiesQuery.data
  const catalogPageItems = catalogPage?.items

  const effectiveSelectedMap = useMemo(() => {
    if (!catalogPageItems || catalogPageItems.length === 0 || Object.keys(selectedMap).length === 0) {
      return selectedMap
    }
    let changed = false
    const next = { ...selectedMap }
    for (const item of catalogPageItems) {
      const existing = next[item.id]
      if (!existing) continue
      const fresh = toSelectedInventoryCopy(item)
      if (
        existing.status !== fresh.status ||
        existing.shelfCode !== fresh.shelfCode ||
        existing.sellingPrice !== fresh.sellingPrice ||
        existing.availability !== fresh.availability
      ) {
        next[item.id] = fresh
        changed = true
      }
    }
    return changed ? next : selectedMap
  }, [catalogPageItems, selectedMap])

  const selectedCopies = useMemo(() => Object.values(effectiveSelectedMap), [effectiveSelectedMap])

  const selectedModePaging = useMemo(() => {
    const totalCount = selectedCopies.length
    const totalPages = Math.max(1, Math.ceil(totalCount / INVENTORY_PAGE_SIZE))
    const currentPage = Math.min(page, totalPages)
    const start = (currentPage - 1) * INVENTORY_PAGE_SIZE
    return {
      items: selectedCopies.slice(start, start + INVENTORY_PAGE_SIZE),
      currentPage,
      totalPages,
      totalCount,
    }
  }, [page, selectedCopies])
  const visibleCopies = showSelectedOnly ? selectedModePaging.items : (catalogPage?.items ?? [])
  const visibleTotalCount = showSelectedOnly
    ? selectedModePaging.totalCount
    : (catalogPage?.totalCount ?? visibleCopies.length)
  const visibleTotalPages = showSelectedOnly
    ? selectedModePaging.totalPages
    : Math.max(1, catalogPage?.totalPages ?? 1)
  const visibleCurrentPage = showSelectedOnly
    ? selectedModePaging.currentPage
    : Math.min(page, visibleTotalPages)

  const hasActiveFilters = Boolean(
    trimmedSearch || categoryFilter || seriesFilter || statusFilter || availabilityFilter,
  )

  const handleScanSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const barcode = scanInput.trim()
    if (!barcode || scanning) return

    setScanning(true)
    setScanError('')
    try {
      const copy = await getCopyByBarcode(barcode)
      const { alreadySelected, next } = upsertSelectedCopy(selectedMap, copy)
      setSelectedMap(next)
      setLastScannedCopyId(copy.id)
      setScanInput('')

      if (showSelectedOnly) {
        const nextValues = Object.values(next)
        const idx = nextValues.findIndex((item) => item.id === copy.id)
        if (idx >= 0) {
          setPage(calculatePageForIndex(idx, INVENTORY_PAGE_SIZE))
        }
        notify.success(
          alreadySelected
            ? `Bản sách ${copy.copyBarcode} đã được tick chọn từ trước.`
            : `Đã tự động tick chọn ${copy.copyBarcode}.`,
        )
        return
      }

      const alreadyOnCurrentPage = (catalogPage?.items ?? []).some((item) => item.id === copy.id)
      if (alreadyOnCurrentPage) {
        notify.success(
          alreadySelected
            ? `Bản sách ${copy.copyBarcode} đã được tick chọn từ trước.`
            : `Đã tự động tick chọn ${copy.copyBarcode}.`,
        )
        return
      }

      const pageInCurrentFilter = await locateCopyPageInCatalog(catalogFilterBase, copy.id)
      if (pageInCurrentFilter !== null) {
        setPage(pageInCurrentFilter)
        notify.success(
          `Đã tick chọn ${copy.copyBarcode} và tự chuyển tới trang ${pageInCurrentFilter}.`,
        )
        return
      }

      const archivedStatus: InventoryStatusFilter =
        copy.status === 'SOLD' || copy.status === 'DISPOSED' ? copy.status : ''
      const fallbackFilter: Omit<BookCopyListFilters, 'page' | 'pageSize'> = {
        status: archivedStatus || undefined,
      }
      const fallbackPage = await locateCopyPageInCatalog(fallbackFilter, copy.id)

      setSearchTerm('')
      setCategoryFilter('')
      setSeriesFilter('')
      setAvailabilityFilter('')
      setStatusFilter(archivedStatus)
      setPage(fallbackPage ?? 1)
      notify.success(
        `Đã tick chọn ${copy.copyBarcode} và tự điều chỉnh bộ lọc${
          fallbackPage ? ` (trang ${fallbackPage})` : ''
        } để hiển thị.`,
      )
    } catch (cause) {
      setScanError(cause instanceof Error ? cause.message : 'Không tìm thấy bản sách với mã vạch này.')
    } finally {
      setScanning(false)
    }
  }

  const handleResetFilters = () => {
    setSearchTerm('')
    setCategoryFilter('')
    setSeriesFilter('')
    setStatusFilter('')
    setAvailabilityFilter('')
    setPage(1)
  }

  const clearSelection = () => {
    setSelectedMap({})
    setLastScannedCopyId(null)
  }

  const handleToggleCopy = (copy: Parameters<typeof toggleSelectedCopy>[1]) => {
    setSelectedMap((prev) => toggleSelectedCopy(prev, copy))
  }

  const handleToggleAllVisible = (shouldSelect: boolean) => {
    setSelectedMap((prev) => toggleVisibleCopiesSelection(prev, visibleCopies, shouldSelect))
  }

  return {
    availabilityFilter,
    catalogItems: catalogPage?.items ?? [],
    catalogTotalCount: catalogPage?.totalCount ?? 0,
    categoryFilter,
    categoryOptions,
    clearSelection,
    handleResetFilters,
    handleScanSubmit,
    handleToggleAllVisible,
    handleToggleCopy,
    hasActiveFilters,
    isError: !showSelectedOnly && copiesQuery.isError,
    isFetching: !showSelectedOnly && copiesQuery.isFetching,
    isFetchingSeries: seriesQuery.isFetching,
    isLoading: !showSelectedOnly && copiesQuery.isLoading,
    lastScannedCopyId,
    refetchCopies: () => void copiesQuery.refetch(),
    scanError,
    scanInput,
    scanning,
    searchTerm,
    selectedCopies,
    selectedMap: effectiveSelectedMap,
    seriesFilter,
    seriesOptions,
    setAvailabilityFilter: (val: InventoryAvailabilityFilter) => {
      setAvailabilityFilter(val)
      setPage(1)
    },
    setCategoryFilter: (val: string) => {
      setCategoryFilter(val)
      setPage(1)
    },
    setPage,
    setScanInput,
    setSearchTerm: (val: string) => {
      setSearchTerm(val)
      setPage(1)
    },
    setSeriesFilter: (val: string) => {
      setSeriesFilter(val)
      setPage(1)
    },
    setSeriesSearch,
    setShowSelectedOnly: (next: boolean) => {
      setShowSelectedOnly(next)
      setPage(1)
    },
    setStatusFilter: (val: InventoryStatusFilter) => {
      setStatusFilter(val)
      setPage(1)
    },
    showSelectedOnly,
    statusFilter,
    visibleCopies,
    visibleCurrentPage,
    visibleTotalCount,
    visibleTotalPages,
  }
}
