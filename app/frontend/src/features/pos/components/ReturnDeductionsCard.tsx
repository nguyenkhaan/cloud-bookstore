import { Card } from '@/components/common'
import type { RentalDetail, ReturnQuote } from '../pos-rental.type'
import { formatVnd } from '../pos-transaction.utils'

/** How the return settlement was computed, one row per kind of deduction. */
export function ReturnDeductionsCard({ quote, detail }: { quote: ReturnQuote; detail: RentalDetail | null }) {
  return (
    <Card title="Căn cứ khấu trừ">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-xs">
          <thead className="text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-2 py-2">Khoản mục</th>
              <th className="px-2 py-2">Ghi chú tính toán</th>
              <th className="px-2 py-2 text-right">Số tiền</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="px-2 py-2.5 font-semibold">Phí thuê thực tế</td>
              <td className="px-2 py-2.5 text-slate-500">Làm tròn lên block 24h, áp giảm hạng</td>
              <td className="px-2 py-2.5 text-right">{formatVnd(quote.totalRentFee)}</td>
            </tr>
            <tr>
              <td className="px-2 py-2.5 font-semibold">Phí gia hạn thực tế</td>
              <td className="px-2 py-2.5 text-slate-500">Phần ngày giữ vượt hạn gốc (không tính trùng)</td>
              <td className="px-2 py-2.5 text-right">{formatVnd(quote.totalExtensionFee)}</td>
            </tr>
            <tr>
              <td className="px-2 py-2.5 font-semibold">Phạt trả trễ</td>
              <td className="px-2 py-2.5 text-slate-500">{detail ? `Sau ${detail.policy.gracePeriodHours}h miễn phạt, ${detail.policy.latePenaltyRatePct}% đơn giá` : '—'}</td>
              <td className="px-2 py-2.5 text-right text-rose-600">{formatVnd(quote.totalLatePenalty)}</td>
            </tr>
            <tr>
              <td className="px-2 py-2.5 font-semibold">Bồi thường hư hỏng</td>
              <td className="px-2 py-2.5 text-slate-500">Theo khung chính sách hoặc mức Admin duyệt</td>
              <td className="px-2 py-2.5 text-right text-rose-600">{formatVnd(quote.totalDamagePenalty)}</td>
            </tr>
            <tr>
              <td className="px-2 py-2.5 font-semibold">Giữ cọc sách mất</td>
              <td className="px-2 py-2.5 text-slate-500">100% cọc cuốn mất (không tính thêm phí thuê/trễ)</td>
              <td className="px-2 py-2.5 text-right text-rose-600">{formatVnd(quote.totalLostRetained)}</td>
            </tr>
            <tr className="bg-slate-50 font-semibold">
              <td className="px-2 py-2.5">Chi tiêu hợp lệ cộng vào hạng</td>
              <td className="px-2 py-2.5 text-slate-500">Chỉ gồm phí thuê + phí gia hạn</td>
              <td className="px-2 py-2.5 text-right font-semibold text-slate-900">{formatVnd(quote.eligibleSpendGain)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  )
}
