import { useState } from 'react'
import { Button, ConfirmationDialog, TextField } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { usePermissions } from '@/hooks/usePermissions'
import { useRbacMatrix, useUpdateRbacMatrix } from '../settings.hook'
import type { RbacMatrixItem } from '../settings.type'

export function RbacMatrixSettings({ isAdmin }: { isAdmin: boolean }) {
  const { can } = usePermissions()
  const canEdit = isAdmin && can('Settings.UpdateRbacMatrix')
  const query = useRbacMatrix()
  const mutation = useUpdateRbacMatrix()
  const [draft, setDraft] = useState<RbacMatrixItem[] | null>(null)
  const [search, setSearch] = useState('')
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState(false)
  const items = draft ?? query.data?.items ?? []
  const roles = [
    ['cashierAllowed', 'Thu ngân'], ['warehouseAllowed', 'Quản lý kho'], ['adminAllowed', 'Admin'],
  ] as const

  const save = async () => {
    if (!canEdit || !draft || !reason.trim() || mutation.isPending) return
    try {
      await mutation.mutateAsync({ items: draft, changeReason: reason.trim() })
      setDraft(null)
      setReason('')
      setConfirm(false)
      notify.success('Đã áp dụng quyền mới. Request tiếp theo sử dụng quyền vừa lưu.')
    } catch (error) {
      notify.error(error instanceof Error ? error.message : 'Không thể lưu quyền.')
    }
  }

  if (!canEdit) return <p role="alert">Bạn không có quyền quản trị phân quyền.</p>
  if (query.isError) return <div role="alert"><p>Không thể tải phân quyền. Chưa thể chỉnh sửa.</p><Button onClick={() => void query.refetch()}>Thử lại</Button></div>
  if (query.isPending) return <p role="status">Đang tải phân quyền…</p>

  return <section className="space-y-5" aria-label="Ma trận phân quyền">
    <TextField label="Tìm nghiệp vụ hoặc thao tác" value={search} onChange={e => setSearch(e.target.value)} />
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead><tr><th scope="col" className="p-3">Thao tác</th>{roles.map(([, title]) => <th key={title} scope="col" className="p-3 text-center">{title}</th>)}</tr></thead>
        <tbody>{items.filter(item => `${item.permissionName} ${item.moduleTitle}`.toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi'))).map(item =>
          <tr key={item.permissionCode} className="border-t border-slate-100">
            <th scope="row" className="min-w-52 p-3 font-medium text-slate-800">{item.permissionName}{item.adminOnly && <span className="block text-xs text-slate-500">Chỉ Admin · Quyền được bảo vệ</span>}</th>
            {roles.map(([key, title]) => <td key={key} className="p-1 text-center">
              <label className="inline-flex min-h-11 min-w-11 items-center justify-center">
                <span className="sr-only">{title}: {item.permissionName}</span>
                <input type="checkbox" className="size-5 accent-indigo-600" checked={key === 'adminAllowed' ? true : item[key]} disabled={key === 'adminAllowed' || item.adminOnly || mutation.isPending || (key === 'warehouseAllowed' && item.permissionCode.startsWith('CashSessions.'))}
                  onChange={event => { if (key === 'adminAllowed') return; setDraft(items.map(row => row.permissionCode === item.permissionCode ? { ...row, [key]: event.target.checked } : row)) }} />
              </label>
            </td>)}
          </tr>)}</tbody>
      </table>
    </div>
    <TextField label="Lý do thay đổi quyền" value={reason} disabled={mutation.isPending} onChange={e => setReason(e.target.value)} />
    <div className="flex flex-wrap gap-3">
      <Button disabled={!draft || mutation.isPending} variant="secondary" onClick={() => setDraft(null)}>Hủy thay đổi</Button>
      <Button disabled={!draft || !reason.trim() || mutation.isPending} onClick={() => setConfirm(true)}>Xem lại & Lưu quyền</Button>
    </div>
    {confirm && <ConfirmationDialog title="Áp dụng quyền mới ngay?" message="Người đang đăng nhập cũng chịu quyền mới từ request tiếp theo. Lịch sử lưu người thay đổi, lý do và giá trị trước/sau."
      onClose={() => { if (!mutation.isPending) setConfirm(false) }} actions={<>
        <Button variant="secondary" disabled={mutation.isPending} onClick={() => setConfirm(false)}>Hủy</Button>
        <Button loading={mutation.isPending} onClick={() => void save()}>Xác nhận lưu</Button>
      </>} />}
  </section>
}
