import { createContext, useContext } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'

export const permissionKeys = ['role-permissions'] as const

export type PermissionsState = UseQueryResult<string[], Error> & {
  permissions: string[]
  permissionCodes: Set<string>
  can: (code: string) => boolean
  canAny: (codes: readonly string[]) => boolean
}

export const PermissionsContext = createContext<PermissionsState | null>(null)

export function useProvidedPermissions() {
  return useContext(PermissionsContext)
}
