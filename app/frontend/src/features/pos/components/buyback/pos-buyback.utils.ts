import type { SelectOption } from '@/components/common'
import type { PrintableBarcodeLabelItem } from '@/components/common/BarcodeLabel/BarcodeLabelsPrintModal'
import type { BuybackPolicyConfig } from '@/features/settings/settings.type'

export type BuybackGrade = 'A' | 'B' | 'C' | 'D'
export type BuybackPayoutMethod = 'CASH' | 'BANK_TRANSFER'
export type BuybackApprovalStage = 'DRAFT' | 'PENDING' | 'APPROVED' | 'COMPLETED'

export type BuybackLineItem = {
  id: string
  editionId?: string | null
  isbn?: string | null
  titleName: string
  grade: BuybackGrade
  buyPrice: number
  expectedSellingPrice: number
  barcodePreview: string
  needsApproval: boolean
}

export function printableBuybackLabels(lines: readonly BuybackLineItem[], stage: BuybackApprovalStage): PrintableBarcodeLabelItem[] {
  if (stage !== 'COMPLETED') return []
  return lines.filter(line => /^BC/i.test(line.barcodePreview) && !/^BC-PREVIEW/i.test(line.barcodePreview)).map(line => ({
    barcode: line.barcodePreview,
    titleName: line.titleName,
    sellingPrice: line.expectedSellingPrice,
    grade: line.grade,
    subtitle: 'Đã sinh trong kho',
  }))
}

export type BuybackIsbnLookupResult = {
  editionId: string
  titleId: string
  titleName: string
  author?: string | null
  publisher?: string | null
  publishYear?: number | null
  isbn?: string | null
  coverPrice: number
  gradeAMinPrice: number
  gradeAMaxPrice: number
  gradeBMinPrice: number
  gradeBMaxPrice: number
  gradeCMinPrice: number
  gradeCMaxPrice: number
  gradeDMinPrice: number
  gradeDMaxPrice: number
}

export type CustomerBuybackLineDto = {
  id: string
  editionId: string
  titleName: string
  isbn?: string | null
  conditionGrade: BuybackGrade
  coverPrice: number
  agreedBuyPrice: number
  expectedSellingPrice: number
  quantity: number
  overSingleLimit: boolean
  barcodes: string[]
  copyStatus?: string | null
}

export type CustomerBuybackDetailDto = {
  id: string
  code: string
  sellerId?: string | null
  sellerName: string
  sellerPhone: string
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'COMPLETED' | 'CANCELLED' | 'REJECTED'
  needsApproval: boolean
  totalAmount: number
  totalCopies: number
  generatedCopyCount: number
  payoutMethod: BuybackPayoutMethod
  paymentNo?: string | null
  cashDrawerBefore?: number | null
  cashDrawerAfter?: number | null
  note?: string | null
  createdBy: string
  createdByName: string
  createdAt: string
  approvedBy?: string | null
  approvedByName?: string | null
  approvedAt?: string | null
  completedAt?: string | null
  lines: CustomerBuybackLineDto[]
}


export const GRADE_OPTIONS: SelectOption<BuybackGrade>[] = [
  { value: 'A', label: 'A' },
  { value: 'B', label: 'B' },
  { value: 'C', label: 'C' },
  { value: 'D', label: 'D' },
]

export const EXCEED_REASON_OPTIONS: SelectOption<string>[] = [
  {
    value: 'Bộ đặc biệt đủ bìa áo, chất lượng tốt, nhu cầu cao.',
    label: 'Bộ đặc biệt đủ bìa áo, chất lượng tốt, nhu cầu cao.',
  },
  {
    value: 'Ấn bản giới hạn đã ngừng in, nhiều khách hỏi thuê.',
    label: 'Ấn bản giới hạn đã ngừng in, nhiều khách hỏi thuê.',
  },
  {
    value: 'Trọn bộ đủ tập không khuyết, tiết kiệm chi phí săn lẻ.',
    label: 'Trọn bộ đủ tập không khuyết, tiết kiệm chi phí săn lẻ.',
  },
]

export const GRADE_META: Record<BuybackGrade, { badgeLabel: string }> = {
  A: { badgeLabel: '[A] 90–99%' },
  B: { badgeLabel: '[B] 70–89%' },
  C: { badgeLabel: '[C] 50–69%' },
  D: { badgeLabel: '[D] <50%' },
}

/** Grade price range from the backend buyback policy (`GET /settings/buyback-policy`), as fractions of cover price. */
export type GradePriceRange = { minPct: number; maxPct: number; warnReject: boolean }

export function gradePriceRange(policy: BuybackPolicyConfig | undefined, grade: BuybackGrade): GradePriceRange | null {
  const rule = policy?.grades.find((item) => item.grade === grade)
  if (!rule) return null
  return { minPct: rule.minPctOfCover / 100, maxPct: rule.maxPctOfCover / 100, warnReject: rule.warnReject }
}

const roundThousand = (value: number) => Math.round(value / 1000) * 1000

/** Midpoint of the grade range; 0 (no suggestion) when the cover price or policy is unknown or the grade warns to reject. */
export function suggestBuyPrice(coverPrice: number, range: GradePriceRange | null): number {
  if (coverPrice <= 0 || !range || range.warnReject) return 0
  return roundThousand(coverPrice * ((range.minPct + range.maxPct) / 2))
}

export function suggestedRangeLabel(coverPrice: number, range: GradePriceRange | null): string {
  if (coverPrice <= 0 || !range) return '—'
  if (range.warnReject) return 'Cân nhắc từ chối'
  const min = roundThousand(coverPrice * range.minPct)
  const max = roundThousand(coverPrice * range.maxPct)
  return `${min.toLocaleString('vi-VN')}–${max.toLocaleString('vi-VN')}đ`
}

/** A missing limit (policy not loaded yet) never flags; the backend re-checks on save. */
export function exceedsLimit(amount: number, limit: number | undefined): boolean {
  return limit !== undefined && amount > limit
}
