import { useState } from 'react'
import type { FormEvent } from 'react'
import { AlertTriangle, CheckCircle2, Search } from 'lucide-react'
import { Button, TextField } from '@/components/common'
import type { CloudinaryUploadResultRequest } from '@/features/uploads/upload.type'
import { useLookupEditionByIsbnMutation } from '../catalog.hook'
import { listEditionsByIsbn } from '../catalog.service'
import type {
  BookEdition,
  CreateEditionRequest,
  IsbnLookupCandidate,
  IsbnLookupResponse,
  MetadataSource,
  UpdateEditionRequest,
} from '../catalog.type'
import { isLikelyIsbn, metadataSourceLabel, normalizeIsbnInput } from '../isbn-lookup.utils'
import { CatalogDialog } from './CatalogDialog'
import { CoverUploadField } from './CoverUploadField'
import { IsbnCandidateList } from './IsbnCandidateList'

type Props = {
  onClose: () => void
  onSave: (request: CreateEditionRequest | UpdateEditionRequest) => Promise<void>
  titleId: string
  edition?: BookEdition
}

export function EditionEditorDialog({ onClose, onSave, titleId, edition }: Props) {
  const lookupMutation = useLookupEditionByIsbnMutation()
  const [isbn, setIsbn] = useState(edition?.isbn ?? '')
  const [editionStatement, setEditionStatement] = useState(edition?.editionStatement ?? '')
  const [printingStatement, setPrintingStatement] = useState(edition?.printingStatement ?? '')
  const [publisher, setPublisher] = useState(edition?.publisher ?? '')
  const [publishYear, setPublishYear] = useState(edition?.publishYear?.toString() ?? '')
  const [format, setFormat] = useState(edition?.format ?? '')
  const [coverPrice, setCoverPrice] = useState(edition?.coverPrice?.toString() ?? '')
  const [metadataSource, setMetadataSource] = useState<MetadataSource>(
    edition?.metadataSource ?? 'MANUAL',
  )
  const [previewUrl, setPreviewUrl] = useState(edition?.coverImageUrl ?? '')
  const [imageUpload, setImageUpload] = useState<CloudinaryUploadResultRequest | null>(null)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isUploading, setIsUploading] = useState(false)

  const [lookupError, setLookupError] = useState('')
  const [lookupResult, setLookupResult] = useState<IsbnLookupResponse | null>(null)
  const [localDuplicates, setLocalDuplicates] = useState<BookEdition[]>([])
  const [appliedFromSource, setAppliedFromSource] = useState<MetadataSource | null>(
    edition?.metadataSource && edition.metadataSource !== 'MANUAL' ? edition.metadataSource : null,
  )

  const handleLookupIsbn = async () => {
    const raw = isbn.trim()
    if (!raw) {
      setLookupError('Vui lòng nhập ISBN trước khi tra cứu.')
      return
    }

    const normalized = normalizeIsbnInput(raw)
    if (!isLikelyIsbn(raw)) {
      setLookupError('ISBN chưa đúng định dạng hoặc checksum ISBN-10 / ISBN-13. Bạn vẫn có thể nhập thủ công bên dưới.')
      return
    }

    setLookupError('')
    try {
      const [localMatches, external] = await Promise.all([
        listEditionsByIsbn(normalized).catch(() => [] as BookEdition[]),
        lookupMutation.mutateAsync(normalized),
      ])
      setLocalDuplicates(localMatches.filter((item) => item.id !== edition?.id))
      setLookupResult(external)
    } catch (cause) {
      setLookupResult(null)
      setLookupError(
        cause instanceof Error
          ? `${cause.message} Bạn vẫn có thể nhập thông tin ấn bản thủ công.`
          : 'Không thể tra cứu ISBN. Bạn vẫn có thể nhập thông tin ấn bản thủ công.',
      )
    }
  }

  const handleApplyCandidate = (candidate: IsbnLookupCandidate) => {
    setIsbn(candidate.isbn13 || candidate.isbn10 || normalizeIsbnInput(isbn))
    if (candidate.publisher) setPublisher(candidate.publisher)
    if (candidate.publishYear) setPublishYear(String(candidate.publishYear))
    if (candidate.format) setFormat(candidate.format)
    if (candidate.suggestedCoverPriceVnd != null && candidate.suggestedCoverPriceVnd > 0) {
      setCoverPrice(String(candidate.suggestedCoverPriceVnd))
    }
    const nextSource: MetadataSource = candidate.source ?? 'MANUAL'
    setMetadataSource(nextSource)
    setAppliedFromSource(nextSource)
    setLookupError('')
  }

  const handleRevertManual = () => {
    setMetadataSource('MANUAL')
    setAppliedFromSource(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!coverPrice || Number(coverPrice) < 0 || !Number.isSafeInteger(Number(coverPrice))) {
      setError('Nhập giá bìa hợp lệ.')
      return
    }
    setError('')
    setIsSaving(true)
    try {
      const fields = {
        isbn: isbn.trim() || null,
        editionStatement: editionStatement.trim() || null,
        printingStatement: printingStatement.trim() || null,
        publisher: publisher.trim() || null,
        publishYear: publishYear ? Number(publishYear) : null,
        format: format.trim() || null,
        coverPrice: Number(coverPrice),
        metadataSource,
        imageUpload,
      }
      await onSave(edition ? fields : { ...fields, titleId })
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể lưu ấn bản.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <CatalogDialog onClose={onClose} title={edition ? 'Chỉnh sửa ấn bản' : 'Thêm ấn bản'}>
      <form className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}

        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <TextField
                label="ISBN (không bắt buộc)"
                maxLength={20}
                onChange={(event) => setIsbn(event.target.value)}
                placeholder="Ví dụ: 9780132350884"
                value={isbn}
              />
            </div>
            <Button
              className="min-h-11 sm:shrink-0"
              disabled={isSaving}
              icon={<Search aria-hidden="true" className="h-4 w-4" />}
              loading={lookupMutation.isPending}
              onClick={() => void handleLookupIsbn()}
              type="button"
              variant="secondary"
            >
              Tra cứu Google Books
            </Button>
          </div>

          {lookupError && (
            <div
              className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
              role="alert"
            >
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{lookupError}</span>
            </div>
          )}

          {localDuplicates.length > 0 && (
            <div
              className="flex items-start gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900"
              role="status"
            >
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                ISBN này đã có trên <strong>{localDuplicates.length}</strong> ấn bản khác trong danh mục. Vẫn cho phép lưu nếu đây là lần in/tái bản khác.
              </span>
            </div>
          )}

          {lookupResult && (
            <IsbnCandidateList
              compact
              renderActions={(candidate) => (
                <Button
                  className="min-h-11"
                  onClick={() => handleApplyCandidate(candidate)}
                  size="sm"
                  type="button"
                >
                  Áp dụng gợi ý
                </Button>
              )}
              result={lookupResult}
            />
          )}

          {appliedFromSource && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
              role="status"
            >
              <div className="flex items-start gap-2">
                <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <span>
                  Đã áp dụng gợi ý từ <strong>{metadataSourceLabel(appliedFromSource)}</strong>. Vui lòng kiểm tra lại NXB, năm xuất bản, lần in, định dạng và giá bìa trước khi lưu.
                </span>
              </div>
              <button
                className="font-semibold text-emerald-800 underline underline-offset-2 hover:text-emerald-950"
                onClick={handleRevertManual}
                type="button"
              >
                Chuyển về thủ công
              </button>
            </div>
          )}
        </div>

        <CoverUploadField
          disabled={isSaving}
          imageUrl={previewUrl}
          onBusyChange={setIsUploading}
          onUpload={(upload, url) => {
            setImageUpload(upload)
            setPreviewUrl(url ?? '')
          }}
          ownerType="EDITION_IMAGE"
          title={editionStatement || 'Ấn bản'}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="Năm xuất bản"
            max="2100"
            min="1000"
            onChange={(event) => setPublishYear(event.target.value)}
            type="number"
            value={publishYear}
          />
          <TextField
            label="Định dạng"
            maxLength={100}
            onChange={(event) => setFormat(event.target.value)}
            value={format}
          />
          <TextField
            label="Ấn bản"
            maxLength={100}
            onChange={(event) => setEditionStatement(event.target.value)}
            value={editionStatement}
          />
          <TextField
            label="Lần in / tái bản"
            maxLength={100}
            onChange={(event) => setPrintingStatement(event.target.value)}
            value={printingStatement}
          />
          <TextField
            label="Nhà xuất bản"
            maxLength={255}
            onChange={(event) => setPublisher(event.target.value)}
            value={publisher}
          />
          <TextField
            label="Giá bìa (đ) *"
            min="0"
            onChange={(event) => setCoverPrice(event.target.value)}
            required
            type="number"
            value={coverPrice}
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button onClick={onClose} type="button" variant="ghost">Hủy</Button>
          <Button disabled={isUploading} loading={isSaving} type="submit">
            {edition ? 'Lưu thay đổi' : 'Tạo ấn bản'}
          </Button>
        </div>
      </form>
    </CatalogDialog>
  )
}
