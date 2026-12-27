import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

/**
 * A single query-string value used as page state (PDR-012 §5, spec A2.1): refresh, back and shared links
 * keep the same tab. Setting a value pushes a history entry and keeps the other query parameters.
 */
export function useSearchParamState(key: string): [string | null, (next: string) => void] {
  const [params, setParams] = useSearchParams()
  const setValue = useCallback(
    (next: string) => setParams((previous) => {
      const updated = new URLSearchParams(previous)
      updated.set(key, next)
      return updated
    }),
    [key, setParams],
  )
  return [params.get(key), setValue]
}
