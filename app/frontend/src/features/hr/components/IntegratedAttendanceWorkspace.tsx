import { useEffect, useState } from 'react'
import { LockKeyhole, ShieldAlert } from 'lucide-react'
import { Badge, Button, Card, SelectBox } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { usePermissions } from '@/hooks/usePermissions'
import type { components } from '@/contract/api-contract'
import { useAttendance, useRosterEmployees, useShiftPunch, useShifts } from '../hr-shift.hook'
import { useCreateHrRequestMutation } from '../hr-requests.hook'
import {
  useApprovePayrollMutation,
  useHrPayrollPeriodQuery,
  useInitializePayrollMutation,
  useUnlockPayrollMutation,
} from '../hr-payroll.hook'
import { selectAttendanceShift, shiftLabels, shiftTimes } from '../hr-shift.utils'
import { getTodayVietnamIsoDate } from '../hr-payroll.utils'
import { formatVietnamTime, extractHrApiErrorMessage } from '../hr-employees.service'

type AttendanceStatus = components['schemas']['AttendanceStatus']

const stateMeta = {
  PRESENT: { label: 'Có mặt', variant: 'success' },
  LATE: { label: 'Đi trễ', variant: 'warning' },
  ABSENT: { label: 'Vắng mặt', variant: 'danger' },
  INCOMPLETE: { label: 'Thiếu chấm công', variant: 'warning' },
  LEAVE: { label: 'Nghỉ phép', variant: 'info' },
} as const satisfies Record<AttendanceStatus, { label: string; variant: string }>

const statusOptions = [
  { value: 'all' as const, label: 'Tất cả' },
  ...(Object.keys(stateMeta) as AttendanceStatus[]).map((value) => ({
    value,
    label: stateMeta[value].label,
  })),
]

const hourFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })

function hours(minutes: number) {
  return `${hourFormatter.format(minutes / 60)} giờ`
}

