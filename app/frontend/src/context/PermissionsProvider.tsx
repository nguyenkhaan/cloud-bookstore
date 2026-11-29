import { useMemo, type PropsWithChildren } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/auth.hook'
import { getMyPermissions } from '@/features/settings/settings.service'
import type { AuthUser } from './AuthProvider'
import { permissionKeys, PermissionsContext, type PermissionsState } from './PermissionsContext'

function permissionQueryKey(user?: AuthUser) {
  return [...permissionKeys, user?.id, user?.email, user?.roleCode]
}

function toPermissions(query: UseQueryResult<string[], Error>): PermissionsState {
  const permissions = query.data ?? []
  const permissionCodes = new Set(permissions)
  return {
    ...query,
    permissions,
    permissionCodes,
    can: (code) => !query.isError && permissionCodes.has(code),
    canAny: (codes) => !query.isError && codes.some((code) => permissionCodes.has(code)),
  }
}

export function PermissionsProvider({ children }: PropsWithChildren) {
  const { session } = useAuth()
  const user = session?.user
  const query = useQuery<string[]>({
    queryKey: permissionQueryKey(user),
    queryFn: getMyPermissions,
    enabled: !!session,
    staleTime: 0,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  })
  const value = useMemo(() => toPermissions(query), [query])

  return <PermissionsContext.Provider value={value}>{children}</PermissionsContext.Provider>
}
