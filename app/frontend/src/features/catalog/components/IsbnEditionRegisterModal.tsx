import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { AlertTriangle, BookOpen, Plus, Search } from 'lucide-react'
import { Button, SelectBox, TextField } from '@/components/common'
import type { SelectOption } from '@/components/common'
import { useCreateEditionMutation, useCreateTitleMutation } from '../catalog.hook'
import { formatVnd } from '../catalog.presentation'
import { listEditionsByIsbn, lookupEditionByIsbn } from '../catalog.service'
import type {
  BookEdition,
  BookTitle,
  IsbnLookupCandidate,
  IsbnLookupResponse,
  MetadataSource,
} from '../catalog.type'
import { isLikelyIsbn, metadataSourceLabel, normalizeIsbnInput } from '../isbn-lookup.utils'
import { CatalogDialog } from './CatalogDialog'
import { IsbnCandidateList } from './IsbnCandidateList'

type IsbnEditionRegisterModalProps = {
  onClose: () => void
  titles: BookTitle[]
  canCreateTitle: boolean
  initialIsbn?: string
  initialCandidate?: IsbnLookupCandidate | null
  onSelectLocalEdition?: (edition: BookEdition) => void
  onEditionRegistered: (edition: BookEdition, title: BookTitle) => void
}

type ModalStep = 'search' | 'confirm'

function matchTitleByName(titles: BookTitle[], name: string): BookTitle | undefined {
  const target = name.trim().toLowerCase()
  if (!target) return undefined
  return (
    titles.find((t) => t.name.trim().toLowerCase() === target) ??
    titles.find((t) => t.name.trim().toLowerCase().includes(target) || target.includes(t.name.trim().toLowerCase()))
  )
}

