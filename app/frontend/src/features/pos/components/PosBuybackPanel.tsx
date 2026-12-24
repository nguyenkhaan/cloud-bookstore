import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Printer } from 'lucide-react'
import { Button, Card, ConfirmationDialog, TextField } from '@/components/common'
import {
  BarcodeLabelsPrintModal,
  type PrintableBarcodeLabelItem,
} from '@/components/common/BarcodeLabel/BarcodeLabelsPrintModal'
import type { SelectOption } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { usePermissions } from '@/hooks/usePermissions'
import { useBuybackPolicy } from '@/features/settings/settings.hook'
import { useCurrentCashSessionQuery } from '../cash-session.hook'
import { IsbnEditionRegisterModal } from '@/features/catalog/components/IsbnEditionRegisterModal'
import { useEditionsPageQuery, useTitlesPageQuery } from '@/features/catalog/catalog.hook'
import {
  listEditionsByIsbn,
  lookupEditionByIsbn,
} from '@/features/catalog/catalog.service'
import type {
  BookEdition,
  BookTitle,
  IsbnLookupCandidate,
  IsbnLookupResponse,
  MetadataSource,
} from '@/features/catalog/catalog.type'
import { isLikelyIsbn, normalizeIsbnInput } from '@/features/catalog/isbn-lookup.utils'
import { formatVnd } from '../pos-transaction.utils'
import { PosBuybackConfirmDialog } from './buyback/PosBuybackConfirmDialog'
import { PosBuybackEvaluatorCard } from './buyback/PosBuybackEvaluatorCard'
import { PosBuybackLinesTableCard } from './buyback/PosBuybackLinesTableCard'
import { PosBuybackSummarySidebar } from './buyback/PosBuybackSummarySidebar'
import {
  completeCustomerBuyback,
  createCustomerBuyback,
  fetchRecentBuybacks,
  lookupBuybackIsbn,
  requestBuybackReversal,
} from './buyback/pos-buyback.api'
import {
  EXCEED_REASON_OPTIONS,
  exceedsLimit,
  gradePriceRange,
  suggestBuyPrice,
  suggestedRangeLabel,
  printableBuybackLabels,
  type BuybackApprovalStage,
  type BuybackGrade,
  type BuybackLineItem,
  type BuybackPayoutMethod,
  type CustomerBuybackDetailDto,
} from './buyback/pos-buyback.utils'

export type { BuybackLineItem }

