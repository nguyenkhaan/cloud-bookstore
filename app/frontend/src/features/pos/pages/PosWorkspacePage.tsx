import { useContext, useEffect, useState } from 'react'
import { Keyboard, RotateCcw } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/common'
import { MainLayout as AppLayout } from '@/components/layout'
import { AuthContext } from '@/context/AuthProvider'
import { normalizeRoleCode } from '@/features/auth/role'
import { workspacePathFor } from '@/features/workspace/workspace.route'
import { usePermissions } from '@/hooks/usePermissions'
import { canReadAccess, resolveEffectiveScreenAccess } from '@/routes/screen-access.policy'
import { useCurrentCashSessionQuery } from '../cash-session.hook'
import { warnNoCashSession } from '../cash-session-toast'
import { PosBuybackPanel } from '../components/PosBuybackPanel'
import { PosCashBadge } from '../components/PosCashBadge'
import { PosRentalPanel } from '../components/PosRentalPanel'
import { PosRentalsPanel } from '../components/PosRentalsPanel'
import { PosSalePanel } from '../components/PosSalePanel'
import { PosShortcutsDialog } from '../components/PosShortcutsDialog'
import { usePosShortcuts } from '../hooks/usePosShortcuts'
import { PosWorkspaceTabs } from '../components/PosWorkspaceTabs'
import type { PosTabDefinition } from '../pos-tabs'
import type { PosTab } from '../pos-transaction.type'
import { posPaths } from '../pos.route'

interface PosWorkspacePageProps {
  activeTab: PosTab
  visibleTabs: readonly PosTabDefinition[]
}

/**
 * Counter tasks share one page; each task has its own URL (`/pos/:tab`). History, cash drawer and the
 * customer display live on their own pages (PDR-012 §5, spec A2.4), so the header keeps two actions.
 */
export default function PosWorkspacePage({ activeTab, visibleTabs }: PosWorkspacePageProps) {
  const navigate = useNavigate()
  const { search } = useLocation()
  const auth = useContext(AuthContext)
  const permissions = usePermissions()
  const roleCode = auth?.session?.user?.roleCode
  const role = normalizeRoleCode(roleCode)
  const permissionStatus = permissions.isError ? 'error' : permissions.isPending ? 'loading' : 'ready'
  const [saleResetKey, setSaleResetKey] = useState(0)
  const [showShortcuts, setShowShortcuts] = useState(false)
  usePosShortcuts(() => setShowShortcuts(true))
  const canOpenCash = role !== null && canReadAccess(
    resolveEffectiveScreenAccess('posShift', role, permissions.permissionCodes, permissionStatus),
  )
  const canStartSale = visibleTabs.some((tab) => tab.id === 'sale')
  const cashQuery = useCurrentCashSessionQuery(canOpenCash)
  const noOpenDrawer = canOpenCash && cashQuery.isSuccess && cashQuery.data?.session?.status !== 'OPEN'
  // Tell the cashier once, as a toast, instead of a banner inside the cart (the header badge stays).
  useEffect(() => {
    if (noOpenDrawer) warnNoCashSession(() => navigate(posPaths.cash))
  }, [noOpenDrawer, navigate])
  const activeLabel = visibleTabs.find((tab) => tab.id === activeTab)?.label ?? 'Quầy giao dịch'

  return (
    <AppLayout
      breadcrumbs={[{ label: 'Quầy giao dịch', to: posPaths.root }, { label: activeLabel }]}
      currentPath="pos"
      onNavigate={(item) => { const path = workspacePathFor(item, roleCode, permissions.permissionCodes, permissionStatus); if (path) navigate(path) }}
      onSignOut={auth?.signOut}
      pageTitle="Quầy giao dịch"
      pageHeaderContent={
        <PosWorkspaceTabs
          activeId={activeTab}
          label="Nghiệp vụ quầy"
          tabs={visibleTabs.map((tab) => ({ id: tab.id, label: tab.label, href: posPaths.tab(tab.id) }))}
        />
      }
      actionButton={(canOpenCash || canStartSale) ? (
        <div className="flex flex-wrap items-center gap-2">
          <PosCashBadge enabled={canOpenCash} />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="min-h-11 min-w-11"
            aria-label="Phím tắt (phím ?)"
            title="Phím tắt (?)"
            onClick={() => setShowShortcuts(true)}
            icon={<Keyboard aria-hidden="true" className="size-4" />}
          />
          {canStartSale && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="min-h-11"
              onClick={() => {
                setSaleResetKey((value) => value + 1)
                if (activeTab !== 'sale') navigate(posPaths.tab('sale'))
              }}
              icon={<RotateCcw aria-hidden="true" className="size-3.5" />}
            >
              Giao dịch mới
            </Button>
          )}
        </div>
      ) : undefined}
      user={auth?.session?.user}
    >
      {activeTab === 'sale' && <PosSalePanel key={search} resetSignal={saleResetKey} />}
      {activeTab === 'rental' && <PosRentalPanel />}
      {activeTab === 'rentals' && <PosRentalsPanel />}
      {activeTab === 'buyback' && <PosBuybackPanel />}
      {showShortcuts && <PosShortcutsDialog onClose={() => setShowShortcuts(false)} />}
    </AppLayout>
  )
}
