import { useContext, useMemo, useState } from 'react'
import { useCurrentCashSessionQuery } from '../cash-session.hook'
import { ExternalLink, RotateCcw } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/common'
import { MainLayout as AppLayout } from '@/components/layout'
import { AuthContext } from '@/context/AuthProvider'
import { normalizeRoleCode } from '@/features/auth/role'
import { usePermissions } from '@/hooks/usePermissions'
import { canReadAccess, resolveEffectiveScreenAccess } from '@/routes/screen-access.policy'
import { workspacePathFor } from '@/features/workspace/workspace.route'
import { posPaths } from '../pos.route'
import type { PosTab } from '../pos-transaction.type'
import { PosBuybackPanel } from '../components/PosBuybackPanel'
import { PosRentalPanel } from '../components/PosRentalPanel'
import { PosRenewalPanel } from '../components/PosRenewalPanel'
import { PosReturnPanel } from '../components/PosReturnPanel'
import { PosSalePanel } from '../components/PosSalePanel'
import { PosSalesHistoryDrawer } from '../components/PosSalesHistoryDrawer'
import { PosPaymentHistoryDrawer } from '../components/PosPaymentHistoryDrawer'
import { PaymentReconciliationDrawer } from '../components/PaymentReconciliationDrawer'
import { usePaymentReconciliationsQuery } from '../pos-payment.hook'
import { PosWorkspaceTabs } from '../components/PosWorkspaceTabs'
import { getVisiblePosTabs } from '../pos-tabs'

export default function PosWorkspacePage() {
  const navigate = useNavigate()
  const { search } = useLocation()
  const auth = useContext(AuthContext)
  const permissions = usePermissions()
  const roleCode = auth?.session?.user?.roleCode
  const role = normalizeRoleCode(roleCode)
  const permissionStatus = permissions.isError
    ? 'error'
    : permissions.isPending
      ? 'loading'
      : 'ready'
  const visibleTabs = useMemo(
    () => getVisiblePosTabs(roleCode, permissions.permissionCodes, permissionStatus),
    [permissionStatus, permissions.permissionCodes, roleCode],
  )
  const firstVisibleTab = visibleTabs[0]?.id ?? 'buyback'
  const [selectedTab, setSelectedTab] = useState<PosTab>(firstVisibleTab)
  const activeTab = visibleTabs.some((tab) => tab.id === selectedTab) ? selectedTab : firstVisibleTab
  const [saleResetKey, setSaleResetKey] = useState(0)
  const [isSalesHistoryOpen, setIsSalesHistoryOpen] = useState(false)
  const [isPaymentHistoryOpen, setIsPaymentHistoryOpen] = useState(false)
  const [isReconciliationOpen, setIsReconciliationOpen] = useState(false)
  const canViewPayments = permissions.permissionCodes.has('Payments.GetPayments')
  const canReconcile = role === 'ADMIN' && permissions.permissionCodes.has('Payments.GetReconciliations')
  const reconciliationQueue = usePaymentReconciliationsQuery(canReconcile)
  const currentUser = auth?.session?.user
  const canOpenCustomerDisplay = role !== null && canReadAccess(
    resolveEffectiveScreenAccess('posCustomerDisplay', role, permissions.permissionCodes, permissionStatus),
  )
  const canOpenShift = role !== null && canReadAccess(
    resolveEffectiveScreenAccess('posShift', role, permissions.permissionCodes, permissionStatus),
  )
  const canStartSale = visibleTabs.some((tab) => tab.id === 'sale')
  const cashSessionQuery = useCurrentCashSessionQuery(canOpenShift)
  const currentCashSession = cashSessionQuery.data?.session
  const cashSessionLabel = !currentCashSession
    ? (cashSessionQuery.isSuccess ? 'Mở ca két' : 'Ca két')
    : currentCashSession.status === 'OPEN' ? 'Ca két · Đang mở' : 'Ca két · Chờ duyệt chênh lệch'

  const changeTab = (tab: PosTab) => {
    if (visibleTabs.some((candidate) => candidate.id === tab)) setSelectedTab(tab)
  }

  return (
    <AppLayout
      breadcrumbs={[ { label: 'Quầy giao dịch', to: posPaths.root }]}
      currentPath="pos"
      onNavigate={(item) => { const path = workspacePathFor(item, roleCode, permissions.permissionCodes, permissionStatus); if (path) navigate(path) }}
      onSignOut={auth?.signOut}
      pageTitle="Quầy giao dịch"
      actionButton={(canOpenCustomerDisplay || canOpenShift || canStartSale || canReconcile) ? (
        <div className="flex flex-wrap gap-2">
          {canOpenShift && (
            <Button type="button" size="sm" variant="secondary" onClick={() => navigate(posPaths.shift)}>{cashSessionLabel}</Button>
          )}
          {canReconcile && (
            <Button type="button" size="sm" data-testid="open-reconciliation-btn" variant="secondary" onClick={() => setIsReconciliationOpen(true)}>
              Đối soát PayOS
              {reconciliationQueue.data && reconciliationQueue.data.pendingCount > 0 && (
                <span aria-label={`${reconciliationQueue.data.pendingCount} sự kiện chờ đối soát`} className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{reconciliationQueue.data.pendingCount}</span>
              )}
            </Button>
          )}
          {canOpenCustomerDisplay && (
            <a target="_blank" href={posPaths.customerDisplay}>
              <Button type="button" size="sm" variant="secondary" icon={<ExternalLink aria-hidden="true" className="size-3.5" />}>Màn hình chuyển khoản</Button>
            </a>
          )}
          {canStartSale && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setIsSalesHistoryOpen(true)}
            >
              Hóa đơn bán
            </Button>
          )}
          {canViewPayments && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setIsPaymentHistoryOpen(true)}
            >
              Giao dịch thanh toán
            </Button>
          )}
          {canStartSale && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                setSelectedTab('sale')
                setSaleResetKey((value) => value + 1)
              }}
              icon={<RotateCcw aria-hidden="true" className="size-3.5" />}
            >
              Giao dịch mới
            </Button>
          )}
        </div>
      ) : undefined}
      user={currentUser}
    >
      <div className="space-y-4">
        <PosWorkspaceTabs activeTab={activeTab} onChange={changeTab} tabs={visibleTabs} />


        {activeTab === 'sale' && <PosSalePanel key={search} resetSignal={saleResetKey} />}
        {activeTab === 'rental' && <PosRentalPanel />}
        {activeTab === 'renewal' && <PosRenewalPanel />}
        {activeTab === 'return' && <PosReturnPanel />}
        {activeTab === 'buyback' && <PosBuybackPanel />}
      </div>
      <PosSalesHistoryDrawer open={canStartSale && isSalesHistoryOpen} onClose={() => setIsSalesHistoryOpen(false)} />
      <PosPaymentHistoryDrawer open={canViewPayments && isPaymentHistoryOpen} onClose={() => setIsPaymentHistoryOpen(false)} />
      <PaymentReconciliationDrawer open={canReconcile && isReconciliationOpen} onClose={() => setIsReconciliationOpen(false)} />
    </AppLayout>
  )
}
