import { Link } from 'react-router-dom'
import { cn } from '@/lib/cn'
import { useCurrentCashSessionQuery } from '../cash-session.hook'
import { posPaths } from '../pos.route'
import { formatVnd } from '../pos-transaction.utils'

const timeFormatter = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' })

/** Always-visible cash drawer status in the counter header; opens the cash drawer page (spec A2.4). */
export function PosCashBadge({ enabled }: { enabled: boolean }) {
  const query = useCurrentCashSessionQuery(enabled)
  if (!enabled) return null
  const session = query.data?.session
  let tone: 'open' | 'pending' | 'none' = 'none'
  let text = query.isPending ? 'Đang tải két…' : query.isError ? 'Không tải được két' : 'Chưa mở két'
  if (session?.status === 'OPEN') {
    tone = 'open'
    text = `Két mở từ ${timeFormatter.format(new Date(session.openedAt))}, ${formatVnd(session.theoreticalBalance)}`
  } else if (session) {
    tone = 'pending'
    text = 'Két chờ duyệt chênh lệch'
  }
  return (
    <Link
      to={posPaths.cash}
      className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
    >
      <span
        aria-hidden="true"
        className={cn('size-2 rounded-full', tone === 'open' ? 'bg-emerald-500' : tone === 'pending' ? 'bg-amber-500' : 'bg-slate-400')}
      />
      <span className="tabular-nums">{text}</span>
    </Link>
  )
}
