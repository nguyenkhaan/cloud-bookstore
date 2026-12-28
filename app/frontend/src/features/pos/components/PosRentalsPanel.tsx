import { useContext, useState } from 'react'
import { Badge, Button, Card } from '@/components/common'
import { cn } from '@/lib/cn'
import { AuthContext } from '@/context/AuthProvider'
import { normalizeRoleCode } from '@/features/auth/role'
import { usePermissions } from '@/hooks/usePermissions'
import { useSearchParamState } from '@/hooks/useSearchParamState'
import { canReadAccess, resolveEffectiveScreenAccess } from '@/routes/screen-access.policy'
import { useRentalsQuery } from '../pos-rental.hook'
import { listRentals } from '../pos-rental.service'
import { formatRentalDateTime } from '../pos-rental.utils'
import { formatVnd } from '../pos-transaction.utils'
import { PosRenewalPanel } from './PosRenewalPanel'
import { PosReturnPanel } from './PosReturnPanel'
import { PosScannerField } from './PosScannerField'

type RentalAction = 'return' | 'renew'

/**
 * One place for an open rental (spec A3.4): look the slip up once — by slip number, customer phone or a
 * rented CopyBarcode — then return books or extend on that same slip.
 */
export function PosRentalsPanel() {
  const auth = useContext(AuthContext)
  const permissions = usePermissions()
  const role = normalizeRoleCode(auth?.session?.user?.roleCode)
  const status = permissions.isError ? 'error' : permissions.isPending ? 'loading' : 'ready'
  const canDo = (screenId: 'posReturn' | 'posRenewal') =>
    role !== null && canReadAccess(resolveEffectiveScreenAccess(screenId, role, permissions.permissionCodes, status))
  const actions: { id: RentalAction; label: string }[] = [
    ...(canDo('posReturn') ? [{ id: 'return' as const, label: 'Trả sách' }] : []),
    ...(canDo('posRenewal') ? [{ id: 'renew' as const, label: 'Gia hạn' }] : []),
  ]
  const [actionParam, setActionParam] = useSearchParamState('action')
  const action: RentalAction | undefined = actions.find((candidate) => candidate.id === actionParam)?.id ?? actions[0]?.id

  const [searchTerm, setSearchTerm] = useState('')
  const [slipId, setSlipId] = useState<string | null>(null)
  const listQuery = useRentalsQuery({ status: 'ACTIVE', search: searchTerm || undefined, page: 1, pageSize: 10 })
  const slips = listQuery.data?.items ?? []
  const selected = slips.find((item) => item.id === slipId)

  const handleLookup = async (query: string): Promise<string | undefined> => {
    setSearchTerm(query)
    const result = await listRentals({ status: 'ACTIVE', search: query, page: 1, pageSize: 10 })
    const items = result.items ?? []
    if (items.length === 0) return `Không có phiếu đang thuê khớp “${query}”.`
    if (items.length === 1) setSlipId(items[0].id)
    return undefined
  }

  if (slipId && action) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3">
          <div className="min-w-0 text-xs text-slate-700">
            <span className="font-mono text-sm font-semibold text-slate-900">{selected?.slipNo ?? 'Phiếu thuê'}</span>
            {selected && <span className="ml-2">{selected.customerName}, {selected.customerPhone}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <nav aria-label="Việc với phiếu này" className="flex gap-1 rounded-xl border border-slate-200 p-1">
              {actions.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  aria-current={candidate.id === action ? 'page' : undefined}
                  onClick={() => setActionParam(candidate.id)}
                  className={cn(
                    'min-h-9 rounded-lg px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600',
                    candidate.id === action ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100',
                  )}
                >
                  {candidate.label}
                </button>
              ))}
            </nav>
            <Button type="button" size="sm" variant="secondary" className="min-h-11" onClick={() => setSlipId(null)}>Chọn phiếu khác</Button>
          </div>
        </div>
        {action === 'return'
          ? <PosReturnPanel key={`return-${slipId}`} initialSlipId={slipId} onDone={() => setSlipId(null)} />
          : <PosRenewalPanel key={`renew-${slipId}`} initialSlipId={slipId} onDone={() => setSlipId(null)} />}
      </div>
    )
  }

  return (
    <Card title="Tìm phiếu thuê" bodyClassName="space-y-4">
      <PosScannerField
        label="Mã phiếu / SĐT khách / CopyBarcode đang thuê"
        placeholder="Quét hoặc nhập RENT-…, SĐT hoặc CopyBarcode…"
        hint="Một kết quả thì mở phiếu luôn"
        onScan={handleLookup}
      />
      {actions.length === 0 && <p className="text-xs text-slate-600">Bạn chưa được trả sách hoặc gia hạn.</p>}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Phiếu đang thuê{searchTerm ? ` khớp “${searchTerm}”` : ''} ({listQuery.data?.totalCount ?? slips.length})
        </div>
        {listQuery.isPending && <p className="text-xs text-slate-600" role="status">Đang tải phiếu…</p>}
        {listQuery.isError && (
          <p className="text-xs text-rose-700" role="alert">
            Không tải được danh sách phiếu. <button type="button" className="underline" onClick={() => void listQuery.refetch()}>Thử lại</button>
          </p>
        )}
        {listQuery.isSuccess && slips.length === 0 && <p className="text-xs text-slate-600">Không có phiếu nào đang thuê.</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          {slips.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={actions.length === 0}
              onClick={() => setSlipId(item.id)}
              className="flex min-h-11 flex-col gap-1 rounded-xl border border-slate-200 bg-white p-3 text-left text-xs hover:border-indigo-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:cursor-not-allowed"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-slate-900">{item.slipNo}</span>
                <Badge variant={item.isOverdue ? 'danger' : 'success'} size="xs" dot>{item.isOverdue ? 'Quá hạn' : 'Còn hạn'}</Badge>
              </span>
              <span className="truncate text-slate-700">{item.customerName}, {item.customerPhone}</span>
              <span className="text-[11px] text-slate-500">
                {item.bookCount} cuốn, cọc {formatVnd(item.totalDeposit)}, hạn {formatRentalDateTime(item.latestDueAt)}
              </span>
            </button>
          ))}
        </div>
      </div>
    </Card>
  )
}
