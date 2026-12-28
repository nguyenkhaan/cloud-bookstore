import { useContext, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/common'
import { MainLayout as AppLayout } from '@/components/layout'
import { AuthContext } from '@/context/AuthProvider'
import { normalizeRoleCode } from '@/features/auth/role'
import { workspacePathFor } from '@/features/workspace/workspace.route'
import { usePermissions } from '@/hooks/usePermissions'
import { PaymentReconciliationDrawer } from '../components/PaymentReconciliationDrawer'
import { PosPaymentHistoryDrawer } from '../components/PosPaymentHistoryDrawer'
import { PosSalesHistoryDrawer } from '../components/PosSalesHistoryDrawer'
import { PosWorkspaceTabs } from '../components/PosWorkspaceTabs'
import { usePaymentReconciliationsQuery } from '../pos-payment.hook'
import { posPaths } from '../pos.route'

type HistoryTab = 'sales' | 'payments'

/** One place for past counter transactions: invoices and payments (spec A2.4, replaces two header drawers). */
export default function PosHistoryPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const auth = useContext(AuthContext)
  const permissions = usePermissions()
  const roleCode = auth?.session?.user?.roleCode
  const role = normalizeRoleCode(roleCode)
  const permissionStatus = permissions.isError ? 'error' : permissions.isPending ? 'loading' : 'ready'
  const canViewSales = permissions.permissionCodes.has('Sales.GetSales')
  const canViewPayments = permissions.permissionCodes.has('Payments.GetPayments')
  const canReconcile = role === 'ADMIN' && permissions.permissionCodes.has('Payments.GetReconciliations')
  const reconciliationQueue = usePaymentReconciliationsQuery(canReconcile)
  const [isReconciliationOpen, setIsReconciliationOpen] = useState(false)

  const tabs = [
    ...(canViewSales ? [{ id: 'sales' as const, label: 'Hóa đơn bán' }] : []),
    ...(canViewPayments ? [{ id: 'payments' as const, label: 'Thanh toán' }] : []),
  ]
  const requested = searchParams.get('tab') as HistoryTab | null
  const activeTab: HistoryTab | undefined = tabs.find((tab) => tab.id === requested)?.id ?? tabs[0]?.id
  const pendingReconciliations = reconciliationQueue.data?.pendingCount ?? 0

  return (
    <AppLayout
      breadcrumbs={[{ label: 'Quầy giao dịch', to: posPaths.root }, { label: 'Lịch sử giao dịch' }]}
      currentPath="pos"
      onNavigate={(item) => { const path = workspacePathFor(item, roleCode, permissions.permissionCodes, permissionStatus); if (path) navigate(path) }}
      onSignOut={auth?.signOut}
      pageTitle="Lịch sử giao dịch"
      pageHeaderContent={tabs.length > 1 && activeTab ? (
        <PosWorkspaceTabs
          activeId={activeTab}
          label="Loại giao dịch"
          tabs={tabs.map((tab) => ({ ...tab, href: `${posPaths.history}?tab=${tab.id}` }))}
        />
      ) : undefined}
      actionButton={canReconcile ? (
        <Button type="button" size="sm" variant="secondary" className="min-h-11" onClick={() => setIsReconciliationOpen(true)}>
          Đối soát PayOS
          {pendingReconciliations > 0 && (
            <span aria-label={`${pendingReconciliations} sự kiện chờ đối soát`} className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
              {pendingReconciliations}
            </span>
          )}
        </Button>
      ) : undefined}
      user={auth?.session?.user}
    >
      {activeTab === 'sales' && <PosSalesHistoryDrawer variant="page" />}
      {activeTab === 'payments' && <PosPaymentHistoryDrawer variant="page" />}
      {!activeTab && permissionStatus === 'ready' && (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Bạn chưa được xem lịch sử giao dịch.</p>
      )}
      <PaymentReconciliationDrawer open={canReconcile && isReconciliationOpen} onClose={() => setIsReconciliationOpen(false)} />
    </AppLayout>
  )
}
