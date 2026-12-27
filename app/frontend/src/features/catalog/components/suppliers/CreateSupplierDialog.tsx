import { useState } from 'react'
import type { FormEvent } from 'react'
import { Button, TextField } from '@/components/common'
import type { CreateSupplierRequest } from '../../catalog.type'
import { CatalogDialog } from '../CatalogDialog'

type CreateSupplierDialogProps = {
  isPending: boolean
  onClose: () => void
  onSubmit: (request: CreateSupplierRequest) => Promise<void>
}

export function CreateSupplierDialog({
  isPending,
  onClose,
  onSubmit,
}: CreateSupplierDialogProps) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [taxCode, setTaxCode] = useState('')
  const [address, setAddress] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!name.trim()) {
      setErrorMessage('Vui lòng nhập tên nhà cung cấp.')
      return
    }
    setErrorMessage('')
    try {
      await onSubmit({
        name: name.trim(),
        phone: phone.trim() || null,
        taxCode: taxCode.trim() || null,
        address: address.trim() || null,
        isActive: true,
      })
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Không thể tạo nhà cung cấp.')
    }
  }

  return (
    <CatalogDialog onClose={onClose} title="Thêm nhà cung cấp mới">
      <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
        {errorMessage && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
            {errorMessage}
          </p>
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
            placeholder="VD: 028 3930 5247"
            value={phone}
          />
          <TextField
            label="Mã số thuế"
            onChange={(e) => setTaxCode(e.target.value)}
            placeholder="VD: 0100108240"
            value={taxCode}
          />
        </div>
        <TextField
          label="Địa chỉ trụ sở"
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Số nhà, đường, quận/huyện, tỉnh/thành phố"
          value={address}
        />
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button onClick={onClose} type="button" variant="ghost">
            Hủy
          </Button>
          <Button loading={isPending} type="submit" variant="primary">
            Tạo nhà cung cấp
          </Button>
        </div>
      </form>
    </CatalogDialog>
  )
}
