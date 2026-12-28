import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Spec UX-2026-12-27 A4.6 split each POS panel into a view, a hook with its logic and shared parts.
// Source assertions about "the panel" read all of them together, so their expectations stay unchanged.
const pos = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'features', 'pos')
const COMPANIONS = {
  'PosSalePanel.tsx': ['hooks/usePosSale.ts', 'components/shared/CartLineGroup.tsx'],
  'PosRentalPanel.tsx': ['hooks/usePosRental.ts', 'components/shared/CartLineGroup.tsx'],
  'PosBuybackPanel.tsx': ['hooks/usePosBuyback.ts'],
  'PosReturnPanel.tsx': ['hooks/usePosReturn.ts', 'components/ReturnDeductionsCard.tsx'],
  'PosRenewalPanel.tsx': ['components/RenewalHistoryCard.tsx'],
}

export function withPanelParts(filePath, content) {
  const parts = COMPANIONS[path.basename(String(filePath))]
  if (!parts || !String(filePath).includes(`pos${path.sep}components`) && !String(filePath).includes('pos/components')) return content
  return [content, ...parts.map((part) => readFileSync(path.join(pos, part), 'utf8'))].join('\n')
}
