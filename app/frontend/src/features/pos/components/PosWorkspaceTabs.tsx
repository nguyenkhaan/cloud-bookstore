import { Link } from 'react-router-dom'
import { cn } from '@/lib/cn'

export interface PosPageTab {
  id: string
  label: string
  href: string
}

interface PosWorkspaceTabsProps {
  activeId: string
  tabs: readonly PosPageTab[]
  label: string
}

/** Flat, URL-backed tab bar for counter pages (frontend AGENTS.md: underline tabs in the page header). */
export function PosWorkspaceTabs({ activeId, tabs, label }: PosWorkspaceTabsProps) {
  return (
    <nav aria-label={label} className="overflow-x-auto border-b border-slate-200">
      <div className="flex min-w-max gap-5">
        {tabs.map((tab) => {
          const isActive = tab.id === activeId
          return (
            <Link
              key={tab.id}
              to={tab.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                '-mb-px inline-flex min-h-11 items-center border-b-2 px-1 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 motion-reduce:transition-none',
                isActive
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900',
              )}
            >
              {tab.label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
