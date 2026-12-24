import { privateClient } from '@/api/client'
import type { components, paths } from '@/contract/api-contract'
import { listHrEmployees } from './hr-employees.service'

type ShiftPage = components['schemas']['PagedResultOfShiftDto']
type Shift = components['schemas']['ShiftDto']
type CreateShift = components['schemas']['CreateShiftRequest']
export type AttendanceFilters = NonNullable<paths['/api/hr/attendance']['get']['parameters']['query']>

export async function listAttendance(params: AttendanceFilters, signal?: AbortSignal) {
  const { data } = await privateClient.get<components['schemas']['AttendancePeriodDto']>('/hr/attendance', { params, signal })
  return data
}

async function allPages<T>(load: (page: number) => Promise<{ items: T[]; totalPages?: number }>) {
  const first = await load(1)
  const items = [...first.items]
  for (let page = 2; page <= (first.totalPages ?? 1); page++) {
    items.push(...(await load(page)).items)
  }
  return items
}

export function listShifts(from: string, to: string, employeeId?: string) {
  return allPages(async (page) => {
    const { data } = await privateClient.get<ShiftPage>('/hr/shifts', {
      params: { from, to, employeeId, page, pageSize: 100 },
    })
    return data
  })
}

export function listRosterEmployees() {
  return allPages(async (page) => {
    const { items, totalPages } = await listHrEmployees({ page, pageSize: 100 })
    return {
      totalPages,
      items: items.map(({ id, fullName, code, status }) => ({ id, fullName, code, status })),
    }
  })
}

export async function createShift(input: CreateShift) {
  const { data } = await privateClient.post<Shift>('/hr/shifts', input)
  return data
}

export async function deleteShift(id: string) {
  await privateClient.delete(`/hr/shifts/${encodeURIComponent(id)}`)
}

export async function punchShift({ id, action }: { id: string; action: 'check-in' | 'check-out' }) {
  const { data } = await privateClient.post<Shift>(`/hr/shifts/${encodeURIComponent(id)}/${action}`)
  return data
}

export interface RosterPublishStatus {
  weekStart: string
  isPublished: boolean
  publishedAtUtc: string | null
  publishedBy: string | null
  publishedByName: string | null
  shiftCount: number
}

export async function getRosterPublishStatus(weekStart: string): Promise<RosterPublishStatus> {
  const { data } = await privateClient.get<RosterPublishStatus>('/hr/shifts/publish-status', {
    params: { weekStart },
  })
  return data
}

export async function publishRoster(weekStart: string): Promise<RosterPublishStatus> {
  const { data } = await privateClient.post<RosterPublishStatus>('/hr/shifts/publish', {
    weekStart,
  })
  return data
}