export function PosBuybackPanel() {
  const seqRef = useRef(1)
  const { can } = usePermissions()
  const buybackPolicyQuery = useBuybackPolicy(can('Settings.GetBuybackPolicy'))
  const buybackPolicy = buybackPolicyQuery.data
  const singleItemLimit = buybackPolicy?.singleItemApprovalLimit
  const slipTotalLimit = buybackPolicy?.slipTotalApprovalLimit
  const rangeFor = (grade: BuybackGrade) => gradePriceRange(buybackPolicy, grade)
  const cashSessionQuery = useCurrentCashSessionQuery(can('CashSessions.GetCurrent'))
  const openSession = cashSessionQuery.data?.session
  const drawerBefore = openSession?.status === 'OPEN' ? openSession.theoreticalBalance : null
  const canRegisterCatalogEdition = can('Editions.CreateEdition')
  const canCreateTitle = can('BookTitles.CreateTitle')

  const [cachedEditions, setCachedEditions] = useState<BookEdition[]>([])
  const [editionSearch, setEditionSearch] = useState('')
  const [registeredTitles, setRegisteredTitles] = useState<BookTitle[]>([])
  const [recentBuybacks, setRecentBuybacks] = useState<CustomerBuybackDetailDto[]>([])

  const [activeBuybackId, setActiveBuybackId] = useState<string | null>(null)
  const [activeBuybackCode, setActiveBuybackCode] = useState('BUY-NHAP-MOI')
  const [sellerName, setSellerName] = useState('')
  const [sellerPhone, setSellerPhone] = useState('')

  const [selectedEditionId, setSelectedEditionId] = useState('')
  const [isbnQuery, setIsbnQuery] = useState('')
  const [currentTitle, setCurrentTitle] = useState('')
  const [currentAuthorPublisher, setCurrentAuthorPublisher] = useState('')
  const [currentCoverPrice, setCurrentCoverPrice] = useState(0)
  const [isManualEntry, setIsManualEntry] = useState(false)
  const [isLookingUp, setIsLookingUp] = useState(false)
  const [localIsbnMatches, setLocalIsbnMatches] = useState<BookEdition[]>([])
  const [externalLookupResult, setExternalLookupResult] = useState<IsbnLookupResponse | null>(null)
  const [externalSourceBadge, setExternalSourceBadge] = useState<MetadataSource | null>(null)
  const [candidateToRegister, setCandidateToRegister] = useState<IsbnLookupCandidate | null>(null)

  const [selectedGrade, setSelectedGrade] = useState<BuybackGrade>('B')
  const [agreedBuyPrice, setAgreedBuyPrice] = useState(0)
  const [expectedSalePrice, setExpectedSalePrice] = useState(0)

  const [lines, setLines] = useState<BuybackLineItem[]>([])
  const [payoutMethod, setPayoutMethod] = useState<BuybackPayoutMethod>('CASH')
  const [exceedReason, setExceedReason] = useState(EXCEED_REASON_OPTIONS[0].value)
  const [approvalStatus, setApprovalStatus] = useState<BuybackApprovalStage>('DRAFT')
  const [isBusy, setIsBusy] = useState(false)
  const [isConfirmDialogOpen, setIsConfirmDialogOpen] = useState(false)
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false)
  const [isReversalDialogOpen, setIsReversalDialogOpen] = useState(false)
  const [reversalReason, setReversalReason] = useState('')

  const editionsPageQuery = useEditionsPageQuery({
    search: editionSearch.trim() || undefined,
    isActive: true,
    page: 1,
    pageSize: 25,
  })
  const registerTitlesQuery = useTitlesPageQuery(
    { page: 1, pageSize: 100 },
    Boolean(candidateToRegister && canRegisterCatalogEdition),
  )

  const titles = useMemo(() => {
    const merged = new Map<string, BookTitle>()
    for (const t of registeredTitles) merged.set(t.id, t)
    for (const t of registerTitlesQuery.data?.items ?? []) {
      if (!merged.has(t.id)) merged.set(t.id, t)
    }
    return Array.from(merged.values())
  }, [registerTitlesQuery.data?.items, registeredTitles])

  const editions = useMemo(() => {
    const merged = new Map<string, BookEdition>()
    for (const ed of editionsPageQuery.data?.items ?? []) merged.set(ed.id, ed)
    for (const ed of cachedEditions) {
      if (!merged.has(ed.id)) merged.set(ed.id, ed)
    }
    return Array.from(merged.values())
  }, [cachedEditions, editionsPageQuery.data?.items])

  useEffect(() => {
    let active = true
    fetchRecentBuybacks()
      .catch(() => [])
      .then((buybackList) => {
        if (!active) return
        setRecentBuybacks(buybackList)
      })
    return () => {
      active = false
    }
  }, [])

  const titlesById = useMemo(() => {
    const map = new Map<string, BookTitle>()
    for (const t of titles) {
      map.set(t.id, t)
    }
    return map
  }, [titles])

  const editionOptions = useMemo<SelectOption<string>[]>(() => {
    return editions.map((ed) => {
      const t = titlesById.get(ed.titleId)
      const name = t
        ? `${t.name}${t.volumeLabel ? ` (${t.volumeLabel})` : ''}`
        : ed.titleName || 'Đầu sách'
      return {
        value: ed.id,
        label: `${name} - ${ed.isbn ? `ISBN ${ed.isbn}` : 'Chưa có ISBN'}`,
      }
    })
  }, [editions, titlesById])

  const suggestedRangeText = suggestedRangeLabel(currentCoverPrice, rangeFor(selectedGrade))

  const isCurrentItemOverLimit = exceedsLimit(agreedBuyPrice, singleItemLimit)

  const summary = useMemo(() => {
    const totalCopies = lines.length
    const totalPayout = lines.reduce((sum, item) => sum + item.buyPrice, 0)
    const hasOverLimitItem = lines.some((item) => exceedsLimit(item.buyPrice, singleItemLimit))
    const isTotalOverLimit = exceedsLimit(totalPayout, slipTotalLimit)
    const requiresApproval = hasOverLimitItem || isTotalOverLimit
    const drawerAfter = drawerBefore === null ? null : drawerBefore - (payoutMethod === 'CASH' ? totalPayout : 0)
    return {
      totalCopies,
      totalPayout,
      hasOverLimitItem,
      isTotalOverLimit,
      requiresApproval,
      drawerAfter,
    }
  }, [drawerBefore, lines, payoutMethod, singleItemLimit, slipTotalLimit])

  const applyBuybackDetail = (detail: CustomerBuybackDetailDto) => {
    setActiveBuybackId(detail.id)
    setActiveBuybackCode(detail.code)
    setSellerName(detail.sellerName)
    setSellerPhone(detail.sellerPhone)
    setPayoutMethod(detail.payoutMethod)

    if (detail.status === 'COMPLETED') {
      setApprovalStatus('COMPLETED')
    } else if (detail.status === 'APPROVED') {
      setApprovalStatus('APPROVED')
    } else if (detail.status === 'DRAFT') {
      setApprovalStatus('DRAFT')
    } else {
      setApprovalStatus('PENDING')
    }

    const mappedLines: BuybackLineItem[] = []
    for (const l of detail.lines) {
      if (l.barcodes.length > 0) {
        for (const bc of l.barcodes) {
          mappedLines.push({
            id: `${l.id}-${bc}`,
            editionId: l.editionId,
            isbn: l.isbn,
            titleName: l.titleName,
            grade: l.conditionGrade,
            buyPrice: l.agreedBuyPrice,
            expectedSellingPrice: l.expectedSellingPrice,
            barcodePreview: bc,
            needsApproval: l.overSingleLimit,
          })
        }
      } else {
        mappedLines.push({
          id: l.id,
          editionId: l.editionId,
          isbn: l.isbn,
          titleName: l.titleName,
          grade: l.conditionGrade,
          buyPrice: l.agreedBuyPrice,
          expectedSellingPrice: l.expectedSellingPrice,
          barcodePreview:
            detail.status === 'APPROVED' ? 'Đã duyệt → Chờ chi' : 'Chờ duyệt → Sinh mã',
          needsApproval: l.overSingleLimit,
        })
      }
    }
    setLines(mappedLines)
  }

  const handleResetNewBuyback = () => {
    setActiveBuybackId(null)
    setActiveBuybackCode('BUY-NHAP-MOI')
    setSellerName('')
    setSellerPhone('')
    setSelectedEditionId('')
    setIsbnQuery('')
    setCurrentTitle('')
    setCurrentAuthorPublisher('')
    setCurrentCoverPrice(0)
    setAgreedBuyPrice(0)
    setExpectedSalePrice(0)
    setLocalIsbnMatches([])
    setExternalLookupResult(null)
    setExternalSourceBadge(null)
    setCandidateToRegister(null)
    setApprovalStatus('DRAFT')
    setLines([])
    notify.success('Đã tạo phiếu thu mua mới (trống). Hãy quét ISBN hoặc chọn sách để định giá.')
  }

  const populateFromLocalEdition = (ed: BookEdition, titleOverride?: BookTitle | null) => {
    const t = titleOverride ?? titlesById.get(ed.titleId)
    const cover = ed.coverPrice > 0 ? ed.coverPrice : 0
    const suggested = suggestBuyPrice(cover, rangeFor(selectedGrade))

    setSelectedEditionId(ed.id)
    setCachedEditions((prev) => (prev.some((item) => item.id === ed.id) ? prev : [ed, ...prev]))
    setCurrentTitle(
      t ? `${t.name}${t.volumeLabel ? ` - ${t.volumeLabel}` : ''}` : ed.titleName || 'Đầu sách',
    )
    setCurrentAuthorPublisher([t?.author, ed.publisher].filter(Boolean).join(' - ') || 'NXB')
    setCurrentCoverPrice(cover)
    setIsbnQuery(ed.isbn ?? '')
    setAgreedBuyPrice(suggested)
    setExpectedSalePrice(0)
    setExternalSourceBadge(ed.metadataSource ?? null)
  }

  const handleSelectEditionOption = (editionId: string) => {
    setSelectedEditionId(editionId)
    const ed =
      editions.find((e) => e.id === editionId) ??
      localIsbnMatches.find((e) => e.id === editionId)
    if (!ed) return
    populateFromLocalEdition(ed)
  }

  const handleApplyExternalCandidate = (candidate: IsbnLookupCandidate) => {
    const cover =
      candidate.suggestedCoverPriceVnd != null && candidate.suggestedCoverPriceVnd > 0
        ? candidate.suggestedCoverPriceVnd
        : 0
    const suggested = suggestBuyPrice(cover, rangeFor(selectedGrade))

    setSelectedEditionId('')
    setIsbnQuery(candidate.isbn13 || candidate.isbn10 || isbnQuery.trim())
    setCurrentTitle(candidate.title)
    setCurrentAuthorPublisher(
      [candidate.authors.join(', '), candidate.publisher, candidate.publishYear]
        .filter(Boolean)
        .join(' - '),
    )
    setCurrentCoverPrice(cover)
    setAgreedBuyPrice(suggested)
    setExpectedSalePrice(0)
    setExternalSourceBadge(candidate.source)

    if (cover === 0) {
      setIsManualEntry(true)
      notify.success('Đã điền thông tin từ nguồn ngoài. Chưa có giá bìa VNĐ, vui lòng nhập giá bìa tham chiếu.')
    } else {
      notify.success(`Đã áp dụng gợi ý "${candidate.title}" (Giá bìa ${formatVnd(cover)}).`)
    }
  }

  const handleSelectGrade = (grade: BuybackGrade) => {
    setSelectedGrade(grade)
    const suggested = suggestBuyPrice(currentCoverPrice, rangeFor(grade))
    setAgreedBuyPrice(suggested)
  }

  const handleIsbnLookup = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const clean = isbnQuery.trim()
    if (!clean) return

    setIsLookingUp(true)
    setExternalSourceBadge(null)
    try {
      if (isLikelyIsbn(clean)) {
        const normalized = normalizeIsbnInput(clean)
        const [localMatches, external] = await Promise.all([
          listEditionsByIsbn(normalized).catch(() => [] as BookEdition[]),
          lookupEditionByIsbn(normalized).catch(
            (): IsbnLookupResponse => ({
              isbn: clean,
              normalizedIsbn: normalized,
              source: null,
              fallbackUsed: true,
              providerUnavailable: true,
              warningMessage:
                'Dịch vụ tra cứu Google Books / Open Library tạm thời không khả dụng. Vui lòng nhập thông tin thủ công.',
              candidates: [],
            }),
          ),
        ])

        setLocalIsbnMatches(localMatches)
        setExternalLookupResult(external)

        if (localMatches.length === 1) {
          populateFromLocalEdition(localMatches[0])
          notify.success(`Đã tìm thấy ấn bản nội bộ khớp ISBN ${normalized}.`)
        } else if (localMatches.length > 1) {
          setSelectedEditionId('')
          notify.success(
            `Tìm thấy ${localMatches.length} ấn bản nội bộ trùng ISBN ${normalized}. Vui lòng chọn đúng ấn bản.`,
          )
        } else if (external.candidates.length > 0) {
          setSelectedEditionId('')
          notify.success(
            `Chưa có trong kho. Tìm thấy ${external.candidates.length} gợi ý từ Google Books / Open Library.`,
          )
        } else {
          setSelectedEditionId('')
          setIsManualEntry(true)
          notify.success('Không tìm thấy sách khớp ISBN này. Đã mở form nhập tay để định giá.')
        }
        return
      }

      setLocalIsbnMatches([])
      setExternalLookupResult(null)
      const found = await lookupBuybackIsbn(clean)
      setSelectedEditionId(found.editionId)
      setCurrentTitle(found.titleName)
      setCurrentAuthorPublisher(
        [found.author, found.publisher, found.publishYear].filter(Boolean).join(' - ') || 'Ấn bản kho',
      )
      setCurrentCoverPrice(found.coverPrice)
      const suggested = suggestBuyPrice(found.coverPrice, rangeFor(selectedGrade))
      setAgreedBuyPrice(suggested)
      setExpectedSalePrice(0)
      notify.success(`Đã tra cứu từ DB: "${found.titleName}" (Giá bìa ${formatVnd(found.coverPrice)}).`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không tìm thấy ISBN trong danh mục.')
    } finally {
      setIsLookingUp(false)
    }
  }

  const handleAddEvaluatedBook = () => {
    if (!selectedEditionId) {
      notify.error('Vui lòng chọn ấn bản hiện có hoặc đăng ký ấn bản mới trước khi thêm vào phiếu thu mua (PDR-005).')
      return
    }
    if (!currentTitle.trim()) {
      notify.error('Vui lòng quét ISBN hoặc nhập tên sách trước khi thêm.')
      return
    }
    if (agreedBuyPrice <= 0) {
      notify.error('Vui lòng nhập Giá thỏa thuận thực tế (> 0đ) trước khi thêm.')
      return
    }
    const overLimit = exceedsLimit(agreedBuyPrice, singleItemLimit)
    const seq = seqRef.current++
    const newItem: BuybackLineItem = {
      id: `bb-${seq}`,
      editionId: selectedEditionId,
      isbn: isbnQuery.trim() || null,
      titleName: currentTitle.trim(),
      grade: selectedGrade,
      buyPrice: agreedBuyPrice,
      expectedSellingPrice: expectedSalePrice > 0 ? expectedSalePrice : 0,
      barcodePreview: overLimit ? 'Chờ duyệt → Sinh mã' : 'Chờ chi tiền → Sinh mã',
      needsApproval: overLimit,
    }
    setLines((prev) => [newItem, ...prev])
    notify.success(`Đã thêm "${newItem.titleName}" vào danh sách thu mua.`)
  }

  const handleUpdateLine = (id: string, patch: Partial<BuybackLineItem>) => {
    setLines((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        const updated = { ...item, ...patch }
        updated.needsApproval = exceedsLimit(updated.buyPrice, singleItemLimit)
        return updated
      }),
    )
  }

  const handleRemoveLine = (id: string) => {
    setLines((prev) => prev.filter((item) => item.id !== id))
  }

  const refreshRecentList = async () => {
    const list = await fetchRecentBuybacks().catch(() => null)
    if (list) setRecentBuybacks(list)
  }

  const handleRequestApproval = async () => {
    if (!sellerName.trim() || !sellerPhone.trim()) {
      notify.error('Thiếu người bán: Bắt buộc nhập họ tên và số điện thoại (BR-BUY-001).')
      return
    }
    if (lines.length === 0) {
      notify.error('Phiếu thu mua cần ít nhất 1 cuốn sách.')
      return
    }
    if (lines.some((l) => !l.editionId)) {
      notify.error('Có dòng sách chưa gắn ấn bản hợp lệ. Vui lòng chọn hoặc đăng ký ấn bản trước khi gửi duyệt.')
      return
    }

    setIsBusy(true)
    try {
      const created = await createCustomerBuyback({
        sellerName: sellerName.trim(),
        sellerPhone: sellerPhone.trim(),
        payoutMethod,
        exceedReason,
        completeImmediately: false,
        lines: lines.map((l) => ({
          editionId: l.editionId,
          isbn: l.isbn,
          titleName: l.titleName,
          conditionGrade: l.grade,
          agreedBuyPrice: l.buyPrice,
          expectedSellingPrice: l.expectedSellingPrice,
          quantity: 1,
        })),
      })

      applyBuybackDetail(created)
      await refreshRecentList()

      if (created.status === 'APPROVED') {
        notify.success(
          `Đã lập phiếu ${created.code}; giá thu mua đã được duyệt.`,
        )
      } else {
        notify.success(`Đã gửi phiếu thu mua ${created.code} sang Trung tâm Phê duyệt!`)
      }
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể gửi phiếu thu mua.')
    } finally {
      setIsBusy(false)
    }
  }

  const handleOpenCompleteConfirm = () => {
    if (!sellerName.trim() || !sellerPhone.trim()) {
      notify.error('Thiếu người bán: Bắt buộc họ tên và số điện thoại trước khi lập phiếu (BR-BUY-001).')
      return
    }
    if (lines.length === 0) {
      notify.error('Phiếu thu mua cần ít nhất 1 cuốn sách.')
      return
    }
    if (lines.some((l) => !l.editionId)) {
      notify.error('Có dòng sách chưa gắn ấn bản hợp lệ. Vui lòng chọn hoặc đăng ký ấn bản trước khi chi tiền.')
      return
    }
    setIsConfirmDialogOpen(true)
  }

  const handleCompleteBuyback = async () => {
    if (!sellerName.trim() || !sellerPhone.trim()) {
      notify.error('Thiếu người bán: Bắt buộc họ tên và số điện thoại trước khi lập phiếu (BR-BUY-001).')
      return
    }
    if (lines.length === 0) {
      notify.error('Phiếu thu mua cần ít nhất 1 cuốn sách.')
      return
    }
    if (lines.some((l) => !l.editionId)) {
      notify.error('Có dòng sách chưa gắn ấn bản hợp lệ. Vui lòng chọn hoặc đăng ký ấn bản trước khi chi tiền.')
      return
    }

    setIsBusy(true)
    try {
      let detail: CustomerBuybackDetailDto
      if (activeBuybackId) {
        detail = await completeCustomerBuyback(activeBuybackId, {
          payoutMethod,
          note: exceedReason,
        })
      } else {
        detail = await createCustomerBuyback({
          sellerName: sellerName.trim(),
          sellerPhone: sellerPhone.trim(),
          payoutMethod,
          exceedReason,
          completeImmediately: true,
          lines: lines.map((l) => ({
            editionId: l.editionId,
            isbn: l.isbn,
            titleName: l.titleName,
            conditionGrade: l.grade,
            agreedBuyPrice: l.buyPrice,
            expectedSellingPrice: l.expectedSellingPrice,
            quantity: 1,
          })),
        })
      }

      setIsConfirmDialogOpen(false)
      applyBuybackDetail(detail)
      await refreshRecentList()
      notify.success(
        `Đã hoàn tất phiếu ${detail.code}, chi ${formatVnd(detail.totalAmount)} (${detail.paymentNo ?? payoutMethod}) và sinh ${detail.generatedCopyCount} mã CopyBarcode ở trạng thái chờ kho định giá.`,
      )
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể hoàn tất phiếu thu mua.')
    } finally {
      setIsBusy(false)
    }
  }

  const handleRequestBuybackReversal = async () => {
    if (!activeBuybackId) return
    const trimmed = reversalReason.trim()
    if (!trimmed) {
      notify.error('Vui lòng nhập lý do đảo phiếu thu mua.')
      return
    }
    setIsBusy(true)
    try {
      const result = await requestBuybackReversal(activeBuybackId, trimmed)
      setReversalReason('')
      setIsReversalDialogOpen(false)
      notify.success(`Đã gửi yêu cầu đảo phiếu thu mua ${result.referenceCode} tới hàng chờ phê duyệt Admin.`)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Không thể gửi yêu cầu đảo phiếu thu mua.')
    } finally {
      setIsBusy(false)
    }
  }

  const printableLabels = useMemo<PrintableBarcodeLabelItem[]>(() => printableBuybackLabels(lines, approvalStatus), [lines, approvalStatus])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Thu mua sách cũ từ khách hàng</h2>
        </div>

        <div className="flex items-center gap-2">
          <Button
            icon={<Plus className="h-4 w-4" />}
            onClick={handleResetNewBuyback}
            type="button"
            variant="ghost"
          >
            Phiếu thu mua mới
          </Button>
          <Button
            disabled={approvalStatus !== 'COMPLETED' || printableLabels.length === 0}
            icon={<Printer className="h-4 w-4" />}
            onClick={() => setIsPrintModalOpen(true)}
            type="button"
            variant="outline"
          >
            In hàng loạt mã Barcode độc bản
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_330px] items-start">
        <div className="min-w-0 space-y-6">
          <Card bodyClassName="space-y-4" padding="lg">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Thông tin người bán bắt buộc</h3>
              <span className="text-xs text-slate-400">---</span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Họ tên người bán *"
                onChange={(e) => setSellerName(e.target.value)}
                placeholder="Nhập họ tên người bán..."
                required
                value={sellerName}
              />
              <TextField
                label="Số điện thoại *"
                onChange={(e) => setSellerPhone(e.target.value)}
                placeholder="Nhập số điện thoại..."
                required
                value={sellerPhone}
              />
            </div>
          </Card>

          <PosBuybackEvaluatorCard
            agreedBuyPrice={agreedBuyPrice}
            canRegisterCatalogEdition={canRegisterCatalogEdition}
            currentAuthorPublisher={currentAuthorPublisher}
            currentCoverPrice={currentCoverPrice}
            currentTitle={currentTitle}
            editionOptions={editionOptions}
            expectedSalePrice={expectedSalePrice}
            externalLookupResult={externalLookupResult}
            externalSourceBadge={externalSourceBadge}
            isbnQuery={isbnQuery}
            isCurrentItemOverLimit={isCurrentItemOverLimit}
            isLookingUp={isLookingUp}
            isManualEntry={isManualEntry}
            isSearchingEditions={editionsPageQuery.isFetching}
            localIsbnMatches={localIsbnMatches}
            onAddEvaluatedBook={handleAddEvaluatedBook}
            onApplyExternalCandidate={handleApplyExternalCandidate}
            onChangeAgreedBuyPrice={setAgreedBuyPrice}
            onChangeAuthorPublisher={setCurrentAuthorPublisher}
            onChangeCoverPrice={setCurrentCoverPrice}
            onChangeEditionSearch={setEditionSearch}
            onChangeExpectedSalePrice={setExpectedSalePrice}
            onChangeIsbnQuery={setIsbnQuery}
            onChangeTitle={setCurrentTitle}
            onIsbnLookup={(e) => void handleIsbnLookup(e)}
            onRegisterExternalCandidate={(candidate) => setCandidateToRegister(candidate)}
            onSelectEditionOption={handleSelectEditionOption}
            onSelectGrade={handleSelectGrade}
            onToggleManualEntry={() => setIsManualEntry((prev) => !prev)}
            selectedEditionId={selectedEditionId}
            selectedGrade={selectedGrade}
            suggestedRangeText={suggestedRangeText}
          />

          <PosBuybackLinesTableCard
            activeBuybackId={activeBuybackId}
            lines={lines}
            onRemoveLine={handleRemoveLine}
            onSelectRecentBuyback={applyBuybackDetail}
            onUpdateLine={handleUpdateLine}
            recentBuybacks={recentBuybacks}
          />
        </div>

        <PosBuybackSummarySidebar
          approvalStatus={approvalStatus}
          drawerAfter={summary.drawerAfter}
          drawerBefore={drawerBefore}
          exceedReason={exceedReason}
          isBusy={isBusy}
          onChangeExceedReason={setExceedReason}
          onChangePayoutMethod={setPayoutMethod}
          onCompleteBuyback={handleOpenCompleteConfirm}
          onRequestApproval={() => void handleRequestApproval()}
          onRequestReversal={activeBuybackId && approvalStatus === 'COMPLETED' ? () => setIsReversalDialogOpen(true) : undefined}
          payoutMethod={payoutMethod}
          requiresApproval={summary.requiresApproval}
          policyAvailable={Boolean(buybackPolicy)}
          singleItemLimit={singleItemLimit}
          slipTotalLimit={slipTotalLimit}
          totalCopies={summary.totalCopies}
          totalPayout={summary.totalPayout}
        />
      </div>

      {candidateToRegister && canRegisterCatalogEdition && (
        <IsbnEditionRegisterModal
          canCreateTitle={canCreateTitle}
          initialCandidate={candidateToRegister}
          initialIsbn={isbnQuery.trim()}
          onClose={() => setCandidateToRegister(null)}
          onEditionRegistered={(createdEdition, resolvedTitle) => {
            setRegisteredTitles((prev) =>
              prev.some((t) => t.id === resolvedTitle.id) ? prev : [resolvedTitle, ...prev],
            )
            setCachedEditions((prev) =>
              prev.some((ed) => ed.id === createdEdition.id) ? prev : [createdEdition, ...prev],
            )
            setLocalIsbnMatches([createdEdition])
            setExternalLookupResult(null)
            populateFromLocalEdition(createdEdition, resolvedTitle)
            notify.success(
              `Đã đăng ký ấn bản "${resolvedTitle.name}" vào danh mục và liên kết để thu mua.`,
            )
          }}
          titles={titles}
        />
      )}

      {isConfirmDialogOpen && (
        <PosBuybackConfirmDialog
          buybackCode={activeBuybackCode}
          drawerAfter={summary.drawerAfter}
          drawerBefore={drawerBefore}
          isSubmitting={isBusy}
          lines={lines}
          onClose={() => setIsConfirmDialogOpen(false)}
          onConfirm={() => void handleCompleteBuyback()}
          payoutMethod={payoutMethod}
          sellerName={sellerName.trim()}
          sellerPhone={sellerPhone.trim()}
          totalCopies={summary.totalCopies}
          totalPayout={summary.totalPayout}
        />
      )}

      {isPrintModalOpen && approvalStatus === 'COMPLETED' && printableLabels.length > 0 && (
        <BarcodeLabelsPrintModal
          batchCode={activeBuybackCode}
          items={printableLabels}
          onClose={() => setIsPrintModalOpen(false)}
          title={`In nhãn CopyBarcode sách thu mua (${printableLabels.length} tem)`}
        />
      )}

      {isReversalDialogOpen && activeBuybackId && (
        <ConfirmationDialog
          actions={
            <div className="w-full space-y-3">
              <label className="block text-left text-xs font-medium text-slate-700">
                Lý do đảo phiếu thu mua *
                <textarea
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  placeholder="VD: Nhập nhầm giá mua, khách đổi ý không bán nữa..."
                  rows={2}
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                />
              </label>
              <div className="flex justify-end gap-2">
                <Button onClick={() => setIsReversalDialogOpen(false)} type="button" variant="ghost">
                  Quay lại
                </Button>
                <Button
                  disabled={!reversalReason.trim() || isBusy}
                  loading={isBusy}
                  onClick={() => void handleRequestBuybackReversal()}
                  type="button"
                  variant="danger"
                >
                  Gửi duyệt đảo phiếu
                </Button>
              </div>
            </div>
          }
          message={`Gửi yêu cầu đảo phiếu thu mua ${activeBuybackCode} tới Admin? Khi Admin duyệt, các bản sách sinh ra từ phiếu này sẽ ngừng kinh doanh và phát sinh bút toán thu hồi tiền tương ứng.`}
          onClose={() => setIsReversalDialogOpen(false)}
          title="Yêu cầu đảo phiếu thu mua"
        />
      )}
    </div>
  )
}