export function IsbnEditionRegisterModal({
  onClose,
  titles,
  canCreateTitle,
  initialIsbn = '',
  initialCandidate = null,
  onSelectLocalEdition,
  onEditionRegistered,
}: IsbnEditionRegisterModalProps) {
  const createTitleMutation = useCreateTitleMutation()
  const createEditionMutation = useCreateEditionMutation()
  const autoSearchedRef = useRef(false)

  const [step, setStep] = useState<ModalStep>(initialCandidate ? 'confirm' : 'search')
  const [isbnQuery, setIsbnQuery] = useState(
    initialIsbn || initialCandidate?.isbn13 || initialCandidate?.isbn10 || '',
  )
  const [isSearching, setIsSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [localMatches, setLocalMatches] = useState<BookEdition[]>([])
  const [externalResult, setExternalResult] = useState<IsbnLookupResponse | null>(null)
  const [hasSearched, setHasSearched] = useState(false)

  const [selectedSource, setSelectedSource] = useState<MetadataSource>(
    initialCandidate?.source ?? 'MANUAL',
  )
  const [previewThumb, setPreviewThumb] = useState<string | null>(
    initialCandidate?.coverThumbnailUrl ?? null,
  )

  const initialMatchedTitle = initialCandidate
    ? matchTitleByName(titles, initialCandidate.title)
    : undefined

  const [titleMode, setTitleMode] = useState<'existing' | 'new'>(() => {
    if (initialMatchedTitle) return 'existing'
    if (initialCandidate && canCreateTitle) return 'new'
    return titles.length > 0 ? 'existing' : 'new'
  })
  const [selectedTitleId, setSelectedTitleId] = useState(
    initialMatchedTitle?.id ?? titles[0]?.id ?? '',
  )
  const [createdTitleCache, setCreatedTitleCache] = useState<BookTitle | null>(null)

  const [newTitleName, setNewTitleName] = useState(initialCandidate?.title ?? '')
  const [newTitleAuthor, setNewTitleAuthor] = useState(initialCandidate?.authors.join(', ') ?? '')
  const [newTitleYear, setNewTitleYear] = useState(
    initialCandidate?.publishYear ? String(initialCandidate.publishYear) : '',
  )
  const [newTitleDescription, setNewTitleDescription] = useState(
    initialCandidate?.description ?? '',
  )

  const [editionIsbn, setEditionIsbn] = useState(
    initialCandidate?.isbn13 || initialCandidate?.isbn10 || initialIsbn || '',
  )
  const [editionPublisher, setEditionPublisher] = useState(initialCandidate?.publisher ?? '')
  const [editionPublishYear, setEditionPublishYear] = useState(
    initialCandidate?.publishYear ? String(initialCandidate.publishYear) : '',
  )
  const [editionStatement, setEditionStatement] = useState('')
  const [printingStatement, setPrintingStatement] = useState('')
  const [editionFormat, setEditionFormat] = useState(initialCandidate?.format ?? '')
  const [coverPrice, setCoverPrice] = useState(
    initialCandidate?.suggestedCoverPriceVnd ? String(initialCandidate.suggestedCoverPriceVnd) : '',
  )
  const [saveError, setSaveError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const availableTitles = useMemo(() => {
    if (!createdTitleCache) return titles
    if (titles.some((t) => t.id === createdTitleCache.id)) return titles
    return [createdTitleCache, ...titles]
  }, [createdTitleCache, titles])

  const titleOptions = useMemo<SelectOption<string>[]>(
    () =>
      availableTitles.map((t) => ({
        value: t.id,
        label: `${t.name}${t.volumeLabel ? ` (${t.volumeLabel})` : ''}${t.author ? ` - ${t.author}` : ''}`,
      })),
    [availableTitles],
  )

  const runSearch = useCallback(async (raw: string) => {
    const cleaned = raw.trim()
    if (!cleaned) {
      setSearchError('Vui lòng nhập mã ISBN-10 hoặc ISBN-13.')
      return
    }

    setSearchError('')
    setIsSearching(true)
    setHasSearched(true)

    try {
      const normalized = normalizeIsbnInput(cleaned)
      const validIsbn = isLikelyIsbn(cleaned)
      const [localList, external] = await Promise.all([
        listEditionsByIsbn(normalized || cleaned).catch(() => [] as BookEdition[]),
        validIsbn
          ? lookupEditionByIsbn(normalized)
          : Promise.resolve<IsbnLookupResponse | null>(null),
      ])

      setLocalMatches(localList)
      setExternalResult(external)
      if (!validIsbn) {
        setSearchError(
          'Mã vừa nhập chưa đúng định dạng/checksum ISBN-10 hoặc ISBN-13. Bạn vẫn có thể chọn ấn bản nội bộ bên dưới hoặc nhập thủ công.',
        )
      }
    } catch (cause) {
      setSearchError(cause instanceof Error ? cause.message : 'Không thể tra cứu ISBN.')
    } finally {
      setIsSearching(false)
    }
  }, [])

  useEffect(() => {
    if (autoSearchedRef.current || initialCandidate || !initialIsbn.trim()) return
    autoSearchedRef.current = true
    void runSearch(initialIsbn)
  }, [initialCandidate, initialIsbn, runSearch])

  const openConfirmStep = (candidate: IsbnLookupCandidate | null) => {
    setSaveError('')
    if (candidate) {
      const matched = matchTitleByName(availableTitles, candidate.title)
      setSelectedSource(candidate.source ?? 'MANUAL')
      setPreviewThumb(candidate.coverThumbnailUrl ?? null)
      setNewTitleName(candidate.title)
      setNewTitleAuthor(candidate.authors.join(', '))
      setNewTitleYear(candidate.publishYear ? String(candidate.publishYear) : '')
      setNewTitleDescription(candidate.description ?? '')
      setEditionIsbn(candidate.isbn13 || candidate.isbn10 || normalizeIsbnInput(isbnQuery))
      setEditionPublisher(candidate.publisher ?? '')
      setEditionPublishYear(candidate.publishYear ? String(candidate.publishYear) : '')
      setEditionFormat(candidate.format ?? '')
      setCoverPrice(candidate.suggestedCoverPriceVnd ? String(candidate.suggestedCoverPriceVnd) : '')
      if (matched) {
        setTitleMode('existing')
        setSelectedTitleId(matched.id)
      } else if (canCreateTitle) {
        setTitleMode('new')
      } else {
        setTitleMode('existing')
      }
    } else {
      setSelectedSource('MANUAL')
      setPreviewThumb(null)
      setEditionIsbn(normalizeIsbnInput(isbnQuery))
      setTitleMode(availableTitles.length > 0 ? 'existing' : 'new')
    }
    setStep('confirm')
  }

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void runSearch(isbnQuery)
  }

  const handleConfirmSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaveError('')

    const numericCoverPrice = Number(coverPrice)
    if (!coverPrice.trim() || !Number.isSafeInteger(numericCoverPrice) || numericCoverPrice < 0) {
      setSaveError('Vui lòng nhập giá bìa hợp lệ (số nguyên không âm).')
      return
    }

    if (titleMode === 'new') {
      if (!canCreateTitle) {
        setSaveError('Bạn không có quyền tạo đầu sách mới. Hãy chọn đầu sách có sẵn.')
        return
      }
      if (!newTitleName.trim()) {
        setSaveError('Vui lòng nhập tên đầu sách mới.')
        return
      }
    } else if (!selectedTitleId) {
      setSaveError('Vui lòng chọn đầu sách để gắn ấn bản.')
      return
    }

    setIsSaving(true)
    try {
      let resolvedTitle: BookTitle | undefined
      let targetTitleId = selectedTitleId

      if (titleMode === 'new') {
        const parsedTitleYear = newTitleYear ? Number(newTitleYear) : null
        resolvedTitle = await createTitleMutation.mutateAsync({
          name: newTitleName.trim(),
          seriesId: null,
          volumeLabel: null,
          author: newTitleAuthor.trim() || null,
          description: newTitleDescription.trim() || null,
          originalPublishYear:
            parsedTitleYear && Number.isInteger(parsedTitleYear) ? parsedTitleYear : null,
        })
        setCreatedTitleCache(resolvedTitle)
        setSelectedTitleId(resolvedTitle.id)
        setTitleMode('existing')
        targetTitleId = resolvedTitle.id
      } else {
        resolvedTitle = availableTitles.find((t) => t.id === selectedTitleId)
      }

      const parsedEditionYear = editionPublishYear ? Number(editionPublishYear) : null
      const createdEdition = await createEditionMutation.mutateAsync({
        titleId: targetTitleId,
        isbn: editionIsbn.trim() || null,
        editionStatement: editionStatement.trim() || null,
        printingStatement: printingStatement.trim() || null,
        format: editionFormat.trim() || null,
        publisher: editionPublisher.trim() || null,
        publishYear:
          parsedEditionYear && Number.isInteger(parsedEditionYear) ? parsedEditionYear : null,
        coverPrice: numericCoverPrice,
        metadataSource: selectedSource,
      })

      const finalTitle: BookTitle = resolvedTitle ?? {
        id: targetTitleId,
        seriesId: null,
        name: createdEdition.titleName ?? newTitleName.trim() ?? 'Đầu sách',
        volumeLabel: null,
        author: null,
        description: null,
        coverImageUrl: null,
        isActive: true,
      }

      onEditionRegistered(createdEdition, finalTitle)
      onClose()
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Không thể lưu ấn bản mới.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <CatalogDialog
      onClose={onClose}
      title={step === 'search' ? 'Tra cứu ISBN (Nội bộ & Google Books)' : 'Xác nhận & Đăng ký ấn bản mới'}
    >
      {step === 'search' ? (
        <div className="space-y-5">
          <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={handleSearchSubmit}>
            <div className="flex-1">
              <TextField
                label="Mã ISBN-10 hoặc ISBN-13"
                maxLength={32}
                onChange={(e) => setIsbnQuery(e.target.value)}
                placeholder="Ví dụ: 9780132350884"
                value={isbnQuery}
              />
            </div>
            <Button
              className="min-h-11 sm:shrink-0"
              icon={<Search aria-hidden="true" className="h-4 w-4" />}
              loading={isSearching}
              type="submit"
            >
              Tra cứu ISBN
            </Button>
          </form>

          {searchError && (
            <div
              className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
              role="alert"
            >
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{searchError}</span>
            </div>
          )}

          {hasSearched && (
            <section className="space-y-2.5" aria-labelledby="local-isbn-matches-heading">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500" id="local-isbn-matches-heading">
                  Ấn bản có sẵn trong danh mục ({localMatches.length})
                </h3>
              </div>

              {localMatches.length > 0 ? (
                <ul className="space-y-2">
                  {localMatches.map((ed) => (
                    <li
                      className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 sm:flex-row sm:items-center sm:justify-between"
                      key={ed.id}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-bold text-slate-900 break-words">
                          {ed.titleName || 'Ấn bản'} {ed.editionStatement ? `- ${ed.editionStatement}` : ''}
                        </p>
                        <p className="text-xs text-slate-600">
                          {[ed.publisher, ed.publishYear, ed.format].filter(Boolean).join(' · ') || 'Chưa cập nhật NXB'}
                        </p>
                        <p className="text-[11px] font-mono text-slate-600">
                          ISBN {ed.isbn || '—'} · Giá bìa {formatVnd(ed.coverPrice)}
                        </p>
                      </div>
                      {onSelectLocalEdition && (
                        <Button
                          className="min-h-11 sm:shrink-0"
                          onClick={() => {
                            onSelectLocalEdition(ed)
                            onClose()
                          }}
                          size="sm"
                          type="button"
                          variant="secondary"
                        >
                          + Thêm vào phiếu
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                  Chưa có ấn bản nào trong kho khớp với ISBN này.
                </p>
              )}
            </section>
          )}

          {externalResult && (
            <section className="space-y-2.5" aria-labelledby="external-isbn-matches-heading">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500" id="external-isbn-matches-heading">
                Gợi ý từ Google Books / Open Library ({externalResult.candidates.length})
              </h3>
              <IsbnCandidateList
                renderActions={(candidate) => (
                  <Button
                    className="min-h-11"
                    onClick={() => openConfirmStep(candidate)}
                    size="sm"
                    type="button"
                  >
                    Chọn & Đăng ký
                  </Button>
                )}
                result={externalResult}
              />
            </section>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
            <Button
              icon={<Plus aria-hidden="true" className="h-4 w-4" />}
              onClick={() => openConfirmStep(null)}
              type="button"
              variant="outline"
            >
              Nhập ấn bản thủ công
            </Button>
            <Button onClick={onClose} type="button" variant="ghost">
              Đóng
            </Button>
          </div>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={(e) => void handleConfirmSubmit(e)}>
          {saveError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800" role="alert">
              {saveError}
            </p>
          )}

          <div className="flex items-start gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 text-xs text-indigo-950">
            {previewThumb ? (
              <img
                alt="Xem trước ảnh bìa tham khảo"
                className="h-16 w-11 shrink-0 rounded border border-indigo-200 object-cover"
                referrerPolicy="no-referrer"
                src={previewThumb}
              />
            ) : (
              <div
                aria-hidden="true"
                className="flex h-16 w-11 shrink-0 items-center justify-center rounded border border-indigo-200 bg-white text-indigo-400"
              >
                <BookOpen className="h-4 w-4" />
              </div>
            )}
            <div className="space-y-1">
              <p className="font-bold">
                Nguồn dữ liệu: {metadataSourceLabel(selectedSource)}
              </p>
              <p className="text-indigo-900/90">
                Vui lòng xác nhận lại NXB, năm xuất bản, lần in, định dạng và giá bìa trước khi lưu. Ảnh bìa tham khảo chỉ để đối chiếu; ảnh lưu chính thức vẫn tải lên qua Cloudinary.
              </p>
            </div>
          </div>

          <section className="space-y-3 rounded-xl border border-slate-200 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                1. Chọn hoặc tạo đầu sách
              </h3>
              {canCreateTitle && (
                <div className="flex gap-1.5" role="group" aria-label="Chế độ đầu sách">
                  <button
                    className={`min-h-9 rounded-lg px-2.5 text-xs font-semibold transition ${
                      titleMode === 'existing'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                    onClick={() => setTitleMode('existing')}
                    type="button"
                  >
                    Đầu sách có sẵn
                  </button>
                  <button
                    className={`min-h-9 rounded-lg px-2.5 text-xs font-semibold transition ${
                      titleMode === 'new'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                    onClick={() => setTitleMode('new')}
                    type="button"
                  >
                    + Tạo đầu sách mới
                  </button>
                </div>
              )}
            </div>

            {titleMode === 'existing' ? (
              <SelectBox
                label="Đầu sách *"
                onChange={setSelectedTitleId}
                options={titleOptions}
                placeholder="Chọn đầu sách trong danh mục..."
                searchPlaceholder="Tìm theo tên đầu sách hoặc tác giả..."
                value={selectedTitleId}
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label="Tên đầu sách *"
                  maxLength={255}
                  onChange={(e) => setNewTitleName(e.target.value)}
                  required
                  value={newTitleName}
                />
                <TextField
                  label="Tác giả"
                  maxLength={255}
                  onChange={(e) => setNewTitleAuthor(e.target.value)}
                  value={newTitleAuthor}
                />
                <TextField
                  label="Năm xuất bản gốc"
                  max="2100"
                  min="1000"
                  onChange={(e) => setNewTitleYear(e.target.value)}
                  type="number"
                  value={newTitleYear}
                />
                <div className="sm:col-span-2">
                  <label
                    className="mb-1 block text-xs font-semibold text-slate-700"
                    htmlFor="isbn-register-title-desc"
                  >
                    Mô tả
                  </label>
                  <textarea
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/15"
                    id="isbn-register-title-desc"
                    onChange={(e) => setNewTitleDescription(e.target.value)}
                    rows={2}
                    value={newTitleDescription}
                  />
                </div>
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-xl border border-slate-200 p-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
              2. Xác nhận thông tin ấn bản
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label="ISBN (không bắt buộc)"
                maxLength={20}
                onChange={(e) => setEditionIsbn(e.target.value)}
                value={editionIsbn}
              />
              <TextField
                label="Năm xuất bản"
                max="2100"
                min="1000"
                onChange={(e) => setEditionPublishYear(e.target.value)}
                type="number"
                value={editionPublishYear}
              />
              <TextField
                label="Nhà xuất bản"
                maxLength={255}
                onChange={(e) => setEditionPublisher(e.target.value)}
                value={editionPublisher}
              />
              <TextField
                label="Định dạng"
                maxLength={100}
                onChange={(e) => setEditionFormat(e.target.value)}
                value={editionFormat}
              />
              <TextField
                label="Ấn bản"
                maxLength={100}
                onChange={(e) => setEditionStatement(e.target.value)}
                placeholder="Ví dụ: Bìa mềm tiếng Việt"
                value={editionStatement}
              />
              <TextField
                label="Lần in / tái bản"
                maxLength={100}
                onChange={(e) => setPrintingStatement(e.target.value)}
                placeholder="Ví dụ: In lần 1 - 2025"
                value={printingStatement}
              />
              <TextField
                label="Giá bìa (đ) *"
                min="0"
                onChange={(e) => setCoverPrice(e.target.value)}
                required
                type="number"
                value={coverPrice}
              />
            </div>
          </section>

          <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-4">
            <Button
              disabled={isSaving}
              onClick={() => setStep('search')}
              type="button"
              variant="ghost"
            >
              Quay lại tìm kiếm
            </Button>
            <div className="flex gap-2">
              <Button disabled={isSaving} onClick={onClose} type="button" variant="outline">
                Hủy
              </Button>
              <Button className="min-h-11" loading={isSaving} type="submit">
                Lưu ấn bản & Dùng ngay
              </Button>
            </div>
          </div>
        </form>
      )}
    </CatalogDialog>
  )
}
