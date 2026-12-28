import { useState } from 'react'
import type { FormEvent } from 'react'
import { Button, TextField } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { useCreateSupplierMutation } from '../../catalog.hook'
import type { SupplierItem } from '../../catalog.type'
import { CatalogDialog } from '../CatalogDialog'

type QuickSupplierModalProps = {
  onClose: () => void
  onCreated: (supplier: SupplierItem) => void
}

export function QuickSupplierModal({ onClose, onCreated }: QuickSupplierModalProps) {
  const createSupplier = useCreateSupplierMutation()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [taxCode, setTaxCode] = useState('')
  const [address, setAddress] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) {
      setErrorMessage('Vui lòng nhập tên nhà cung cấp.')
      return
    }

    setErrorMessage('')
    try {
      const created = await createSupplier.mutateAsync({
        name: trimmedName,
        phone: phone.trim() || null,
        taxCode: taxCode.trim() || null,
        address: address.trim() || null,
        isActive: true,
      })
      notify.success(`Đã tạo nhanh nhà cung cấp "${created.name}" (${created.code}).`)
      onCreated(created)
      onClose()
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Không thể tạo nhà cung cấp.')
    }
  }

  return (
    <CatalogDialog onClose={onClose} title="Tạo nhanh nhà cung cấp">
      <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
        {errorMessage && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700" role="alert">
            {errorMessage}
          </div>
        )}
        <TextField
          label="Tên nhà cung cấp *"
          onChange={(e) => setName(e.target.value)}
          placeholder="VD: NXB Kim Đồng"
          required
          value={name}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="Số điện thoại"
            onChange={(e) => setPhone(e.target.value)}
            placeholder="0901..."
            value={phone}
          />
          <TextField
            label="Mã số thuế"
            onChange={(e) => setTaxCode(e.target.value)}
            placeholder="0301..."
            value={taxCode}
          />
        </div>
        <TextField
          label="Địa chỉ"
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Địa chỉ trụ sở..."
          value={address}
        />
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button onClick={onClose} type="button" variant="ghost">
            Hủy
          </Button>
          <Button loading={createSupplier.isPending} type="submit" variant="primary">
            Tạo & Chọn ngay
          </Button>
        </div>
      </form>
    </CatalogDialog>
  )
}
