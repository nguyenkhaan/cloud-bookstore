import { CreditCard, ReceiptText, ScanLine } from 'lucide-react'

const steps = [
  {
    title: 'Quét mã sách',
    text: 'Nhân viên quét tem CopyBarcode trên từng cuốn; hệ thống tự nhận diện đúng bản sách cùng giá bán thực tế.',
    Icon: ScanLine,
  },
  {
    title: 'Thanh toán',
    text: 'Hỗ trợ tiền mặt và chuyển khoản PayOS. Hệ thống tự tính tổng tiền, tiền thối và ưu đãi theo hạng thành viên.',
    Icon: CreditCard,
  },
  {
    title: 'In phiếu',
    text: 'Phiếu được in ngay cho khách, đồng thời lưu lại cùng nhân viên và ca thu ngân thực hiện giao dịch.',
    Icon: ReceiptText,
  },
]

export function CounterDay() {
  return (
    <ol className="relative mt-14 grid gap-12 md:grid-cols-3 md:gap-6" aria-label="Các bước của một giao dịch tại quầy">
      <span aria-hidden="true" className="absolute top-4 right-[16.6%] left-[16.6%] hidden border-t-2 border-dashed border-slate-200 md:block" />
      {steps.map(({ title, text, Icon }, index) => (
        <li key={title} data-motion="counter-step" className="group relative">
          <div className="flex justify-center">
            <span className="relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 border-indigo-600 bg-white text-sm font-bold text-indigo-700 transition-colors duration-300 group-[.is-lit]:bg-indigo-600 group-[.is-lit]:text-white motion-reduce:transition-none">
              {index + 1}
            </span>
          </div>
          <div className="mt-6 flex aspect-[4/3] items-center justify-center rounded-2xl border border-slate-200 bg-slate-50">
            <Icon className="size-16 text-indigo-600" strokeWidth={1.25} aria-hidden="true" />
          </div>
          <h3 className="mt-6 text-lg font-bold tracking-tight text-slate-900">{title}</h3>
          <p className="mt-2 text-sm leading-6 text-pretty text-slate-600">{text}</p>
        </li>
      ))}
    </ol>
  )
}
