/**
 * Permission codes a role receives from `GET /settings/my-permissions` with the default RBAC matrix.
 * Derived from the screen baseline, which mirrors the backend defaults: a readable screen grants its
 * read codes and an updatable screen also grants its update codes.
 */
export function baselineGrants(policy, role) {
  const codes = new Set()
  for (const [screenId, screen] of Object.entries(policy.SCREEN_POLICIES)) {
    if (screen.permissionMode !== 'api') continue
    const level = policy.getBaselineAccess(screenId, role)
    if (level === 'N') continue
    for (const code of screen.readPermissions ?? []) codes.add(code)
    if (level === 'U') for (const code of screen.updatePermissions ?? []) codes.add(code)
  }
  return codes
}
