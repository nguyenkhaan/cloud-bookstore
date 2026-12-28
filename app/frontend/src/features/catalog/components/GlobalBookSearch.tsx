import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SearchIcon } from '@/components/common/Icons'
import { useProvidedPermissions } from '@/context/PermissionsContext'
import { catalogPaths } from '../catalog.route'
import { CatalogApiError, getCopyByBarcode, listEditionsByIsbn } from '../catalog.service'
import { isLikelyIsbn, normalizeIsbnInput } from '../isbn-lookup.utils'

/** A CopyBarcode has letters and digits and no spaces (e.g. BC-000123). */
const COPY_BARCODE_LIKE = /^(?=.*\d)(?=.*[a-z])[a-z0-9-]{4,30}$/i

/**
 * One search box for the catalog (spec A3.8): a CopyBarcode opens the copy, an ISBN opens its edition,
 * anything else searches titles. Hidden for users who cannot read the catalog.
 */
export function GlobalBookSearch() {
  const permissions = useProvidedPermissions()
  const navigate = useNavigate()
  const [value, setValue] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [isSearching, setIsSearching] = useState(false)

  if (!permissions?.permissionCodes.has('BookTitles.GetTitles')) return null
  const canLookupCopy = permissions.permissionCodes.has('BookCopies.GetBookCopyByBarcode')

  const submit = async () => {
    const term = value.trim()
    if (term.length < 2 || isSearching) return
    setMessage(null)
    setIsSearching(true)
    try {
      if (isLikelyIsbn(term)) {
        const editions = await listEditionsByIsbn(normalizeIsbnInput(term))
        if (editions.length === 1) {
          navigate(catalogPaths.editionDetail(editions[0].id))
          setValue('')
          return
        }
      } else if (canLookupCopy && COPY_BARCODE_LIKE.test(term)) {
        try {
          const copy = await getCopyByBarcode(term)
          navigate(catalogPaths.copyDetail(copy.id))
          setValue('')
          return
        } catch (error) {
          if (!(error instanceof CatalogApiError && error.status === 404)) throw error
        }
      }
      navigate(`${catalogPaths.titleList}?q=${encodeURIComponent(term)}`)
      setValue('')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không tìm được.')
    } finally {
      setIsSearching(false)
    }
  }

  return (
    <form
      role="search"
      className="relative hidden md:block"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <label className="sr-only" htmlFor="global-book-search">Tìm sách (CopyBarcode, ISBN hoặc tên)</label>
      <div className="flex min-h-11 w-64 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 focus-within:border-indigo-600 focus-within:ring-3 focus-within:ring-indigo-600/15 lg:w-80">
        <SearchIcon aria-hidden="true" className="shrink-0 text-slate-500" size={16} />
        <input
          id="global-book-search"
          type="search"
          autoComplete="off"
          placeholder="CopyBarcode, ISBN hoặc tên sách…"
          aria-describedby={message ? 'global-book-search-error' : undefined}
          className="w-full min-w-0 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-500"
          value={value}
          disabled={isSearching}
          onChange={(event) => {
            setValue(event.target.value)
            setMessage(null)
          }}
        />
      </div>
      {message && (
        <p id="global-book-search-error" role="alert" className="absolute top-full mt-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-xs text-rose-700 shadow-lg">
          {message}
        </p>
      )}
    </form>
  )
}
