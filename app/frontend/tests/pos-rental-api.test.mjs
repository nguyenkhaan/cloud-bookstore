import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { withPanelParts } from './support/pos-panel-source.mjs'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readSrc = (...parts) => withPanelParts(path.join(...parts), readFileSync(path.join(frontendRoot, 'src', ...parts), 'utf8'))

test('OpenAPI contract and rental service cover all 10 /api/rentals endpoints', () => {
  const contract = readSrc('contract', 'api-contract.ts')
  const service = readSrc('features', 'pos', 'pos-rental.service.ts')

  for (const endpoint of [
    '"/api/rentals"',
    '"/api/rentals/{id}"',
    '"/api/rentals/{id}/lines"',
    '"/api/rentals/{id}/lines/{lineId}"',
    '"/api/rentals/{id}/cancel"',
    '"/api/rentals/{id}/complete"',
    '"/api/rentals/{id}/extensions"',
    '"/api/rentals/{id}/return-quotes"',
    '"/api/rentals/{id}/returns"',
  ]) {
    assert.ok(contract.includes(endpoint), `missing OpenAPI path ${endpoint}`)
  }

  for (const fn of [
    'listRentals',
    'getRentalDetail',
    'createRentalDraft',
    'addRentalLine',
    'removeRentalLine',
    'cancelRentalDraft',
    'completeRental',
    'extendRental',
    'quoteRentalReturn',
    'settleRentalReturn',
  ]) {
    assert.match(service, new RegExp(`export function ${fn}\\(`), `missing service function ${fn}`)
  }
})

test('POS rental, renewal, return, and damage modal use real API hooks instead of hardcoded fixtures', () => {
  const rentalPanel = readSrc('features', 'pos', 'components', 'PosRentalPanel.tsx')
  const renewalPanel = readSrc('features', 'pos', 'components', 'PosRenewalPanel.tsx')
  const returnPanel = readSrc('features', 'pos', 'components', 'PosReturnPanel.tsx')
  const damageModal = readSrc('features', 'pos', 'components', 'DamageReviewModal.tsx')

  for (const [name, source] of [
    ['PosRentalPanel', rentalPanel],
    ['PosRenewalPanel', renewalPanel],
    ['PosReturnPanel', returnPanel],
    ['DamageReviewModal', damageModal],
  ]) {
    assert.doesNotMatch(source, /pos-transaction\.fixture/, `${name} still imports hardcoded fixtures`)
    assert.doesNotMatch(source, /(?:SCR|MOD|DRAWER)-[A-Z]+-\d{2}/, `${name} leaks internal screen code`)
  }

  assert.match(rentalPanel, /useCreateRentalMutation/)
  assert.match(rentalPanel, /useAddRentalLineMutation/)
  assert.match(rentalPanel, /useRemoveRentalLineMutation/)
  assert.match(rentalPanel, /useCancelRentalMutation/)
  assert.match(rentalPanel, /useCompleteRentalMutation/)

  assert.match(renewalPanel, /useRentalsQuery/)
  assert.match(renewalPanel, /useRentalDetailQuery/)
  assert.match(renewalPanel, /useExtendRentalMutation/)

  assert.match(returnPanel, /useReturnQuoteMutation/)
  assert.match(returnPanel, /useSettleReturnMutation/)
  assert.match(damageModal, /approvalsService\.createDamagePenalty/)
  assert.match(damageModal, /approvalsService\.updateDamagePenaltyStatus/)
})
