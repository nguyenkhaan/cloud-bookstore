export const formatVnd = (amount: number) => `${new Intl.NumberFormat('vi-VN').format(amount)}đ`

export const sumBy = <T,>(items: T[], value: (item: T) => number) => items.reduce((total, item) => total + value(item), 0)

export const paymentStatusLabel = {
  idle: 'Chưa thanh toán',
  pending: 'Đang chờ thanh toán',
  success: 'Thanh toán thành công',
  error: 'Thanh toán cần kiểm tra',
} as const

type GroupableLine = { id: string; editionId?: string | null; titleName: string; volumeLabel?: string | null }

export type EditionLineGroup<T extends GroupableLine> = {
  key: string
  editionId: string | null
  titleName: string
  volumeLabel: string | null
  lines: T[]
}

/**
 * Groups cart lines of the same edition into one "× N" row (PDR-012 §3, spec A3.1). Each line is still one
 * physical copy with its own CopyBarcode; groups keep the order in which their first copy was added.
 */
export function groupLinesByEdition<T extends GroupableLine>(lines: readonly T[]): EditionLineGroup<T>[] {
  const groups = new Map<string, EditionLineGroup<T>>()
  for (const line of lines) {
    const key = line.editionId ?? `title:${line.titleName}|${line.volumeLabel ?? ''}`
    const existing = groups.get(key)
    if (existing) existing.lines.push(line)
    else groups.set(key, { key, editionId: line.editionId ?? null, titleName: line.titleName, volumeLabel: line.volumeLabel ?? null, lines: [line] })
  }
  return [...groups.values()]
}

/** "Harry Potter và Phòng chứa Bí mật, Tập 2": a title and its volume read as one name. */
export function bookLabel(titleName: string, volumeLabel?: string | null): string {
  return volumeLabel ? `${titleName}, ${volumeLabel}` : titleName
}
