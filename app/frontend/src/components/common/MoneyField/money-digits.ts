/** "3000000" → "3.000.000" (Vietnamese thousands separator). Empty stays empty. */
export function groupMoneyDigits(digits: string): string {
  const clean = digits.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
  return clean.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/** Whatever was typed or pasted ("3.000.000", "3,000,000 đ") → "3000000". */
export function moneyDigits(raw: string): string {
  return raw.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
}
