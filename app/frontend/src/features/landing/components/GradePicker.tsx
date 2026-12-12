import { useState } from 'react'
import { cn } from '@/lib/cn'

const grades = [
  { id: 'A', condition: 'Còn khoảng 90–99%', note: 'Sách gần như mới, gáy thẳng, trang sạch.' },
  { id: 'B', condition: 'Còn khoảng 70–89%', note: 'Sách đã qua sử dụng, có vài vết nhỏ ở bìa hoặc góc.' },
  { id: 'C', condition: 'Còn khoảng 50–69%', note: 'Sách cũ rõ rệt, bìa sờn và có thể ố vàng.' },
  { id: 'D', condition: 'Dưới 50%', note: 'Sách hư hỏng nhiều, thường được từ chối hoặc chỉ nhận thanh lý.' },
] as const

type GradeId = (typeof grades)[number]['id']

/** Used-book grades: point at or tab to a letter to read what it means. */
export function GradePicker() {
  const [active, setActive] = useState<GradeId>('B')
  const current = grades.find((grade) => grade.id === active) ?? grades[1]

  return (
    <div>
      <p className="text-sm font-semibold text-slate-700" id="lp-grades-title">
        Thẩm định sách thu mua
      </p>
      <div className="mt-3 flex gap-3" role="group" aria-labelledby="lp-grades-title">
        {grades.map((grade) => {
          const isActive = grade.id === active
          return (
            <button
              key={grade.id}
              type="button"
              aria-pressed={isActive}
              aria-describedby="lp-grade-note"
              onClick={() => setActive(grade.id)}
              onFocus={() => setActive(grade.id)}
              onMouseEnter={() => setActive(grade.id)}
              className={cn(
                'flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border text-base font-bold transition-[background-color,border-color,color,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 motion-reduce:transition-none',
                isActive
                  ? 'scale-105 border-indigo-600 bg-indigo-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900',
              )}
            >
              {grade.id}
            </button>
          )
        })}
      </div>
      <div
        id="lp-grade-note"
        aria-live="polite"
        className="mt-4 flex items-start gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3"
      >
        <div className="w-16 shrink-0 pt-1" aria-hidden="true">
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className={cn(
                'h-full rounded-full bg-indigo-600 transition-[width] duration-300 motion-reduce:transition-none',
                { A: 'w-[95%]', B: 'w-[80%]', C: 'w-[60%]', D: 'w-[30%]' }[current.id],
              )}
            />
          </div>
        </div>
        <p className="text-sm leading-6 text-slate-600">
          <span className="font-semibold text-slate-900">
            Loại {current.id} · {current.condition}.
          </span>{' '}
          {current.note}
        </p>
      </div>
    </div>
  )
}
