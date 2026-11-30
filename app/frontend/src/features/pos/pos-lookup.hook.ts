import { useQuery } from '@tanstack/react-query'
import { getPosSeriesPicker } from './pos-lookup.service'
import type { PosLookupMode } from './pos-lookup.type'

export function usePosSeriesPickerQuery(seriesId: string | undefined, mode: PosLookupMode, enabled = true) {
  return useQuery({
    queryKey: ['pos', 'series-picker', seriesId, mode],
    queryFn: () => getPosSeriesPicker(seriesId!, mode),
    enabled: enabled && Boolean(seriesId),
  })
}
