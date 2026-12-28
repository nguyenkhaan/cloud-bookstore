import { useContext } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import { AuthContext } from '@/context/AuthProvider'
import { normalizeRoleCode } from '@/features/auth/role'
import { workspacePaths } from '@/features/workspace/workspace.route'
import { usePermissions } from '@/hooks/usePermissions'
import { canReadAccess, resolveEffectiveScreenAccess } from '@/routes/screen-access.policy'
import { getVisiblePosTabs, isPosTab } from '../pos-tabs'
import { posPaths } from '../pos.route'
import PosWorkspacePage from './PosWorkspacePage'

function useVisiblePosTabs() {
  const auth = useContext(AuthContext)
  const permissions = usePermissions()
  const status = permissions.isError ? 'error' : permissions.isPending ? 'loading' : 'ready'
  const roleCode = auth?.session?.user?.roleCode
  const role = normalizeRoleCode(roleCode)
  const canRead = (screenId: 'posShift' | 'posHistory') => role !== null &&
    canReadAccess(resolveEffectiveScreenAccess(screenId, role, permissions.permissionCodes, status))
  // Without any counter task, fall back to the cash drawer or history, never back to `/pos` (no redirect loop).
  const fallback = canRead('posShift') ? posPaths.cash : canRead('posHistory') ? posPaths.history : workspacePaths.overview
  return { tabs: getVisiblePosTabs(roleCode, permissions.permissionCodes, status), status, fallback }
}

/** `/pos` (and the PayOS return URL `/pos?paymentId=…`) opens the first counter task the user may use. */
export function PosIndexRedirect() {
  const { search } = useLocation()
  const { tabs, status, fallback } = useVisiblePosTabs()
  if (status === 'loading') return null
  const first = tabs[0]?.id
  return <Navigate replace to={first ? `${posPaths.tab(first)}${search}` : fallback} />
}

export default function PosPage() {
  const { tab } = useParams()
  const { search } = useLocation()
  const { tabs, status } = useVisiblePosTabs()
  // Renewal and return now share the "Phiếu thuê" screen (spec A3.4).
  if (tab === 'renewal' || tab === 'return') {
    return <Navigate replace to={`${posPaths.tab('rentals')}?action=${tab === 'renewal' ? 'renew' : 'return'}`} />
  }
  if (!isPosTab(tab)) return <Navigate replace to={`${posPaths.root}${search}`} />
  if (status !== 'loading' && !tabs.some((candidate) => candidate.id === tab)) {
    return <Navigate replace to={`${posPaths.root}${search}`} />
  }
  return <PosWorkspacePage activeTab={tab} visibleTabs={tabs} />
}
