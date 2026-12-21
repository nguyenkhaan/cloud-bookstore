export function normalizeIsbnInput(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase()
}

export function isValidIsbn10(normalized: string): boolean {
  if (!/^[0-9]{9}[0-9X]$/.test(normalized)) return false
  let sum = 0
  for (let i = 0; i < 10; i += 1) {
    const ch = normalized[i]
    const digit = i === 9 && ch === 'X' ? 10 : Number(ch)
    sum += digit * (10 - i)
  }
  return sum % 11 === 0
}

export function isValidIsbn13(normalized: string): boolean {
  if (!/^(978|979)[0-9]{10}$/.test(normalized)) return false
  let sum = 0
  for (let i = 0; i < 13; i += 1) {
    const digit = Number(normalized[i])
    sum += i % 2 === 0 ? digit : digit * 3
  }
  return sum % 10 === 0
}

export function isLikelyIsbn(raw: string): boolean {
  const normalized = normalizeIsbnInput(raw)
  return isValidIsbn10(normalized) || isValidIsbn13(normalized)
}

export function metadataSourceLabel(source: 'MANUAL' | 'GOOGLE_BOOKS' | 'OPEN_LIBRARY' | null | undefined): string {
  if (source === 'GOOGLE_BOOKS') return 'Google Books'
  if (source === 'OPEN_LIBRARY') return 'Open Library'
  return 'Nhập thủ công'
}
