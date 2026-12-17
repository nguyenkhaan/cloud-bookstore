import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/auth.hook'
import { usePermissions } from '@/hooks/usePermissions'
import { hrEmployeeKeys } from './hr-employees.hook'
import { hrRequestKeys } from './hr-requests.hook'
import { createShift, deleteShift, listRosterEmployees, listShifts } from './hr-shift.service'

export function useShifts(from: string, to: string, store = false) {
  const actor = useAuth().session?.user
  const { can, isPending } = usePermissions()
  const employeeId = store && actor?.roleCode === 'ADMIN' ? undefined : actor?.id
  const allowed = Boolean(actor?.id && can('HrShifts.List'))
  const queryKey = ['hr', 'shifts', actor?.id, actor?.roleCode, from, to, employeeId] as const
  const result = useQuery({
    queryKey,
    queryFn: () => listShifts(from, to, employeeId),
    enabled: allowed,
  })
  return { ...result, queryKey, resolving: isPending, allowed, data: allowed ? result.data : undefined }
}

export function useRosterEmployees(store: boolean) {
  const actor = useAuth().session?.user
  const { can } = usePermissions()
  const allowed = store && actor?.roleCode === 'ADMIN' && can('Employees.List') && can('HrShifts.List')
  const result = useQuery({
    queryKey: [...hrEmployeeKeys.all, 'roster', actor?.id],
    queryFn: listRosterEmployees,
    enabled: allowed,
  })
  return { ...result, allowed, data: allowed ? result.data : undefined }
}

type Assignment = Parameters<typeof createShift>[0] & { recordId?: string }

export function useShiftAssignment(queryKey: ReturnType<typeof useShifts>['queryKey']) {
  const client = useQueryClient()
  const mutationKey = ['hr', 'shift-assignment', queryKey[2]]
  const pending = useMutationState({
    filters: { mutationKey, status: 'pending' },
    select: (mutation) => mutation.state.variables as Assignment,
  })
  const mutation = useMutation({
    mutationKey,
    mutationFn: ({ recordId, ...input }: Assignment) =>
      recordId ? deleteShift(recordId).then(() => null) : createShift(input),
    onSuccess: async (created, { recordId }) => {
      await client.cancelQueries({ queryKey, exact: true })
      client.setQueryData<Awaited<ReturnType<typeof listShifts>>>(queryKey, (rows) => {
        if (!rows) return rows
        if (!created) return rows.filter((row) => row.id !== recordId)
        return rows.some((row) => row.id === created.id) ? rows : [...rows, created]
      })
    },
    onSettled: () => {
      if (client.isMutating({ mutationKey }) !== 1) return
      void client.invalidateQueries({ queryKey: ['hr', 'shifts'] })
      void client.invalidateQueries({ queryKey: [...hrEmployeeKeys.all, 'shifts'] })
      void client.invalidateQueries({ queryKey: hrRequestKeys.options() })
    },
  })
  return { save: mutation.mutateAsync, pending }
}
