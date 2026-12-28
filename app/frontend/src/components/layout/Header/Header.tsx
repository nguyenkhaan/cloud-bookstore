import React, { useContext, useEffect, useRef, useState } from 'react';
import { GlobalBookSearch } from '@/features/catalog/components/GlobalBookSearch'
import { Link } from 'react-router-dom';
import { BellIcon, PanelToggleIcon } from '@/components/common/Icons';
import { Avatar } from '@/components/common/Avatar';
import { Breadcrumb, type BreadcrumbItem } from '@/components/common/Breadcrumb';
import { AuthContext } from '@/context/AuthProvider';
import { usePermissions } from '@/hooks/usePermissions';
import { useApprovalsOverviewStatsQuery } from '@/features/approvals/approvals.hook';

export interface HeaderProps {
  breadcrumbs?: BreadcrumbItem[];
  shiftName?: string;
  isShiftOpen?: boolean;
  /** Overrides the signed-in user; by default the header reads it from the auth session. */
  user?: {
    name: string;
    role: string;
    avatarUrl?: string;
  };
  unreadNotifications?: number;
  onToggleSidebar?: () => void;
  isSidebarCollapsed?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
                                                breadcrumbs = [],
                                                user,
                                                unreadNotifications,
                                                onToggleSidebar,
                                              }) => {
  const auth = useContext(AuthContext);
  const currentUser = user ?? auth?.session?.user;
  const { can } = usePermissions();
  const canViewApprovals = Boolean(auth?.session) && can('ApprovalsOverview.GetStats');
  const overviewQuery = useApprovalsOverviewStatsQuery(canViewApprovals);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement>(null);

  const liveUnread = overviewQuery.data?.pendingCount ?? 0;
  const badgeCount = unreadNotifications ?? (canViewApprovals ? liveUnread : 0);

  useEffect(() => {
    if (!isNotifOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(event.target as Node)) {
        setIsNotifOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsNotifOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isNotifOpen]);

  const notificationItems = overviewQuery.data
    ? [
        { label: 'Thu mua sách cũ chờ duyệt', count: overviewQuery.data.buybackPending },
        { label: 'Phạt hư hỏng chờ duyệt', count: overviewQuery.data.damagePenaltyPending },
        { label: 'Điều chỉnh tồn kho chờ duyệt', count: overviewQuery.data.inventoryAdjustmentPending },
        { label: 'Xuất hủy / Đảo giao dịch chờ duyệt', count: overviewQuery.data.disposalReversalPending },
        { label: 'Ca két / chênh lệch chờ duyệt', count: overviewQuery.data.cashSessionPending },
      ].filter((item) => item.count > 0)
    : [];

  return (
      <header className="sticky top-0 z-20 flex h-16 w-full items-center justify-between border-b border-slate-200/80 bg-white/95 px-3 sm:px-6 backdrop-blur-sm print:hidden">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {onToggleSidebar && (
              <button
                  type="button"
                  onClick={onToggleSidebar}
                  aria-label="Toggle Sidebar"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:hidden"
              >
                <PanelToggleIcon size={18} />
              </button>
          )}

          <Breadcrumb
              className="min-w-0 items-center space-x-2 overflow-hidden whitespace-nowrap text-xs"
              items={breadcrumbs}
          />
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-4">
          <GlobalBookSearch />
          <div className="relative" ref={notifContainerRef}>
            <button
                type="button"
                aria-label="Thông báo"
                aria-expanded={isNotifOpen}
                aria-haspopup="dialog"
                onClick={() => setIsNotifOpen((prev) => !prev)}
                className="relative flex h-11 w-11 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
            >
              <BellIcon size={18} />
              {badgeCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 flex min-w-4 h-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[11px] font-bold text-white">
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </span>
              )}
            </button>

            {isNotifOpen && (
                <div
                    role="dialog"
                    aria-label="Danh sách thông báo"
                    className="absolute right-0 mt-2 w-80 rounded-2xl border border-slate-200 bg-white p-4 shadow-lg"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <span className="text-sm font-bold text-slate-900">Thông báo cần xử lý</span>
                    {badgeCount > 0 && (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                          {badgeCount} chờ duyệt
                        </span>
                    )}
                  </div>
                  <div className="mt-3 space-y-2 text-xs">
                    {!canViewApprovals ? (
                        <p className="py-3 text-center text-slate-500">Hiện chưa có thông báo mới.</p>
                    ) : overviewQuery.isPending ? (
                        <p className="py-3 text-center text-slate-500">Đang tải thông báo...</p>
                    ) : overviewQuery.isError ? (
                        <p className="py-3 text-center text-rose-600">Không thể tải thông báo lúc này.</p>
                    ) : notificationItems.length === 0 ? (
                        <p className="py-3 text-center text-slate-500">Không có yêu cầu nào đang chờ duyệt.</p>
                    ) : (
                        notificationItems.map((item) => (
                            <Link
                                key={item.label}
                                to="/approvals"
                                onClick={() => setIsNotifOpen(false)}
                                className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2.5 text-slate-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50/60"
                            >
                              <span className="font-medium">{item.label}</span>
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-800">
                                {item.count}
                              </span>
                            </Link>
                        ))
                    )}
                  </div>
                  {canViewApprovals && (
                      <div className="mt-3 border-t border-slate-100 pt-2.5 text-right">
                        <Link
                            to="/approvals"
                            onClick={() => setIsNotifOpen(false)}
                            className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 hover:underline"
                        >
                          Mở trung tâm phê duyệt →
                        </Link>
                      </div>
                  )}
                </div>
            )}
          </div>

          <div className="h-6 w-px bg-slate-200" />

          {currentUser && (
              <Link
                  aria-label="Hồ sơ cá nhân & Bảo mật"
                  className="flex min-h-11 items-center gap-2.5 rounded-xl px-2 py-1 select-none transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-1"
                  data-testid="header-profile-link"
                  to="/profile"
              >
                <Avatar imageUrl={currentUser.avatarUrl} name={currentUser.name} />
                <div className="hidden text-left sm:block">
                  <div className="text-xs font-semibold text-slate-900">{currentUser.name}</div>
                  <div className="text-[11px] text-slate-600">{currentUser.role}</div>
                </div>
              </Link>
          )}
        </div>
      </header>
  );
};