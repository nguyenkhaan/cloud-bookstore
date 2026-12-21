import { useState } from 'react'
import type { FormEvent } from 'react'
import { Button, Card, TextField } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { usePermissions } from '@/hooks/usePermissions'
import { useBuybackPolicy, useUpdateBuybackPolicy } from '../settings.hook'
import type { BuybackGradeRule, BuybackPolicyConfig } from '../settings.type'

type Draft = {
  singleItemApprovalLimit: string
  slipTotalApprovalLimit: string
  grades: BuybackGradeRule[]
  changeReason: string
}

const toDraft = (policy: BuybackPolicyConfig): Draft => ({
  singleItemApprovalLimit: String(policy.singleItemApprovalLimit),
  slipTotalApprovalLimit: String(policy.slipTotalApprovalLimit),
  grades: policy.grades.map((grade) => ({ ...grade })),
  changeReason: '',
})

export function BuybackPolicySettings({ isAdmin }: { isAdmin: boolean }) {
  const { can } = usePermissions()
  const canEdit = isAdmin && can('Settings.UpdateBuybackPolicy')
  const query = useBuybackPolicy()
  const mutation = useUpdateBuybackPolicy()
  const [draft, setDraft] = useState<Draft | null>(null)

  if (query.isPending) return <Card><p className="text-sm text-slate-600">Đang tải cấu hình thu mua…</p></Card>
  if (query.isError || !query.data) {
    return (
      <Card>
        <p role="alert" className="text-sm text-rose-700">Không tải được cấu hình thu mua.</p>
        <Button className="mt-3" size="sm" onClick={() => void query.refetch()}>Thử lại</Button>
      </Card>
    )
  }

  const current = draft ?? toDraft(query.data)
  const update = (patch: Partial<Draft>) => setDraft({ ...current, ...patch })
  const updateGrade = (index: number, patch: Partial<BuybackGradeRule>) =>
    update({ grades: current.grades.map((grade, i) => (i === index ? { ...grade, ...patch } : grade)) })

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!canEdit) return
    try {
      const saved = await mutation.mutateAsync({
        singleItemApprovalLimit: Number(current.singleItemApprovalLimit),
        slipTotalApprovalLimit: Number(current.slipTotalApprovalLimit),
        grades: current.grades,
        changeReason: current.changeReason,
      })
      setDraft(toDraft(saved))
      notify.success('Đã lưu cấu hình thu mua.')
    } catch (error) {
      notify.error(error instanceof Error ? error.message : 'Không lưu được cấu hình thu mua.')
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)}>
      <Card title="Hạn mức cần Admin duyệt">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Giá một cuốn vượt (VNĐ)"
            inputMode="numeric"
            disabled={!canEdit}
            value={current.singleItemApprovalLimit}
            onChange={(event) => update({ singleItemApprovalLimit: event.target.value.replace(/\D/g, '') })}
          />
          <TextField
            label="Tổng phiếu vượt (VNĐ)"
            inputMode="numeric"
            disabled={!canEdit}
            value={current.slipTotalApprovalLimit}
            onChange={(event) => update({ slipTotalApprovalLimit: event.target.value.replace(/\D/g, '') })}
          />
        </div>
      </Card>

      <Card className="mt-6" title="Khung giá gợi ý theo Grade (% giá bìa)" padding="none">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-3">Grade</th>
                <th scope="col" className="px-4 py-3">Tối thiểu (%)</th>
                <th scope="col" className="px-4 py-3">Tối đa (%)</th>
                <th scope="col" className="px-4 py-3">Cảnh báo từ chối</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {current.grades.map((grade, index) => (
                <tr key={grade.grade}>
                  <th scope="row" className="px-4 py-3 font-semibold text-slate-900">{grade.grade}</th>
                  <td className="px-4 py-2">
                    <input
                      aria-label={`Grade ${grade.grade} tối thiểu`}
                      className="min-h-11 w-24 rounded-lg border border-slate-300 px-3 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:bg-slate-50"
                      disabled={!canEdit}
                      inputMode="decimal"
                      value={grade.minPctOfCover}
                      onChange={(event) => updateGrade(index, { minPctOfCover: Number(event.target.value) || 0 })}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <input
                      aria-label={`Grade ${grade.grade} tối đa`}
                      className="min-h-11 w-24 rounded-lg border border-slate-300 px-3 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:bg-slate-50"
                      disabled={!canEdit}
                      inputMode="decimal"
                      value={grade.maxPctOfCover}
                      onChange={(event) => updateGrade(index, { maxPctOfCover: Number(event.target.value) || 0 })}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <input
                      aria-label={`Grade ${grade.grade} cảnh báo từ chối`}
                      type="checkbox"
                      className="size-5 accent-indigo-600"
                      disabled={!canEdit}
                      checked={grade.warnReject}
                      onChange={(event) => updateGrade(index, { warnReject: event.target.checked })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {canEdit && (
        <Card className="mt-6">
          <TextField
            label="Lý do thay đổi"
            required
            value={current.changeReason}
            onChange={(event) => update({ changeReason: event.target.value })}
          />
          <Button
            className="mt-4"
            type="submit"
            variant="primary"
            loading={mutation.isPending}
            disabled={!current.changeReason.trim()}
          >
            Lưu cấu hình
          </Button>
        </Card>
      )}
    </form>
  )
}
