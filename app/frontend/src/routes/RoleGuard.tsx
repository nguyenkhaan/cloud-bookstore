import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { ForbiddenPage } from '@/pages/ForbiddenPage'
import { useAuth } from '@/features/auth/auth.hook'
import { normalizeRoleCode } from '@/features/auth/role'
import { getFirstAllowedWorkspacePath, readableSiblingPathFor } from '@/features/workspace/workspace.route'
import { useScreenAccess } from '@/hooks/useScreenAccess'
import { usePermissions } from '@/hooks/usePermissions'
import type { AppRole } from '@/features/auth/role'
import type { ScreenId } from './screen-access.policy'

export type RoleGuardProps = {
  screenId: ScreenId
  children: ReactNode
}

/**
 * A screen the user cannot open is never rendered. Once the server grants are known the user lands on
 * a readable screen of the same workspace (e.g. another "NCC & Kho" tab), else on their first allowed
 * workspace. The 403 page only remains when the grants failed to load or nothing is readable at all.
 */
export function RoleGuard({ screenId, children }: RoleGuardProps): ReactNode {
  const { pathname } = useLocation()
  const { canRead, isResolving } = useScreenAccess(screenId)
  const { session } = useAuth()
  const permissions = usePermissions()

  if (canRead) return children

  const role = normalizeRoleCode(session?.user?.roleCode) as AppRole | null
  if (!role) return <ForbiddenPage currentPath={pathname} />
  // Wait for the server grants instead of flashing a 403 that may turn into a redirect.
  if (isResolving) return null

  if (!permissions.isError) {
    const target = readableSiblingPathFor(screenId, role, permissions.permissionCodes, 'ready')
      ?? getFirstAllowedWorkspacePath(role, permissions.permissionCodes, 'ready')
    if (target && target !== pathname && target !== '/login') return <Navigate replace to={target} />
  }

  return <ForbiddenPage currentPath={pathname} />
}
