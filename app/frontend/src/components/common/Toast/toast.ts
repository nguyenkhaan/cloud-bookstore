import { toast } from 'react-toastify'

export const notify = {
  error: (message: string) => toast.error(message),
  success: (message: string) => toast.success(message),
  /** A fixed `id` keeps one copy on screen however often it is raised. */
  warning: (message: string, options: { id?: string; onClick?: () => void } = {}) =>
    toast.warning(message, { toastId: options.id, onClick: options.onClick }),
}
