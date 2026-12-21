export type PosShiftUiState = 'not-opened' | 'open' | 'closed' | 'variance'
export type CashLedgerViewState = 'empty-ledger' | 'populated'

export type CashDenomination = {
  denomination: number
  noteCount: number
}

export type CashLedgerEntry = import('./cash-session.service').CashEntry

export type PosShiftDisplay = {
  state: PosShiftUiState
  openingCash: number
  theoreticalCash: number
  countedCash: number
  openedBy: string
  openedAt: string
  counterName: string
  denominations: CashDenomination[]
  ledger: CashLedgerEntry[]
}
