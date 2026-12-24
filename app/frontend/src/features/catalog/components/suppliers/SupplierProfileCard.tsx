import { useState } from 'react'
import type { FormEvent } from 'react'
import { Button, Card, TextField } from '@/components/common'
import type { SupplierItem, UpdateSupplierRequest } from '../../catalog.type'

type SupplierProfileCardProps = {
  canDelete: boolean
  canUpdate: boolean
  canUpdateStatus: boolean
  canViewReceipts: boolean
  isSaving: boolean
  isUpdatingStatus: boolean
  onOpenDeleteConfirm: () => void
  onSave: (request: UpdateSupplierRequest) => Promise<SupplierItem | null>
  onToggleActive: () => Promise<string | null>
  onViewReceipts: () => void
  supplier: SupplierItem
}

export function SupplierProfileCard({
  canDelete,
  canUpdate,
  canUpdateStatus,
  canViewReceipts,
  isSaving,
  isUpdatingStatus,
  onOpenDeleteConfirm,
  onSave,
  onToggleActive,
  onViewReceipts,
  supplier,
}: SupplierProfileCardProps) {
  const [name, setName] = useState(supplier.name)
  const [phone, setPhone] = useState(supplier.phone ?? '')
  const [taxCode, setTaxCode] = useState(supplier.taxCode ?? '')
  const [address, setAddress] = useState(supplier.address ?? '')
  const [errorMessage, setErrorMessage] = useState('')

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canUpdate) return
    const trimmedName = name.trim()
    if (!trimmedName) {
      setErrorMessage('Tên nhà cung cấp không được để trống.')
      return
    }
    setErrorMessage('')
    try {
      const updated = await onSave({
        name: trimmedName,
        phone: phone.trim() || null,
        taxCode: taxCode.trim() || null,
        address: address.trim() || null,
        isActive: supplier.isActive,
      })
      if (updated) {
        setName(updated.name)
        setPhone(updated.phone ?? '')
        setTaxCode(updated.taxCode ?? '')
        setAddress(updated.address ?? '')
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Không thể cập nhật nhà cung cấp.')
    }
  }

  const handleToggle = async () => {
    setErrorMessage('')
    const err = await onToggleActive()
    if (err) setErrorMessage(err)
  }

  return (
    <Card padding="lg">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">Hồ sơ nhà cung cấp đang chọn</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {supplier.code} - {supplier.name}
          </p>
        </div>
        {(canUpdateStatus || canDelete) && (
          <div className="flex items-center gap-2">
            {canUpdateStatus && (
              <Button
                disabled={isUpdatingStatus}
                onClick={() => void handleToggle()}
                type="button"
                variant="outline"
              >
                {supplier.isActive ? 'Ngừng hợp tác' : 'Kích hoạt lại'}
              </Button>
            )}
            {supplier.receiptCount === 0 && canDelete && (
              <Button onClick={onOpenDeleteConfirm} type="button" variant="ghost">
                Xóa
              </Button>
            )}
          </div>
        )}
      </div>

      <form className="mt-5 space-y-5" onSubmit={(e) => void handleSubmit(e)}>
        {errorMessage && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700" role="alert">
            {errorMessage}
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-3">
          <TextField
            disabled={!canUpdate}
            label="Tên pháp lý / Tên nhà cung cấp *"
            onChange={(e) => setName(e.target.value)}
            required
            value={name}
          />
          <TextField
            disabled={!canUpdate}
            label="Số điện thoại liên hệ"
            onChange={(e) => setPhone(e.target.value)}
            value={phone}
          />
          <TextField
            disabled={!canUpdate}
            label="Mã số thuế"
            onChange={(e) => setTaxCode(e.target.value)}
            value={taxCode}
          />
        </div>

        <TextField
          disabled={!canUpdate}
          label="Địa chỉ trụ sở"
          onChange={(e) => setAddress(e.target.value)}
          value={address}
        />

        <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-xs text-indigo-950 flex items-center gap-2.5">
          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-indigo-600 text-[10px] font-bold text-indigo-700">
            i
          </span>
          <span>
            Phiếu nhập đã duyệt không bị thay đổi khi cập nhật hồ sơ nhà cung cấp.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          {canUpdate && (
            <Button loading={isSaving} type="submit" variant="primary">
              Lưu hồ sơ
            </Button>
          )}
          {canViewReceipts && (
            <Button onClick={onViewReceipts} type="button" variant="outline">
              Xem các phiếu nhập
            </Button>
          )}
        </div>
      </form>
    </Card>
  )
}
