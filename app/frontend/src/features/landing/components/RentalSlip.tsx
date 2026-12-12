import { Barcode } from '@/features/landing/components/Barcode'
import { GradePicker } from '@/features/landing/components/GradePicker'

const rows = [
  { label: 'Tên sách', value: 'Dế Mèn phiêu lưu ký' },
  { label: 'Ngày thuê', value: '12/12/2026', mono: true },
  { label: 'Hẹn trả', value: '19/12/2026', mono: true },
  { label: 'Phí thuê', value: '3.000 ₫ / ngày', mono: true },
  { label: 'Tiền cọc', value: '68.000 ₫', mono: true, stamped: true },
]

/** Zigzag bottom edge where the slip was torn off the roll. */
function TornEdge() {
  const teeth = Array.from({ length: 24 }, (_, index) => `L ${index * 10 + 5} 8 L ${index * 10 + 10} 0`).join(' ')
  return (
    <svg aria-hidden="true" viewBox="0 0 240 9" preserveAspectRatio="none" className="block h-2.5 w-full">
      <path d={`M 0 0 ${teeth} L 240 0 Z`} className="fill-white stroke-none" />
      <path d={`M 0 0 ${teeth}`} className="fill-none stroke-slate-200" strokeWidth="1" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** A rental slip as it comes off the counter printer: the store's part and the customer's stub. */
export function RentalSlip() {
  return (
    <div className="mx-auto w-full max-w-md">
      <div className="drop-shadow-xs">
        <article className="relative rounded-t-2xl border border-b-0 border-slate-200 bg-white" aria-labelledby="lp-slip-title">
          <div className="px-6 pt-6 sm:px-8 sm:pt-8">
            <header className="flex items-baseline justify-between gap-4 border-b border-slate-200 pb-4">
              <h3 className="text-base font-bold text-slate-900" id="lp-slip-title">
                Phiếu thuê
              </h3>
              <span className="font-mono text-xs text-slate-500">PT-2612-0142</span>
            </header>
            <dl className="divide-y divide-slate-100">
              {rows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-6 py-3 text-sm">
                  <dt className="text-slate-500">{row.label}</dt>
                  <dd className={row.mono ? 'flex items-center gap-3 font-mono font-medium text-slate-900' : 'text-right font-medium text-slate-900'}>
                    {row.stamped && (
                      <span data-motion="deposit-stamp" className="inline-block -rotate-6 rounded-md border-2 border-indigo-600 px-2 py-0.5 font-sans text-xs font-bold text-indigo-700">
                        Đã nhận
                      </span>
                    )}
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="relative mt-5 h-0 border-t-2 border-dashed border-slate-200" aria-hidden="true">
            <span className="absolute -top-3 -left-3 h-6 w-6 rounded-full border border-slate-200 bg-slate-50" />
            <span className="absolute -top-3 -right-3 h-6 w-6 rounded-full border border-slate-200 bg-slate-50" />
          </div>
        </article>

        <div data-motion="slip-stub">
          <div className="flex items-end justify-between gap-6 border-x border-slate-200 bg-white px-6 pt-5 pb-5 sm:px-8">
            <div>
              <p className="text-xs font-semibold text-slate-900">Xé phiếu</p>
            </div>
            <Barcode code="MS-0004821" className="w-40" />
          </div>
          <TornEdge />
        </div>
      </div>

      <div className="mt-10">
        <GradePicker />
      </div>
    </div>
  )
}
