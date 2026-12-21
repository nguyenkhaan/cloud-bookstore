import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import type { BreadcrumbItem } from '@/components/common/Breadcrumb'
import { MainLayout } from '@/components/layout'
import { useAuth } from '@/features/auth/auth.hook'
import { workspacePathFor } from '@/features/workspace/workspace.route'
import { usePermissions } from '@/hooks/usePermissions'
import { cn } from '@/lib/cn'
import { catalogPaths } from '../catalog.route'
import { getVisibleWarehouseTabs, isWarehouseTabActive } from '../warehouse-tabs'

type WarehouseWorkspaceProps = {
  action?: ReactNode
  children: ReactNode
  title: string
}

export function WarehouseWorkspace({ action, children, title }: WarehouseWorkspaceProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const { session, signOut } = useAuth()
  const permissions = usePermissions()

  const roleCode = session?.user?.roleCode
  const permissionStatus = permissions.isError
    ? 'error'
    : permissions.isPending
      ? 'loading'
      : 'ready'
  const visibleTabs = getVisibleWarehouseTabs(roleCode, permissions.permissionCodes, permissionStatus)

  const navigateFromSidebar = (item: string) => {
    const path = workspacePathFor(item, roleCode, permissions.permissionCodes, permissionStatus)
    if (path) navigate(path)
  }

  const currentUser = session?.user ?? { name: 'Khách', role: 'Chưa xác thực' }

  const breadcrumbs: BreadcrumbItem[] = [
    { label: 'NCC & Kho', to: catalogPaths.suppliers },
    { label: title },
  ]

  const headerTabs = visibleTabs.length > 0 ? (
    <nav aria-label="Điều hướng NCC và Kho" className="overflow-x-auto border-b border-slate-200">
      <div className="flex min-w-max gap-5">
        {visibleTabs.map((tab) => {
          const isActive = isWarehouseTabActive(location.pathname, tab.path)
          return (
            <Link
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                '-mb-px inline-flex min-h-11 items-center border-b-2 px-1 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2',
                isActive
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900',
              )}
              key={tab.id}
              to={tab.path}
            >
              {tab.label}
            </Link>
          )
        })}
      </div>
    </nav>
  ) : undefined

  return (
    <MainLayout
      actionButton={action}
      breadcrumbs={breadcrumbs}
      currentPath="warehouse"
      onNavigate={navigateFromSidebar}
      onSignOut={signOut}
      pageHeaderContent={headerTabs}
      pageTitle={title}
      user={currentUser}
    >
      <div className="space-y-6">{children}</div>
    </MainLayout>
  )
}
