import { useProvidedPermissions } from '@/context/PermissionsContext'

export { permissionKeys } from '@/context/PermissionsContext'

export function usePermissions() {
  const permissions = useProvidedPermissions()
  if (!permissions) throw new Error('usePermissions phải được dùng bên trong PermissionsProvider')
  return permissions
}
