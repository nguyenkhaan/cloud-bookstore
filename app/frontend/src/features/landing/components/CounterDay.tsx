import { useState } from 'react'
import { ImageIcon } from 'lucide-react'

// Photographs supplied by the store; drop the files into app/frontend/public/images/landing/.
const steps = [
  {
    title: 'Quét mã sách',
    text: 'Nhân viên quét tem CopyBarcode trên từng cuốn; hệ thống tự nhận diện đúng bản sách cùng giá bán thực tế.',
    image: '/images/landing/quay-1-quet-ma.jpg',
    alt: 'Nhân viên quét tem mã trên cuốn sách tại quầy',
  },
  {
    title: 'Thanh toán',
    text: 'Hỗ trợ tiền mặt và chuyển khoản VietQR. Hệ thống tự tính tổng tiền, tiền thối và ưu đãi theo hạng thành viên.',
    image: '/images/landing/quay-2-thanh-toan.jpg',
    alt: 'Khách thanh toán tại quầy thu ngân',
  },
  {
    title: 'In phiếu',
    text: 'Phiếu được in ngay cho khách, đồng thời lưu lại cùng nhân viên và ca thu ngân thực hiện giao dịch.',
    image: '/images/landing/quay-3-in-phieu.jpg',
    alt: 'Phiếu bán hàng vừa được in ra tại quầy',
  },
]

/** A step photograph; until the store's file is in place, a quiet frame names the file it expects. */
function StepPhoto({ src, alt }: { src: string; alt: string }) {
  const [missing, setMissing] = useState(false)

  return (
    <div className="group/photo relative aspect-[4/3] overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
      {missing ? (
        <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-slate-400">
          <ImageIcon size={28} aria-hidden="true" />
          <span className="font-mono text-xs break-all text-slate-500">{src.split('/').pop()}</span>
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setMissing(true)}
          className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover/photo:scale-[1.02] motion-reduce:transition-none"
        />
      )}
    </div>
  )
}

/** One sale at the counter, in the three steps staff carry out. */
export function CounterDay() {
  return (
    <ol className="relative mt-14 grid gap-12 md:grid-cols-3 md:gap-6" aria-label="Các bước của một giao dịch tại quầy">
      <span
        aria-hidden="true"
        className="absolute top-4 right-[16.6%] left-[16.6%] hidden border-t-2 border-dashed border-slate-200 md:block"
      />
      {steps.map(({ title, text, image, alt }, index) => (
        <li key={title} data-motion="counter-step" className="group relative">
          <div className="flex justify-center">
            <span className="relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 border-indigo-600 bg-white text-sm font-bold text-indigo-700 transition-colors duration-300 group-[.is-lit]:bg-indigo-600 group-[.is-lit]:text-white motion-reduce:transition-none">
              {index + 1}
            </span>
          </div>
          <div className="mt-6">
            <StepPhoto src={image} alt={alt} />
          </div>
          <h3 className="mt-6 text-lg font-bold tracking-tight text-slate-900">{title}</h3>
          <p className="mt-2 text-sm leading-6 text-pretty text-slate-600">{text}</p>
        </li>
      ))}
    </ol>
  )
}
