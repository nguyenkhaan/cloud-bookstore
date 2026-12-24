import type { SystemTabKey } from './settings.type'
import { normalizeRoleCode } from '@/features/auth/role'
import { canReadAccess, resolveEffectiveScreenAccess } from '@/routes/screen-access.policy'
import type { AppRole } from '@/features/auth/role'
import type { ScreenId } from '@/routes/screen-access.policy'

export interface SettingsTabDefinition {
  key: SystemTabKey
  label: string
  screenId: ScreenId
}

export const SETTINGS_TABS: readonly SettingsTabDefinition[] = [
  { key: 'rental', label: 'Tham số thuê, trả & khung phạt', screenId: 'settingsRental' },
  { key: 'tiers', label: 'Hạng thành viên & chiết khấu', screenId: 'settingsTiers' },
  { key: 'buyback', label: 'Thu mua', screenId: 'settingsBuyback' },
  { key: 'rbac', label: 'Ma trận phân quyền', screenId: 'settingsRbac' },
  { key: 'integrations', label: 'Tích hợp', screenId: 'settingsIntegrations' },
]

export function getVisibleSettingsTabs(
  roleCode?: string | null,
  permissionCodes: ReadonlySet<string> = new Set<string>(),
  permissionStatus: 'loading' | 'ready' | 'error' = 'ready',
): readonly SettingsTabDefinition[] {
  const role = normalizeRoleCode(roleCode) as AppRole | null
  return SETTINGS_TABS.filter((tab) => canReadAccess(
    resolveEffectiveScreenAccess(tab.screenId, role, permissionCodes, permissionStatus),
  ))
}
