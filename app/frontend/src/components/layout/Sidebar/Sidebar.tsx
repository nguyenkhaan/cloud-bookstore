import React, { useContext, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import {
  HeadphonesIcon,
  PanelToggleIcon,
  LogoutIcon,
  ChevronDownIcon,
} from '@/components/common/Icons';
import { Logo } from '@/components/common/Logo';
import { AuthContext } from '@/context/AuthProvider';
import { brand } from '@/lib/brand';
import { usePermissions } from '@/hooks/usePermissions';
import { ExternalLink } from 'lucide-react';
import { DEFAULT_NAV_ITEMS, visibleNavSectionsFor } from './navigation';
export type { NavItem } from './navigation';

export interface SidebarProps {
  currentPath?: string;
  activeHref?: string;
  userRoleCode?: string;
  onNavigate?: (id: string) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  onSignOut?: () => void;
  storeName?: string;
  branchName?: string;
  storeAddress?: string;
  userRole?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentPath = 'overview',
  activeHref = '',
  userRoleCode,
  onNavigate,
  isCollapsed = false,
  onToggleCollapse,
  onSignOut,
  storeName = brand.storeName,
  storeAddress = brand.address,
  userRole,
}) => {
  const auth = useContext(AuthContext);
  const inRouterContext = useInRouterContext();
  const effectiveRole = userRoleCode ?? userRole ?? auth?.session?.user?.roleCode;
  const permissions = usePermissions();
  const permissionStatus = permissions.isError
    ? 'error'
    : permissions.isPending
      ? 'loading'
      : 'ready';
  // Explicit open/closed choices per entry; an untouched entry follows whether it is the current workspace.
  const [expanded, setExpanded] = useState<Partial<Record<string, boolean>>>({});
  const visibleSections = visibleNavSectionsFor(effectiveRole, permissions.permissionCodes, permissionStatus);

  const handleSignOut = () => {
    onSignOut?.();
  };
  return (
    <aside
      className={`relative flex flex-col justify-between border-r border-slate-200/80 bg-white transition-all duration-300 ease-in-out select-none ${
        isCollapsed ? 'w-20' : 'w-64'
      } h-screen sticky top-0`}
    >
      <div className="flex flex-col flex-1 overflow-y-auto px-4 py-5 scrollbar-thin">
        <div className={`mb-4 flex items-center ${isCollapsed ? 'justify-center' : 'px-2'}`}>
          <Logo variant={isCollapsed ? 'mark' : 'full'} />
        </div>

        {!isCollapsed ? (
          <div className="mb-4 rounded-xl border border-slate-200/70 bg-slate-50/80 p-2.5 px-3 transition-colors">
            <div className="text-xs font-semibold text-slate-800">
              {storeName}
            </div>
            <div className="text-[11px] text-slate-600 mt-0.5">{storeAddress}</div>
          </div>
        ) : (
          <div className="my-2 h-px bg-slate-200" />
        )}

        <nav aria-label="Điều hướng chính" className="space-y-4">
          {visibleSections.map((section) => (
            <div key={section.id} className="space-y-1">
              {section.label && !isCollapsed && (
                <div className="px-2 pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {section.label}
                </div>
              )}
              {section.label && isCollapsed && <div className="mx-auto my-1 h-px w-8 bg-slate-200" aria-hidden="true" />}
              {section.entries.map((entry) => {
                const base = DEFAULT_NAV_ITEMS.find((candidate) => candidate.id === entry.item);
                if (!base) return null;
                const label = entry.label ?? base.label;
                const Icon = base.icon;
                const isActive = currentPath === entry.item;
                const children = entry.children ?? [];
                const hasChildren = children.length > 0 && !isCollapsed;
                const isExpanded = hasChildren && (expanded[entry.item] ?? isActive);
                const submenuId = `sidebar-${entry.item}-submenu`;
                return (
                  <div key={entry.item} className="space-y-1">
                    <button
                      type="button"
                      aria-expanded={hasChildren ? isExpanded : undefined}
                      aria-controls={hasChildren ? submenuId : undefined}
                      aria-current={isActive && !hasChildren ? 'page' : undefined}
                      onClick={() => {
                        if (hasChildren) {
                          setExpanded((prev) => ({ ...prev, [entry.item]: !isExpanded }));
                          if (!isActive) onNavigate?.(entry.item);
                          return;
                        }
                        onNavigate?.(entry.item);
                      }}
                      title={isCollapsed ? label : undefined}
                      className={`group flex min-h-11 w-full cursor-pointer items-center rounded-xl px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700 font-semibold'
                          : 'text-slate-600 hover:bg-slate-100/70 hover:text-slate-900'
                      } ${isCollapsed ? 'justify-center px-0' : 'justify-between'}`}
                    >
                      <span className="flex items-center gap-3">
                        <span className={`flex items-center justify-center transition-colors ${isActive ? 'text-indigo-700' : 'text-slate-600 group-hover:text-slate-800'}`}>
                          <Icon size={19} />
                        </span>
                        {!isCollapsed && <span>{label}</span>}
                      </span>
                      {hasChildren && (
                        <ChevronDownIcon size={14} className={`transition-transform duration-200 motion-reduce:transition-none ${isExpanded ? 'rotate-180' : ''}`} />
                      )}
                    </button>

                    {isExpanded && (
                      <div
                        id={submenuId}
                        className="ml-4 space-y-0.5 border-l border-slate-200 pl-3"
                        data-testid={entry.item === 'hr' ? 'sidebar-hr-submenu' : `sidebar-${entry.item}-submenu`}
                      >
                        {children.map((child) => {
                          const isChildActive = activeHref === child.href || activeHref.startsWith(`${child.href}/`);
                          const itemClass = `flex min-h-9 w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                            isChildActive
                              ? 'bg-indigo-50/90 font-semibold text-indigo-700'
                              : 'font-medium text-slate-600 hover:bg-slate-100/70 hover:text-slate-900'
                          }`;
                          if (child.external) {
                            return (
                              <a key={child.id} className={itemClass} href={child.href} target="_blank" rel="noopener noreferrer">
                                {child.label}
                                <ExternalLink aria-hidden="true" className="size-3" />
                                <span className="sr-only">(mở cửa sổ mới)</span>
                              </a>
                            );
                          }
                          if (inRouterContext) {
                            return (
                              <Link key={child.id} aria-current={isChildActive ? 'page' : undefined} className={itemClass} to={child.href}>
                                {child.label}
                              </Link>
                            );
                          }
                          return (
                            <a key={child.id} aria-current={isChildActive ? 'page' : undefined} className={itemClass} href={child.href}>
                              {child.label}
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      <div className="p-4 border-t border-slate-100 bg-white">
        {!isCollapsed && (
          <div className="mb-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-start gap-2.5">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-slate-600">
                <HeadphonesIcon size={15} />
              </div>
              <div>
                <span className="mt-1 block text-[11px] font-semibold text-slate-700">Cần hỗ trợ? Liên hệ quản trị viên cửa hàng.</span>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-1">
          <button
            type="button"
            onClick={handleSignOut}
            className={`flex w-full items-center rounded-xl px-2.5 py-2 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 hover:text-rose-700 cursor-pointer ${
              isCollapsed ? 'justify-center' : 'gap-2.5'
            }`}
            title={isCollapsed ? 'Đăng xuất' : undefined}
          >
            <LogoutIcon size={17} />
            {!isCollapsed && <span>Đăng xuất</span>}
          </button>

          <button
            type="button"
            onClick={onToggleCollapse}
            className={`flex w-full items-center rounded-xl px-2.5 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer ${
              isCollapsed ? 'justify-center' : 'gap-2.5'
            }`}
            title={isCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
          >
            <PanelToggleIcon size={17} className={isCollapsed ? 'rotate-180' : ''} />
            {!isCollapsed && <span>Thu gọn thanh bên</span>}
          </button>
        </div>
      </div>
    </aside>
  );
};
