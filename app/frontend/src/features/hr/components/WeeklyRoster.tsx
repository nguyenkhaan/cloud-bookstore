import { cn } from '@/lib/cn'
import { useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Send, TriangleAlert, UserPlus, Users } from 'lucide-react'
import { Button, Card } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { usePermissions } from '@/hooks/usePermissions'
import { ShiftAssignmentMenu } from './ShiftAssignmentMenu'
import { RosterCell } from './RosterCell'
import { useScreenAccess } from '@/hooks/useScreenAccess'
import { usePublishRosterMutation, useRosterPublishStatus, useShiftAssignment, useRosterEmployees, useShifts } from '../hr-shift.hook'
import { rosterWeek, shiftLabels, shiftTimes } from '../hr-shift.utils'
import { getTodayVietnamIsoDate } from '../hr-payroll.utils'
import { extractHrApiErrorMessage } from '../hr-employees.service'

type WeeklyRosterProps = { isAdminView: boolean }

export function WeeklyRoster({ isAdminView }: WeeklyRosterProps) {
  const [weekOffset, setWeekOffset] = useState(0)
  const [view, setView] = useState<'store' | 'mine'>(isAdminView ? 'store' : 'mine')
  const [menu, setMenu] = useState<{ slot: string; x: number; y: number } | null>(null)
  const { can } = usePermissions()
  const days = rosterWeek(getTodayVietnamIsoDate(), weekOffset)
  const weekStartKey = days[0].key
  const weekLabel = `${days[0].date} – ${days[6].date}/${days[6].key.slice(0, 4)}`
  const store = view === 'store' && isAdminView
  const query = useShifts(weekStartKey, days[6].key, store)
  const publishStatusQuery = useRosterPublishStatus(weekStartKey, query.allowed)
  const publishMutation = usePublishRosterMutation()
  const isPublished = publishStatusQuery.data?.isPublished ?? false
  const staff = useRosterEmployees(store && query.allowed)
  const assignment = useShiftAssignment(query.queryKey)
  const access = useScreenAccess('hrShifts')
  const canAssign = store && access.canUpdate && staff.allowed
  const records = query.data ?? []
  const employees = new Map(staff.data?.map((employee) => [employee.id, employee]))
  const shiftNumbers = [...new Set([1, 2, 3, ...records.map((record) => record.shiftNo)])].sort(
    (a, b) => a - b,
  )
  const shifts = shiftNumbers.map((no) => ({
    no,
    label: shiftLabels[no - 1] ?? `Ca ${no}`,
    time: shiftTimes[no - 1],
  }))
  const slots = days.flatMap((day) =>
    shifts.map((shift) => ({
      value: `${day.key}-${shift.no}`,
      label: `${day.date} · ${shift.label}`,
      workDate: day.key,
      shiftNo: shift.no,
      records: records.filter((record) => record.workDate === day.key && record.shiftNo === shift.no),
    })),
  )
  const selected = slots.find((slot) => slot.value === menu?.slot)
  const shortageCount = slots.filter((slot) => !slot.records.length).length
  const pending = new Map(
    assignment.pending
      .filter((item) => item.workDate === selected?.workDate && item.shiftNo === selected.shiftNo)
      .map((item) => [item.employeeId, !item.recordId]),
  )
  const toggle = async (employeeId: string) => {
    if (!selected || !canAssign || pending.has(employeeId)) return
    const record = selected.records.find((r) => r.employeeId === employeeId)
    const name = employees.get(employeeId)?.fullName ?? employeeId
    try {
      await assignment.save({
        employeeId,
        workDate: selected.workDate,
        shiftNo: selected.shiftNo,
        recordId: record?.id,
      })
      notify.success(
        record ? `Đã gỡ ${name} khỏi ${selected.label}.` : `Đã phân công ${name} vào ${selected.label}.`,
      )
    } catch (error) {
      notify.error(extractHrApiErrorMessage(error, 'Không thể cập nhật phân công.'))
    }
  }
  const changeWeek = (delta: number) => {
    setWeekOffset(weekOffset + delta)
    setMenu(null)
  }

  const handlePublishRoster = async () => {
    try {
      const result = await publishMutation.mutateAsync(weekStartKey)
      notify.success(`Đã công bố lịch làm việc tuần ${weekLabel} (${result.shiftCount} ca).`)
    } catch (error) {
      notify.error(extractHrApiErrorMessage(error, 'Không thể công bố lịch làm việc.'))
    }
  }

  return (
    <div className="space-y-5" data-testid="weekly-roster">
      <section className="flex flex-col gap-4 rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-sm font-bold text-slate-900">Lập lịch phân ca làm việc</p>
          {publishStatusQuery.data?.isPublished && publishStatusQuery.data.publishedAtUtc && (
            <p className="mt-0.5 text-xs text-emerald-700">
              Đã công bố lúc {new Date(publishStatusQuery.data.publishedAtUtc).toLocaleString('vi-VN')}
              {publishStatusQuery.data.publishedByName ? ` · ${publishStatusQuery.data.publishedByName}` : ''}
            </p>
          )}
        </div>
        {isAdminView && (
          <Button
            icon={<Send size={15} />}
            loading={publishMutation.isPending}
            onClick={() => void handlePublishRoster()}
            size="sm"
          >
            {isPublished ? 'Cập nhật công bố lịch' : 'Công bố lịch làm việc'}
          </Button>
        )}
      </section>

      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          aria-label="Phạm vi lịch làm việc"
          className="flex w-full overflow-hidden rounded-xl border border-indigo-100 bg-indigo-50 p-1 sm:w-auto"
          role="tablist"
        >
          <button
            aria-selected={view === 'store'}
            className={cn(
              'min-h-10 flex-1 rounded-lg px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600',
              view === 'store' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-500',
              !isAdminView && 'cursor-not-allowed opacity-50',
            )}
            disabled={!isAdminView}
            onClick={() => setView('store')}
            role="tab"
            type="button"
          >
            Lịch toàn cửa hàng
          </button>
          <button
            aria-selected={view === 'mine'}
            className={cn(
              'min-h-10 flex-1 rounded-lg px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600',
              view === 'mine' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-500',
            )}
            onClick={() => setView('mine')}
            role="tab"
            type="button"
          >
            Lịch của tôi
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 sm:justify-end">
          <Button
            aria-label="Tuần trước"
            icon={<ChevronLeft size={16} />}
            onClick={() => changeWeek(-1)}
            size="sm"
            variant="ghost"
          />
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
            <CalendarDays className="text-indigo-600" size={15} />
            {weekLabel}
          </span>
          <Button
            aria-label="Tuần sau"
            icon={<ChevronRight size={16} />}
            onClick={() => changeWeek(1)}
            size="sm"
            variant="ghost"
          />
        </div>
      </div>

      {!isAdminView && (
        <p className="text-xs text-slate-500">
          Chỉ hiển thị ca làm của bạn. Liên hệ quản lý nếu lịch cần điều chỉnh.
        </p>
      )}
      {access.isResolving || (query.allowed && query.isPending) ? (
        <p role="status">Đang tải lịch làm việc…</p>
      ) : !query.allowed ? (
        <p role="alert">Không có quyền xem lịch làm việc.</p>
      ) : query.isError ? (
        <div role="alert">
          {extractHrApiErrorMessage(query.error, 'Không tải được lịch làm việc.')}{' '}
          <Button onClick={() => query.refetch()}>Thử lại</Button>
        </div>
      ) : (
        <>
          {!records.length && (
            <p role="status" className="text-sm text-slate-600">
              Chưa có ca làm trong tuần này.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              [
                'Ca đã phân công',
                records.length,
                <Users className="text-indigo-600" key="users" size={17} />,
              ],
              [
                'Ca có nhân sự',
                `${slots.length - shortageCount}/${slots.length}`,
                <UserPlus className="text-emerald-600" key="staff" size={17} />,
              ],
              [
                store ? 'Ca chưa phân công' : 'Ca trống',
                shortageCount,
                <TriangleAlert className="text-rose-600" key="shortage" size={17} />,
              ],
              [
                'Ngày có ca',
                new Set(records.map((record) => record.workDate)).size,
                <CalendarDays className="text-amber-600" key="warning" size={17} />,
              ],
            ].map(([label, value, icon]) => (
              <Card className="min-w-0" key={String(label)} padding="sm">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">{label}</p>
                  {icon}
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-900">{value}</p>
              </Card>
            ))}
          </div>

          {canAssign}
          <Card className="overflow-hidden" padding="none">
            <div aria-label="Lịch phân ca tuần" className="overflow-x-auto">
              <div className="min-w-[960px]">
                <div className="grid grid-cols-[150px_repeat(7,minmax(115px,1fr))] border-b border-slate-200 bg-slate-50">
                  <div className="p-3 text-xs font-semibold text-slate-500">Ca làm</div>
                  {days.map((day) => (
                    <div className="border-l border-slate-200 p-3 text-center" key={day.key}>
                      <p className="text-xs font-bold text-slate-800">{day.label}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">{day.date}</p>
                    </div>
                  ))}
                </div>
                {shifts.map((shift) => (
                  <div
                    className="grid grid-cols-[150px_repeat(7,minmax(115px,1fr))] border-b border-slate-100 last:border-b-0"
                    key={shift.label}
                  >
                    <div className="bg-slate-50/60 p-3">
                      <p className="text-xs font-bold text-slate-800">{shift.label}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">{shift.time}</p>
                    </div>
                    {days.map((day) => {
                      const slot = slots.find(
                        (item) => item.workDate === day.key && item.shiftNo === shift.no,
                      )!
                      const names = store
                        ? slot.records.map(
                            (record) => employees.get(record.employeeId)?.fullName ?? record.employeeId,
                          )
                        : []
                      return (
                        <RosterCell
                          key={day.key}
                          label={slot.label}
                          time={shift.time}
                          names={names}
                          store={store}
                          assigned={slot.records.length > 0}
                          onOpen={canAssign ? (x, y) => setMenu({ slot: slot.value, x, y }) : undefined}
                        />
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          </Card>

          {store && !staff.allowed && <p role="alert">Không có quyền tra cứu nhân viên.</p>}
          {store && staff.isError && (
            <div role="alert">
              Không tải được nhân viên. <Button onClick={() => staff.refetch()}>Thử lại</Button>
            </div>
          )}
          {canAssign && menu && selected && (
            <ShiftAssignmentMenu
              key={selected.value}
              position={menu}
              label={selected.label}
              staff={staff.data ?? []}
              records={selected.records}
              loading={staff.isPending}
              failed={staff.isError}
              pending={pending}
              canAdd={can('HrShifts.Create')}
              canRemove={can('HrShifts.Delete')}
              onToggle={toggle}
              onClose={() => setMenu(null)}
            />
          )}
        </>
      )}
    </div>
  )
}
