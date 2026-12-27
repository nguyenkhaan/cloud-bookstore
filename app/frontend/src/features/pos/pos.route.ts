import type { PosTab } from './pos-transaction.type'

const posRoot = '/pos'

/** PDR-012 §5: every counter task has its own URL so refresh and back keep the cashier in place. */
export const posPaths = {
  root: posRoot,
  tab: (tab: PosTab) => `${posRoot}/${tab}`,
  cash: `${posRoot}/cash`,
  history: `${posRoot}/history`,
  customerDisplay: `${posRoot}/customer-display`,
  /** Old cash-drawer URL, kept as a redirect for bookmarks and notifications. */
  legacyShift: `${posRoot}/shift`,
} as const
