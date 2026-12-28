import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/common/Button'
import { Card } from '@/components/common/Card'
import { notify } from '@/components/common/Toast'
import { MainLayout } from '@/components/layout'
import { usePermissions } from '@/hooks/usePermissions'
import { useAuth } from '@/features/auth/auth.hook'
import { workspacePathFor } from '@/features/workspace/workspace.route'
import { EditEmployeeModal } from '../components/EditEmployeeModal'
import { EmployeeRecentShiftsCard } from '../components/EmployeeRecentShiftsCard'
import { HR_EMPLOYEE_STATUS_LABELS } from '../hr-employees.constants'
import {
  useHrEmployeeDetailQuery,
  useHrEmployeeShiftsQuery,
  useResendSetupEmailMutation,
  useUnlockEmployeeMutation,
} from '../hr-employees.hook'
import { formatHrRoleLabel, isHrAdmin, resolveHrRoleCode } from '../hr-role.util'
import { extractHrApiErrorMessage, formatEmployeeCreatedAt } from '../hr-employees.service'
import { formatVnd } from '../hr-payroll.utils'
import { hrPaths } from '../hr.route'

const SHIFT_PAGE_SIZE = 5

export default function EmployeeDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { session, signOut } = useAuth()
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [shiftPageNumber, setShiftPageNumber] = useState(1)
  const [prevEmployeeId, setPrevEmployeeId] = useState(id)
  if (prevEmployeeId !== id) {
    setPrevEmployeeId(id)
    setShiftPageNumber(1)
  }

  const currentUser = session?.user
  const effectiveRoleCode = resolveHrRoleCode(currentUser)
  const isAdmin = isHrAdmin(effectiveRoleCode)
  const { can } = usePermissions()

  const {
    data: employee,
    isLoading,
    isError,
    error,
    refetch,
  } = useHrEmployeeDetailQuery(id)
  const { data: shiftPage, isLoading: isShiftsLoading } = useHrEmployeeShiftsQuery(
    id,
    shiftPageNumber,
    SHIFT_PAGE_SIZE,
  )
  const resendMutation = useResendSetupEmailMutation()
  const unlockMutation = useUnlockEmployeeMutation()

  const navigateFromSidebar = (item: string) => {
    const targetPath = workspacePathFor(item)
    if (targetPath) navigate(targetPath)
  }

  if (!currentUser) {
    return null
  }

  const statusTextColor =
    employee?.status === 'locked' || employee?.status === 'revoked'
      ? 'text-rose-700'
      : employee?.status === 'pending_activation'
        ? 'text-amber-700'
        : 'text-emerald-700'

  const handleResendSetupEmail = async () => {
    if (!employee) return
    try {
      await resendMutation.mutateAsync(employee.id)
      notify.success(`Đã gửi lại email kích hoạt cho ${employee.fullName}.`)
    } catch (error) {
      notify.error(
        error instanceof Error
          ? error.message
          : 'Không thể gửi lại email kích hoạt.',
      )
    }
  }

  const handleUnlockAccount = async () => {
    if (!employee) return
    try {
      await unlockMutation.mutateAsync({
        employeeId: employee.id,
        reason: 'Admin mở khóa tài khoản nhân viên từ màn hình chi tiết.',
      })
      notify.success(`Đã mở khóa tài khoản cho ${employee.fullName}.`)
    } catch (error) {
      notify.error(
        error instanceof Error
          ? error.message
          : 'Không thể mở khóa tài khoản nhân viên.',
      )
    }
  }

  const isLoginLockedOut = Boolean(employee?.isLockedOut)
  const canUnlockAccount =
    isAdmin &&
    Boolean(employee) &&
    employee?.status !== 'revoked' &&
    (employee?.status === 'locked' || isLoginLockedOut || (employee?.failedLoginAttempts ?? 0) > 0)

  const canResendSetupEmail =
    isAdmin && can('Employees.ResendSetupEmail') && Boolean(employee) && employee?.status === 'pending_activation'

  return (
    <MainLayout
      actionButton={
        employee ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {canUnlockAccount && (
              <Button
                className="min-h-[44px] px-4 font-semibold"
                data-testid="hrm01-unlock-account-btn"
                loading={unlockMutation.isPending}
                onClick={() => void handleUnlockAccount()}
                type="button"
                variant="secondary"
              >
                Mở khóa tài khoản
              </Button>
            )}
            {canResendSetupEmail && (
              <Button
                className="min-h-[44px] px-4 font-semibold"
                data-testid="hrm01-resend-setup-btn"
                loading={resendMutation.isPending}
                onClick={() => void handleResendSetupEmail()}
                type="button"
                variant="secondary"
              >
                Gửi lại email kích hoạt
              </Button>
            )}
            {isAdmin ? (
              <Button
                className="min-h-[44px] px-4 font-semibold"
                data-testid="hrm01-edit-profile-btn"
                onClick={() => setIsEditModalOpen(true)}
                type="button"
                variant="primary"
              >
                Chỉnh sửa hồ sơ
              </Button>
            ) : (
              <span className="inline-flex items-center rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600">
                Chỉ Admin được chỉnh sửa hồ sơ
              </span>
            )}
          </div>
        ) : undefined
      }
      breadcrumbs={[
        { label: 'Nhân sự & tiền lương', to: '/hr' },
        { label: 'Danh sách nhân viên', to: `${hrPaths.employees}${location.search}` },
        { label: employee?.fullName ?? id },
      ]}
      currentPath="hr"
      onNavigate={navigateFromSidebar}
      onSignOut={signOut}
      pageSubtitle={
        employee
          ? `Hồ sơ tài khoản và ca trực của ${employee.fullName}`
          : 'Tra cứu thông tin nhân viên'
      }
      pageTitle="Chi tiết nhân viên"
      user={currentUser}
    >
      <div className="space-y-6">
        {isLoading ? (
          <Card>
            <p className="py-8 text-center text-xs text-slate-500">
              Đang tải hồ sơ nhân viên...
            </p>
          </Card>
        ) : isError ? (
          <Card>
            <div className="py-8 text-center" role="alert">
              <p className="text-sm font-semibold text-rose-800">
                Không thể tải hồ sơ nhân viên
              </p>
              <p className="mt-1 text-xs text-rose-700">
                {extractHrApiErrorMessage(error, 'Đã xảy ra lỗi khi tải thông tin nhân viên.')}
              </p>
              <div className="mt-4">
                <Button
                  className="min-h-[44px]"
                  onClick={() => void refetch()}
                  type="button"
                  variant="primary"
                >
                  Thử lại
                </Button>
              </div>
            </div>
          </Card>
        ) : !employee ? (
          <Card>
            <div className="py-8 text-center">
              <p className="text-sm font-semibold text-slate-900">
                Không tìm thấy hồ sơ nhân viên
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Mã nhân viên {id} không tồn tại hoặc đã bị xóa khỏi danh sách.
              </p>
              <div className="mt-4">
                <Link
                  className="inline-flex min-h-[44px] items-center rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  to={`${hrPaths.employees}${location.search}`}
                >
                  Quay lại danh sách nhân viên
                </Link>
              </div>
            </div>
          </Card>
        ) : (
          <>
            <Card
              action={
                <span className={`text-xs font-medium ${statusTextColor}`}>
                  Trạng thái: {HR_EMPLOYEE_STATUS_LABELS[employee.status]}
                  {isLoginLockedOut ? ' (Đang bị khóa tạm do đăng nhập sai)' : ''}
                </span>
              }
              title="Thông tin tài khoản"
            >
              <div className="grid grid-cols-1 gap-x-6 gap-y-5 pt-1 sm:grid-cols-2 lg:grid-cols-4">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">Mã nhân viên</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {employee.code}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">Họ và tên</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {employee.fullName}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">Vai trò</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {formatHrRoleLabel(employee.roleCode)}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">
                    Email đăng nhập
                  </div>
                  <div className="mt-1 truncate text-sm font-semibold text-slate-900">
                    {employee.email}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">
                    Số điện thoại
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {employee.phone}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">Cơ sở</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {employee.branchName}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">
                    Ngày tạo tài khoản
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {formatEmployeeCreatedAt(employee.createdAt)}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">
                    Tên đăng nhập
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {employee.username}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">Lương theo giờ</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {employee.hourlyRate > 0
                      ? `${formatVnd(employee.hourlyRate)}/giờ`
                      : 'Chưa thiết lập'}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">
                    Tài khoản ngân hàng
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {[employee.bankName, employee.bankAccountNumber]
                      .filter(Boolean)
                      .join(' · ') || 'Chưa cập nhật'}
                  </div>
                </div>
              </div>
            </Card>

            <EmployeeRecentShiftsCard
              key={employee.id}
              shifts={shiftPage?.items ?? []}
              page={shiftPage?.page ?? shiftPageNumber}
              pageSize={shiftPage?.pageSize ?? SHIFT_PAGE_SIZE}
              totalCount={shiftPage?.totalCount ?? 0}
              totalPages={shiftPage?.totalPages ?? 1}
              onPageChange={setShiftPageNumber}
              isLoading={isShiftsLoading}
            />
          </>
        )}
      </div>

      <EditEmployeeModal
        employee={employee ?? null}
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
      />
    </MainLayout>
  )
}
