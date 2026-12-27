import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')
function loadMoneyDigits() {
  const code = ts.transpileModule(read('components/common/MoneyField/money-digits.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const exports = {}
  vm.runInNewContext(code, { exports })
  return exports
}

test('opening cash shows dots as it is typed and stores plain digits', () => {
  const { groupMoneyDigits, moneyDigits } = loadMoneyDigits()
  assert.equal(groupMoneyDigits('3000000'), '3.000.000')
  assert.equal(groupMoneyDigits('500'), '500')
  assert.equal(groupMoneyDigits(''), '')
  assert.equal(moneyDigits('3.000.000'), '3000000')
  assert.equal(moneyDigits('3,000,000 đ'), '3000000')
  assert.equal(moneyDigits('0050'), '50')
  assert.equal(moneyDigits('0'), '0')
  const page = read('features/pos/pages/PosShiftPage.tsx')
  assert.match(page, /<MoneyField id="opening-balance"[^>]*value=\{openingBalance\} onValueChange=\{setOpeningBalance\}/)
  assert.doesNotMatch(page, /id="opening-balance"[^>]*type="number"/)
})

test('no open drawer is a single warning toast, not a banner in the cart', () => {
  const toastHelper = read('features/pos/cash-session-toast.ts')
  assert.match(toastHelper, /notify\.warning\(/)
  assert.match(toastHelper, /id: NO_CASH_SESSION_TOAST_ID/)
  const workspace = read('features/pos/pages/PosWorkspacePage.tsx')
  assert.match(workspace, /cashQuery\.data\?\.session\?\.status !== 'OPEN'/)
  assert.match(workspace, /if \(noOpenDrawer\) warnNoCashSession\(\(\) => navigate\(posPaths\.cash\)\)/)
  const hook = read('features/pos/hooks/usePosSale.ts')
  assert.equal((hook.match(/warnNoCashSession\(\(\) => navigate\(posPaths\.cash\)\)/g) ?? []).length, 2)
  assert.doesNotMatch(hook, /needsOpenShift/)
  assert.doesNotMatch(read('features/pos/components/PosSalePanel.tsx'), /Mở két ngay/)
})

test('every money field groups thousands with dots', () => {
  const moneyFields = {
    'features/pos/components/PosPaymentPanel.tsx': /<MoneyField\s+label="Tiền khách đưa"/,
    'features/pos/components/PosReturnPanel.tsx': /<MoneyField\s+label="Tiền khách đưa bổ sung"/,
    'features/pos/components/CashAdjustmentModal.tsx': /<MoneyField id="cash-adjustment-amount"/,
    'features/pos/components/buyback/PosBuybackEvaluatorCard.tsx': /<MoneyField\s+label="Giá bìa tham chiếu"/,
    'features/catalog/components/CopyEditorDialog.tsx': /<MoneyField disabled=\{locked\} label="Giá thuê"/,
    'features/catalog/components/EditionEditorDialog.tsx': /<MoneyField\s+label="Giá bìa \*"/,
    'features/catalog/components/IsbnEditionRegisterModal.tsx': /<MoneyField\s+label="Giá bìa \*"/,
    'features/catalog/components/stock-receipts/BatchSeriesImportModal.tsx': /<MoneyField\s+label="Giá vốn \/ cuốn"/,
    'features/catalog/components/stock-receipts/StockReceiptCatalogCard.tsx': /<MoneyInput\s+aria-label=\{`Giá vốn/,
    'features/catalog/components/stock-receipts/StockReceiptPricingCard.tsx': /<MoneyInput\s+aria-label=\{`Đơn giá thuê/,
    'features/hr/components/AddEmployeeModal.tsx': /<MoneyField\s+hint=\{hourlyRateError\}/,
    'features/hr/components/EditEmployeeModal.tsx': /<MoneyField\s+hint=\{hourlyRateError\}/,
    'features/hr/components/PayrollManualAdjustModal.tsx': /<MoneyInput[\s\S]*?id=\{deductionId\}/,
    'features/hr/components/PayslipAdminReconcilePanel.tsx': /<MoneyInput[\s\S]*?id=\{adjustmentAmountId\}/,
    'features/settings/components/BuybackPolicySettings.tsx': /<MoneyField\s+label="Tổng phiếu vượt"/,
  }
  for (const [file, pattern] of Object.entries(moneyFields)) {
    const source = read(file)
    assert.match(source, pattern, file)
    assert.doesNotMatch(source, /type="number"[^>]*(Giá|giá|Tiền|tiền|Lương)|(Giá|Tiền|Lương)[^>]*type="number"/, `${file} still has a raw number money field`)
  }
})
