import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ExternalLink, History, Trash2 } from 'lucide-react'
import { Button, StatCard } from '@/components/common'
import { notify } from '@/components/common/Toast'
import { useApprovalsStatsQuery } from '@/features/approvals/approvals.hook'
import { copyStatusLabel, formatVnd } from '@/features/approvals/approvals.presentation'
import type { BookCopyStatus } from '@/features/approvals/approvals.type'
import { AdjustmentDetailDrawer } from '@/features/approvals/components/AdjustmentDetailDrawer'
import { CreateAdjustmentModal } from '@/features/approvals/components/CreateAdjustmentModal'
import type { DiscrepancyRow } from '@/features/approvals/components/CreateAdjustmentModal'
import { useAuth } from '@/features/auth/auth.hook'
import { usePermissions } from '@/hooks/usePermissions'
import { useScreenAccess } from '@/hooks/useScreenAccess'
import { getCopyByBarcode } from '../catalog.service'
import { WarehouseWorkspace } from '../components/WarehouseWorkspace'
import { AdjustmentRequestsModal } from '../components/inventory-check/AdjustmentRequestsModal'
import {
  addScannedCopy,
  buildDiscrepancyRowsFromCopies,
  removeScannedCopy,
  toggleAllScannedCopies,
  toggleScannedCopySelection,
  type ScannedInventoryCopy,
} from '../components/inventory-check/inventory-check.utils'

