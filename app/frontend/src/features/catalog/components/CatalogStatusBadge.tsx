import { Badge } from '@/components/common'
import { copyStatusLabel } from '@/lib/status-labels'
import type { CopyStatus } from '../catalog.type'


export function ActiveBadge({ active }: { active: boolean }) {
  return <Badge variant={active ? 'success' : 'neutral'}>{active ? 'Đang dùng' : 'Ngừng dùng'}</Badge>
}

export function CopyStatusBadge({ status }: { status: CopyStatus }) {
  const variant = status === 'AVAILABLE' ? 'success' : status === 'RENTED' ? 'info' : status === 'DAMAGED' ? 'danger' : 'warning'
  return <Badge variant={variant}>{copyStatusLabel(status)}</Badge>
}
