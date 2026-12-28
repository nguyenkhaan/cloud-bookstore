import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/features/auth/auth.hook'
import { workspacePaths } from '@/features/workspace/workspace.route'
import { cn } from '@/lib/cn'

/** The page's one main action: sign in, or straight into the workspace for a signed-in staff member. */
export function LandingAction({ className }: { className?: string }) {
  const { session } = useAuth()
  const label = session ? 'Vào hệ thống' : 'Đăng nhập'

  return (
    <Link
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-indigo-700 active:bg-indigo-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 motion-reduce:transition-none',
        className,
      )}
      to={session ? workspacePaths.overview : '/login'}
      data-robot-look
    >
      {label}
      <ArrowRight aria-hidden="true" size={16} />
    </Link>
  )
}