export default function InventoryCheckPage() {
  const navigate = useNavigate()
  const { session } = useAuth()
  const { can } = usePermissions()
  const screenAccess = useScreenAccess('inventoryCheck')
  const canCreateRequest = screenAccess.canUpdate && can('InventoryAdjustmentRequests.CreateRequest')
  const canDecideRequest = screenAccess.canUpdate && can('InventoryAdjustmentRequests.UpdateRequestStatus')

  const [scanInput, setScanInput] = useState('')
  const [scanning, setScanning] = useState(false)
  const [scannedCopies, setScannedCopies] = useState<ScannedInventoryCopy[]>([])
  const [scanError, setScanError] = useState('')

  const [isRequestsModalOpen, setIsRequestsModalOpen] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [modalSeed, setModalSeed] = useState(0)
  const [modalRows, setModalRows] = useState<DiscrepancyRow[] | undefined>(undefined)
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null)

  const {
    data: stats,
    isError: isStatsError,
    refetch: refetchStats,
  } = useApprovalsStatsQuery()

  const currentUserId = session?.user?.id
  const currentUserName = session?.user?.name ?? 'Thủ kho'
  const isAdmin = canDecideRequest

  const selectedCopies = useMemo(
    () => scannedCopies.filter((copy) => copy.selected),
    [scannedCopies],
  )
  const allSelected = scannedCopies.length > 0 && selectedCopies.length === scannedCopies.length

  const openModal = (rows?: DiscrepancyRow[]) => {
    if (!canCreateRequest) return
    setModalRows(rows)
    setModalSeed((seed) => seed + 1)
    setIsModalOpen(true)
  }

  const handleScanSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const barcode = scanInput.trim()
    if (!barcode || scanning) return

    setScanning(true)
    setScanError('')
    try {
      const copy = await getCopyByBarcode(barcode)
      const result = addScannedCopy(
        scannedCopies,
        copy,
        new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      )
      if (!result.added) {
        notify.error(`Mã vạch ${copy.copyBarcode} đã có trong phiên kiểm kê hiện tại.`)
      } else {
        setScannedCopies(result.items)
        notify.success(`Đã quét ${copy.copyBarcode} (${copy.titleName ?? 'Bản sách'}).`)
      }
      setScanInput('')
    } catch (cause) {
      setScanError(cause instanceof Error ? cause.message : 'Không tìm thấy bản sách với mã vạch này.')
    } finally {
      setScanning(false)
    }
  }

  const handleCreateFromCopies = (copies: readonly ScannedInventoryCopy[]) => {
    if (!canCreateRequest || copies.length === 0) return
    openModal(buildDiscrepancyRowsFromCopies(copies))
  }

  return (
    <WarehouseWorkspace
      action={
        canCreateRequest ? (
          <Button onClick={() => openModal()} type="button" variant="primary">
            + Lập đề nghị điều chỉnh kho
          </Button>
        ) : undefined
      }
      title="Kiểm kê kho định kỳ & Đối soát sai lệch"
    >
      <div className="space-y-6">
        {isStatsError ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center justify-between gap-3" role="alert">
            <span>Không tải được số liệu tổng quan đề nghị điều chỉnh kho.</span>
            <button
              className="font-bold text-rose-700 underline hover:text-rose-900"
              onClick={() => void refetchStats()}
              type="button"
            >
              Thử lại
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              description="Tất cả đề nghị điều chỉnh"
              label="Tổng đề nghị"
              value={stats?.total ?? 0}
            />
            <StatCard
              description="Đang chờ quản lý duyệt"
              label="Chờ duyệt"
              value={stats?.pendingApproval ?? 0}
              valueColor="amber"
            />
            <StatCard
              description="Đã duyệt hoặc đã áp dụng vào kho"
              label="Đã duyệt & Áp dụng"
              value={(stats?.approved ?? 0) + (stats?.applied ?? 0)}
              valueColor="emerald"
            />
            <StatCard
              description="Từ chối hoặc người tạo hủy"
              label="Từ chối / Đã hủy"
              value={(stats?.rejected ?? 0) + (stats?.cancelled ?? 0)}
              valueColor="rose"
            />
          </div>
        )}

        <section
          aria-label="Phiên quét kiểm kê theo mã vạch"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Phiên quét kiểm kê tại kệ</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Người kiểm: <strong className="text-slate-800">{currentUserName}</strong> · Quét liên tiếp từng cuốn để đối chiếu trạng thái; tồn kho chỉ thay đổi sau khi Quản lý duyệt đề nghị.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                icon={<History className="h-4 w-4" />}
                onClick={() => setIsRequestsModalOpen(true)}
                type="button"
                variant="outline"
              >
                Đề nghị đã lập ({stats?.total ?? 0})
              </Button>
              <Button
                icon={<ExternalLink className="h-4 w-4" />}
                onClick={() => navigate('/approvals')}
                type="button"
                variant="ghost"
              >
                Trung tâm Phê duyệt
              </Button>
            </div>
          </div>

          <form className="flex flex-wrap gap-2" onSubmit={(e) => void handleScanSubmit(e)}>
            <input
              aria-label="Quét hoặc nhập CopyBarcode cần kiểm kê"
              className="flex-1 min-w-60 rounded-xl border-2 border-indigo-200 bg-indigo-50/20 py-3 px-4 font-mono text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:bg-white focus:outline-hidden"
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Quét hoặc nhập CopyBarcode để thêm vào phiên kiểm kê..."
              type="text"
              value={scanInput}
            />
            <Button disabled={scanning} type="submit" variant="primary">
              {scanning ? 'Đang tra cứu...' : 'Quét / Tra cứu'}
            </Button>
          </form>

          {scanError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800" role="alert">
              {scanError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
            <p className="text-xs text-slate-600">
              Đã quét <strong className="text-slate-900">{scannedCopies.length}</strong> bản sách trong phiên hiện tại
              {selectedCopies.length > 0 && (
                <>
                  {' · '}Đang chọn <strong className="text-indigo-700">{selectedCopies.length}</strong> cuốn có sai lệch
                </>
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {canCreateRequest && selectedCopies.length > 0 && (
                <Button
                  onClick={() => handleCreateFromCopies(selectedCopies)}
                  size="sm"
                  type="button"
                  variant="primary"
                >
                  Lập đề nghị cho {selectedCopies.length} cuốn đã chọn
                </Button>
              )}
              {scannedCopies.length > 0 && (
                <Button
                  onClick={() => setScannedCopies([])}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Xóa phiên quét
                </Button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-slate-600 font-semibold">
                <tr>
                  <th className="w-10 px-3 py-2.5 text-center" scope="col">
                    <input
                      aria-label="Chọn tất cả bản sách đã quét"
                      checked={allSelected}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
                      disabled={scannedCopies.length === 0}
                      onChange={(e) => setScannedCopies((prev) => toggleAllScannedCopies(prev, e.target.checked))}
                      type="checkbox"
                    />
                  </th>
                  <th className="px-4 py-2.5 text-left" scope="col">CopyBarcode / Đầu sách</th>
                  <th className="px-3 py-2.5 text-left" scope="col">Vị trí kệ</th>
                  <th className="px-3 py-2.5 text-left" scope="col">Trạng thái hệ thống</th>
                  <th className="px-3 py-2.5 text-left" scope="col">Giá bán</th>
                  <th className="px-3 py-2.5 text-left" scope="col">Giờ quét</th>
                  <th className="px-4 py-2.5 text-right" scope="col">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {scannedCopies.length === 0 ? (
                  <tr>
                    <td className="px-4 py-10 text-center text-slate-400" colSpan={7}>
                      Chưa có bản sách nào trong phiên quét. Quét mã vạch từng cuốn trên kệ để đối chiếu trạng thái thực tế với hệ thống.
                    </td>
                  </tr>
                ) : (
                  scannedCopies.map((copy) => (
                    <tr
                      className={copy.selected ? 'bg-indigo-50/40' : 'hover:bg-slate-50/70'}
                      key={copy.id}
                    >
                      <td className="px-3 py-3 text-center">
                        <input
                          aria-label={`Chọn bản sách ${copy.copyBarcode}`}
                          checked={copy.selected}
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
                          onChange={() => setScannedCopies((prev) => toggleScannedCopySelection(prev, copy.id))}
                          type="checkbox"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-mono font-bold text-indigo-700 block">{copy.copyBarcode}</span>
                        <span className="text-slate-700 block">{copy.titleName}</span>
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-600">{copy.shelfCode || '—'}</td>
                      <td className="px-3 py-3 font-semibold text-slate-800">
                        {copyStatusLabel(copy.status as BookCopyStatus)}
                      </td>
                      <td className="px-3 py-3 text-slate-700">{formatVnd(copy.sellingPrice)}</td>
                      <td className="px-3 py-3 font-mono text-slate-500">{copy.scannedAt}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {canCreateRequest && (
                            <Button
                              onClick={() => handleCreateFromCopies([copy])}
                              size="sm"
                              type="button"
                              variant="outline"
                            >
                              Lập đề nghị
                            </Button>
                          )}
                          <button
                            aria-label={`Gỡ ${copy.copyBarcode} khỏi phiên quét`}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            onClick={() => setScannedCopies((prev) => removeScannedCopy(prev, copy.id))}
                            type="button"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {isRequestsModalOpen && (
        <AdjustmentRequestsModal
          onClose={() => setIsRequestsModalOpen(false)}
          onNavigateApprovals={() => {
            setIsRequestsModalOpen(false)
            navigate('/approvals')
          }}
          onSelectRequest={(requestId) => {
            setIsRequestsModalOpen(false)
            setSelectedRequestId(requestId)
          }}
        />
      )}

      <AdjustmentDetailDrawer
        currentUserId={currentUserId}
        isAdmin={isAdmin}
        onClose={() => setSelectedRequestId(null)}
        requestId={selectedRequestId}
      />

      {canCreateRequest && (
        <CreateAdjustmentModal
          initialRows={modalRows}
          isOpen={isModalOpen}
          key={modalSeed}
          onClose={() => setIsModalOpen(false)}
          onSuccess={() => {
            notify.success('Đã gửi đề nghị điều chỉnh kho thành công! Bạn có thể tiếp tục kiểm kê hoặc xem trong "Đề nghị đã lập".')
            setScannedCopies((prev) => toggleAllScannedCopies(prev, false))
            setIsModalOpen(false)
          }}
        />
      )}
    </WarehouseWorkspace>
  )
}