export function IntegratedAttendanceWorkspace({ isAdminView }: { isAdminView: boolean }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  const today = getTodayVietnamIsoDate(new Date(now))
  const yesterday = getTodayVietnamIsoDate(new Date(now - 86_400_000))
  const shifts = useShifts(yesterday, today)
  const punch = useShiftPunch(shifts.queryKey)
  const { can } = usePermissions()
  const canCheckIn = can('HrShifts.CheckIn')
  const canCheckOut = can('HrShifts.CheckOut')
  const canCreateRequest = can('HrRequests.Create')
  const [month, setMonth] = useState(() => getTodayVietnamIsoDate().slice(0, 7))
  const [status, setStatus] = useState<AttendanceStatus | 'all'>('all')
  const [employeeId, setEmployeeId] = useState('all')
  const [page, setPage] = useState(1)
  const [isExplanationOpen, setIsExplanationOpen] = useState(false)
  const [explanationDate, setExplanationDate] = useState(() => getTodayVietnamIsoDate())
  const [explanationShiftNo, setExplanationShiftNo] = useState(1)
  const [explanationCheckIn, setExplanationCheckIn] = useState('')
  const [explanationCheckOut, setExplanationCheckOut] = useState('')
  const [explanationReason, setExplanationReason] = useState('')
  const [unlockReason, setUnlockReason] = useState('')
  const createRequestMutation = useCreateHrRequestMutation()
  const payrollPeriodQuery = useHrPayrollPeriodQuery({ periodKey: month }, isAdminView)
  const initPayrollMutation = useInitializePayrollMutation()
  const approvePayrollMutation = useApprovePayrollMutation()
  const unlockPayrollMutation = useUnlockPayrollMutation()
  const attendance = useAttendance({
    PeriodKey: month,
    Status: status === 'all' ? undefined : status,
    EmployeeId: isAdminView && employeeId !== 'all' ? employeeId : undefined,
    Page: page,
  })
  const staff = useRosterEmployees(isAdminView && attendance.allowed)
  const { summary, records } = attendance.data ?? {}
  const totalPages = records?.totalPages ?? 0
  const record = selectAttendanceShift(shifts.data ?? [], today, now)
  const currentShift = record && {
    shiftOrder: shiftLabels[record.shiftNo - 1] ?? `Ca ${record.shiftNo}`,
    timeRange: shiftTimes[record.shiftNo - 1],
    checkIn: record.checkInAt ? formatVietnamTime(record.checkInAt) : undefined,
    checkOut: record.checkOutAt ? formatVietnamTime(record.checkOutAt) : undefined,
  }
  const metrics = summary && [
    ['Giờ công chuẩn', hours(summary.standardMinutes)],
    ['Làm thêm', hours(summary.overtimeMinutes)],
    ['Đi trễ', `${summary.lateShifts} ca`],
    ['Thiếu check-out', `${summary.missingCheckoutShifts} ca`],
  ]

  const handleSubmitExplanation = async () => {
    const trimmed = explanationReason.trim()
    if (!trimmed) {
      notify.error('Vui lòng nhập lý do giải trình.')
      return
    }
    if (!explanationCheckIn && !explanationCheckOut) {
      notify.error('Vui lòng nhập giờ vào đúng hoặc giờ ra đúng.')
      return
    }
    if (explanationCheckIn && explanationCheckOut && explanationCheckOut <= explanationCheckIn) {
      notify.error('Giờ ra đúng phải sau giờ vào đúng.')
      return
    }
    const targetDate = explanationDate || record?.workDate || today
    try {
      await createRequestMutation.mutateAsync({
        type: 'attendance_explanation',
        applyDate: targetDate,
        shiftNo: explanationShiftNo,
        correctCheckInAt: explanationCheckIn ? `${explanationCheckIn}:00+07:00` : null,
        correctCheckOutAt: explanationCheckOut ? `${explanationCheckOut}:00+07:00` : null,
        reason: trimmed,
      })
      setExplanationReason('')
      setExplanationCheckIn('')
      setExplanationCheckOut('')
      setIsExplanationOpen(false)
      notify.success('Đã gửi đơn giải trình chấm công tới Quản trị viên.')
    } catch (error) {
      notify.error(extractHrApiErrorMessage(error, 'Không thể gửi đơn giải trình chấm công.'))
    }
  }

  const periodExists = Boolean(payrollPeriodQuery.data?.exists)
  const periodStatus = payrollPeriodQuery.data?.status
  const isPeriodLocked = periodExists && (periodStatus === 'approved_unpaid' || periodStatus === 'partially_paid' || periodStatus === 'settled')
  const canUnlockPeriod = periodExists && periodStatus === 'approved_unpaid'

  const handleLockAttendancePeriod = async () => {
    try {
      if (!periodExists || periodStatus === 'draft') {
        await initPayrollMutation.mutateAsync({ periodKey: month })
      }
      await approvePayrollMutation.mutateAsync({ periodKey: month })
      notify.success(`Đã khóa kỳ công & phê duyệt kỳ lương tháng ${month}.`)
    } catch (error) {
      notify.error(extractHrApiErrorMessage(error, 'Không thể khóa kỳ công tháng.'))
    }
  }

  const handleUnlockAttendancePeriod = async () => {
    const trimmed = unlockReason.trim()
    if (!trimmed) {
      notify.error('Vui lòng nhập lý do mở khóa kỳ công.')
      return
    }
    try {
      await unlockPayrollMutation.mutateAsync({ periodKey: month, reason: trimmed })
      setUnlockReason('')
      notify.success(`Đã mở khóa kỳ công tháng ${month}.`)
    } catch (error) {
      notify.error(extractHrApiErrorMessage(error, 'Không thể mở khóa kỳ công.'))
    }
  }

  return <div className="space-y-5" data-testid="integrated-attendance-workspace">
    <div className="grid gap-4 xl:grid-cols-[1.2fr_.8fr]">
      <Card title="Điểm danh ca làm">
        {shifts.resolving ? <p role="status">Đang tải quyền…</p>
          : !shifts.allowed ? <p role="status">Chưa có quyền xem ca làm.</p>
          : shifts.isPending ? <p role="status">Đang tải ca làm…</p>
          : shifts.isError ? <p role="alert">{extractHrApiErrorMessage(shifts.error, 'Không tải được ca hôm nay.')} <Button onClick={() => shifts.refetch()}>Thử lại</Button></p>
          : record?.attendanceStatus === 'LEAVE' ? <p>Ca nghỉ phép</p>
          : record?.attendanceStatus === 'ABSENT' ? <p>Vắng mặt</p>
          : !record || !currentShift ? <p role="status">Hôm nay bạn chưa có ca làm.</p>
          : <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <Badge dot variant={currentShift.checkOut ? 'success' : 'warning'}>
                {currentShift.checkOut ? 'Đã hoàn tất ca' : currentShift.checkIn ? 'Đang trong ca' : 'Chưa vào ca'}
              </Badge>
              <p className="mt-3 text-xl font-bold text-slate-900">{currentShift.shiftOrder} {currentShift.timeRange}</p>
              {record.workDate !== today && <p className="text-sm text-slate-600">Ngày công {record.workDate.split('-').reverse().join('/')}</p>}
              <p className="mt-1 text-sm text-slate-600">Vào {currentShift.checkIn ?? '—'} · Ra {currentShift.checkOut ?? '—'}</p>
            </div>
            <div className="flex gap-2">
              {canCheckIn && <Button className="min-h-11" disabled={punch.isPending || Boolean(record.checkInAt || record.checkOutAt) || record.attendanceStatus !== 'INCOMPLETE'} onClick={() => punch.mutate({ id: record.id, action: 'check-in' })} type="button" variant="secondary">Check-in</Button>}
              {canCheckOut && <Button className="min-h-11" disabled={punch.isPending || !record.checkInAt || Boolean(record.checkOutAt)} onClick={() => punch.mutate({ id: record.id, action: 'check-out' })} type="button">Check-out</Button>}
            </div>
          </div>}
        {punch.isPending && <p className="mt-2 text-sm text-slate-600" role="status">Đang ghi nhận chấm công…</p>}
        {punch.isError && <p className="mt-2 text-sm text-rose-700" role="alert">{extractHrApiErrorMessage(punch.error, 'Không ghi nhận được chấm công.')}</p>}
        {punch.isSuccess && <p className="mt-2 text-sm text-emerald-700" role="status">
          {punch.data.checkOutAt
            ? `Đã ra ca lúc ${formatVietnamTime(punch.data.checkOutAt)} · ${punch.data.workedMinutes} phút làm việc · ${punch.data.overtimeMinutes} phút tăng ca.`
            : `Đã vào ca lúc ${formatVietnamTime(punch.data.checkInAt)}.`}
        </p>}
        {canCreateRequest && (
          <button className="mt-4 text-xs font-semibold text-indigo-700 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600" onClick={() => setIsExplanationOpen((value) => !value)} type="button">Giải trình vắng mặt hoặc thiếu chấm công</button>
        )}
        {canCreateRequest && isExplanationOpen && (
          <div className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-700">
                Ngày cần giải trình
                <input
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  type="date"
                  value={explanationDate}
                  onChange={(event) => setExplanationDate(event.target.value)}
                />
              </label>
              <SelectBox
                label="Ca làm việc"
                searchable={false}
                value={String(explanationShiftNo)}
                onChange={(next) => setExplanationShiftNo(Number(next))}
                options={[
                  { value: '1', label: 'Ca 1 (Sáng)' },
                  { value: '2', label: 'Ca 2 (Chiều)' },
                  { value: '3', label: 'Ca 3 (Tối)' },
                ]}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-700">
                Ngày giờ vào đúng (giờ Việt Nam)
                <input
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  type="datetime-local"
                  value={explanationCheckIn}
                  onChange={(event) => setExplanationCheckIn(event.target.value)}
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Ngày giờ ra đúng (giờ Việt Nam)
                <input
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  type="datetime-local"
                  value={explanationCheckOut}
                  onChange={(event) => setExplanationCheckOut(event.target.value)}
                />
              </label>
            </div>
            <label className="block text-xs font-medium text-slate-700">
              Lý do giải trình
              <textarea
                className="mt-1 min-h-20 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-600"
                placeholder="Nêu lý do để quản lý xem xét"
                value={explanationReason}
                onChange={(event) => setExplanationReason(event.target.value)}
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button size="sm" type="button" variant="secondary" onClick={() => setIsExplanationOpen(false)}>Hủy</Button>
              <Button
                size="sm"
                type="button"
                variant="primary"
                disabled={!explanationReason.trim() || (!explanationCheckIn && !explanationCheckOut) || createRequestMutation.isPending}
                loading={createRequestMutation.isPending}
                onClick={() => void handleSubmitExplanation()}
              >
                Gửi giải trình
              </Button>
            </div>
          </div>
        )}
      </Card>
      {(attendance.allowed || attendance.resolving) && <Card title="Kỳ công">
        <label className="grid max-w-xs gap-1 text-sm font-medium text-slate-700">
          Tháng chấm công
          <input
            className="min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-600"
            type="month"
            min="2000-01"
            max="2099-12"
            value={month}
            onChange={(event) => {
              if (event.currentTarget.validity.valid) {
                setMonth(event.target.value || today.slice(0, 7))
                setPage(1)
              }
            }}
          />
        </label>
        {summary && <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-slate-600">Nhân sự</dt><dd className="mt-1 text-xl font-bold text-slate-900">{summary.employeeCount}</dd></div>
          <div><dt className="text-slate-600">Ngày đã chấm</dt><dd className="mt-1 text-xl font-bold text-slate-900">{summary.workedDays}</dd></div>
        </dl>}
      </Card>}
    </div>

    {metrics && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {metrics.map(([label, value]) => <Card key={label} padding="sm">
        <p className="text-xs text-slate-600">{label}</p>
        <p className="mt-2 text-2xl font-bold text-slate-900">{value}</p>
      </Card>)}
    </div>}

    {(attendance.allowed || attendance.resolving) && <Card title="Bảng chấm công tổng thể">
      {attendance.allowed && <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        {staff.allowed && <SelectBox
          className="min-w-0 sm:w-64"
          label="Nhân viên"
          searchPlaceholder="Tìm nhân viên hoặc mã"
          value={employeeId}
          disabled={!staff.data}
          options={[
            { value: 'all', label: staff.isError ? 'Không tải được nhân viên' : 'Tất cả nhân viên' },
            ...(staff.data ?? []).map(({ id, fullName, code }) => ({
              value: id,
              label: code ? `${fullName} · ${code}` : fullName,
            })),
          ]}
          onChange={(value) => { setEmployeeId(value); setPage(1) }}
        />}
        <SelectBox
          className="sm:w-52"
          label="Trạng thái"
          value={status}
          options={statusOptions}
          searchable={false}
          onChange={(value) => { setStatus(value); setPage(1) }}
        />
      </div>}

      {attendance.resolving ? <p role="status">Đang tải quyền…</p>
        : attendance.isPending ? <p role="status">Đang tải bảng chấm công…</p>
        : attendance.isError ? <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-rose-700" role="alert">{extractHrApiErrorMessage(attendance.error, 'Không tải được bảng chấm công.')}</p>
          <Button className="min-h-11" disabled={attendance.isFetching} onClick={() => attendance.refetch()} type="button">Thử lại</Button>
        </div>
        : records && <div aria-busy={attendance.isFetching}>
          {records.items.length === 0
            ? <p className="py-8 text-center text-sm text-slate-600" role="status">Không có bản ghi phù hợp.</p>
            : <div aria-label="Bản ghi chấm công" className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-indigo-600" role="region" tabIndex={0}>
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-y border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    {['Nhân viên', 'Ngày / ca', 'Check-in', 'Check-out', 'Giờ làm việc', 'Tăng ca', 'Trạng thái'].map((label) =>
                      <th className="px-3 py-3 font-semibold" key={label} scope="col">{label}</th>,
                    )}
                  </tr>
                </thead>
                <tbody>
                  {records.items.map((row) => {
                    const state = stateMeta[row.attendanceStatus]
                    return <tr className="border-b border-slate-100 text-slate-600" key={row.id}>
                      <td className="px-3 py-3">
                        <p className="font-semibold text-slate-800">{row.employeeName}</p>
                        {row.employeeCode && <p>{row.employeeCode}</p>}
                      </td>
                      <td className="px-3 py-3">
                        {row.workDate.split('-').reverse().join('/')}<br />
                        {shiftLabels[row.shiftNo - 1] ?? `Ca ${row.shiftNo}`}
                      </td>
                      <td className="px-3 py-3">{row.checkInAt ? formatVietnamTime(row.checkInAt) : '—'}</td>
                      <td className="px-3 py-3">{row.checkOutAt ? formatVietnamTime(row.checkOutAt) : '—'}</td>
                      <td className="px-3 py-3">{row.workedMinutes > 0 || (row.checkInAt && row.checkOutAt) ? hours(row.workedMinutes) : '—'}</td>
                      <td className="px-3 py-3">{hours(row.overtimeMinutes)}</td>
                      <td className="px-3 py-3"><Badge variant={state.variant}>{state.label}</Badge></td>
                    </tr>
                  })}
                </tbody>
              </table>
            </div>}
          {(totalPages > 1 || page > 1) && <nav aria-label="Phân trang bảng chấm công" className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600" role="status">
              {page <= totalPages ? `Trang ${records.page}/${totalPages} · ` : ''}{records.totalCount} bản ghi
            </p>
            <div className="flex gap-2">
              <Button className="min-h-11" disabled={page <= 1} onClick={() => setPage(Math.min(page - 1, Math.max(1, totalPages)))} type="button" variant="outline">Trước</Button>
              <Button className="min-h-11" disabled={!records.hasNextPage} onClick={() => setPage(page + 1)} type="button" variant="outline">Sau</Button>
            </div>
          </nav>}
        </div>}
    </Card>}

    {isAdminView && (
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Khóa công tháng">
          <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
            {isPeriodLocked ? (
              <p>Kỳ công & lương tháng <strong>{month}</strong> hiện đang ở trạng thái <strong>đã chốt ({periodStatus === 'settled' ? 'đã chi trả hoàn tất' : periodStatus === 'partially_paid' ? 'đang chi trả' : 'đã duyệt'})</strong>.</p>
            ) : periodExists ? (
              <p>Kỳ tháng <strong>{month}</strong> đang ở trạng thái Nháp. Bấm nút bên dưới để chốt và khóa chỉnh sửa ca chấm công.</p>
            ) : (
              <p>Tháng <strong>{month}</strong> chưa khởi tạo kỳ lương. Bấm nút bên dưới để tổng hợp công và chốt khóa kỳ.</p>
            )}
          </div>
          <Button
            className="mt-3"
            disabled={isPeriodLocked || initPayrollMutation.isPending || approvePayrollMutation.isPending}
            loading={initPayrollMutation.isPending || approvePayrollMutation.isPending}
            icon={<LockKeyhole size={15} />}
            onClick={() => void handleLockAttendancePeriod()}
            size="sm"
            type="button"
          >
            {isPeriodLocked ? 'Đã khóa kỳ công' : 'Khóa công tháng'}
          </Button>
        </Card>
        <Card title="Mở khóa kỳ công">
          <div className="space-y-2.5">
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              {canUnlockPeriod
                ? `Kỳ tháng ${month} đang khóa. Nhập lý do để mở khóa và cho phép điều chỉnh chấm công/lương.`
                : periodStatus === 'partially_paid' || periodStatus === 'settled'
                  ? `Kỳ tháng ${month} đã phát sinh chi trả, không thể mở khóa.`
                  : `Kỳ tháng ${month} hiện chưa bị khóa.`}
            </div>
            {canUnlockPeriod && (
              <input
                className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                placeholder="Nhập lý do mở khóa kỳ công..."
                type="text"
                value={unlockReason}
                onChange={(event) => setUnlockReason(event.target.value)}
              />
            )}
            <Button
              disabled={!canUnlockPeriod || !unlockReason.trim() || unlockPayrollMutation.isPending}
              loading={unlockPayrollMutation.isPending}
              icon={<ShieldAlert size={15} />}
              onClick={() => void handleUnlockAttendancePeriod()}
              size="sm"
              type="button"
              variant="secondary"
            >
              Mở khóa kỳ công
            </Button>
          </div>
        </Card>
      </div>
    )}
  </div>
}
