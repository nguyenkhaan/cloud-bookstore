import { useState, type ReactNode } from 'react'
import { AlertTriangle, BookOpen } from 'lucide-react'
import type { IsbnLookupCandidate, IsbnLookupResponse } from '../catalog.type'
import { formatVnd } from '../catalog.presentation'
import { metadataSourceLabel } from '../isbn-lookup.utils'

type IsbnCandidateListProps = {
  result: IsbnLookupResponse
  renderActions: (candidate: IsbnLookupCandidate) => ReactNode
  compact?: boolean
}

function CandidateThumbnail({ url, title }: { url?: string | null; title: string }) {
  const [failed, setFailed] = useState(false)

  if (!url || failed) {
    return (
      <div
        aria-hidden="true"
        className="flex h-20 w-14 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-400"
      >
        <BookOpen className="h-5 w-5" />
      </div>
    )
  }

  return (
    <img
      alt={`Ảnh bìa gợi ý ${title}`}
      className="h-20 w-14 shrink-0 rounded-lg border border-slate-200 bg-slate-50 object-cover"
      loading="lazy"
      onError={() => setFailed(true)}
      referrerPolicy="no-referrer"
      src={url}
    />
  )
}

export function IsbnCandidateList({ result, renderActions, compact = false }: IsbnCandidateListProps) {
  const hasCandidates = result.candidates.length > 0

  return (
    <div className="space-y-3" data-testid="isbn-lookup-results">
      {(result.warningMessage || result.providerUnavailable) && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
            result.providerUnavailable
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
          role={result.providerUnavailable ? 'alert' : 'status'}
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="min-w-0 leading-5">
            {result.warningMessage ||
              'Không thể lấy dữ liệu từ Google Books / Open Library. Vui lòng nhập thủ công.'}
          </p>
        </div>
      )}

      {hasCandidates && (
        <ul className="space-y-2.5" aria-label="Danh sách gợi ý từ Google Books và Open Library">
          {result.candidates.map((candidate, idx) => {
            const authors = candidate.authors.length > 0 ? candidate.authors.join(', ') : null
            const isbnDisplay = candidate.isbn13 || candidate.isbn10 || result.normalizedIsbn
            const metaLine = [
              candidate.publisher,
              candidate.publishYear ? String(candidate.publishYear) : null,
              candidate.format,
              candidate.pageCount ? `${candidate.pageCount} trang` : null,
            ]
              .filter(Boolean)
              .join(' · ')

            return (
              <li
                className={`rounded-xl border border-slate-200 bg-white ${
                  compact ? 'p-3' : 'p-3.5'
                } transition hover:border-indigo-200`}
                key={`${candidate.source}-${candidate.externalId ?? isbnDisplay}-${idx}`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                  <div className="flex min-w-0 flex-1 gap-3">
                    <CandidateThumbnail title={candidate.title} url={candidate.coverThumbnailUrl} />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-slate-900 break-words">
                          {candidate.title}
                        </p>
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                            candidate.source === 'GOOGLE_BOOKS'
                              ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {metadataSourceLabel(candidate.source)}
                        </span>
                      </div>
                      {candidate.subtitle && (
                        <p className="text-xs text-slate-500 break-words">{candidate.subtitle}</p>
                      )}
                      {authors && (
                        <p className="text-xs font-medium text-slate-700 break-words">{authors}</p>
                      )}
                      {metaLine && <p className="text-xs text-slate-500">{metaLine}</p>}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                        <span className="font-mono">ISBN {isbnDisplay}</span>
                        {candidate.suggestedCoverPriceVnd != null && candidate.suggestedCoverPriceVnd > 0 && (
                          <span className="font-semibold text-indigo-700">
                            Giá bìa tham khảo: {formatVnd(candidate.suggestedCoverPriceVnd)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 sm:shrink-0 sm:flex-col sm:items-end">
                    {renderActions(candidate)}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
