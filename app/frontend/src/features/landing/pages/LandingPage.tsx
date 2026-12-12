import { useRef, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '@/components/common/Logo'
import { brand } from '@/lib/brand'
import { cn } from '@/lib/cn'
import { BookLink, BookPages, BookProvider } from '@/features/landing/components/Book'
import { useBook, type BookPage } from '@/features/landing/book.context'
import { CounterDay } from '@/features/landing/components/CounterDay'
import { CounterStage } from '@/features/landing/components/CounterStage'
import { SectionHeading } from '@/features/landing/components/SectionHeading'
import { LandingAction } from '@/features/landing/components/LandingAction'
import { MistLayer } from '@/features/landing/components/MistLayer'
import { Photo } from '@/features/landing/components/Photo'
import { RentalSlip } from '@/features/landing/components/RentalSlip'
import { useLandingMotion } from '@/features/landing/landing.motion'
import '@/features/landing/landing.css'

const wrap = 'mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8'
const sectionLead = 'mt-5 max-w-[60ch] text-base leading-7 text-pretty text-slate-600 sm:text-lg sm:leading-8'
const navLink =
  'inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600'

const rentalNotes = [
  { title: 'Tiền cọc', text: 'Bằng 100% giá bán thực tế của bản sách được thuê, không tính theo giá bìa.' },
  { title: 'Phí thuê', text: 'Tính theo số ngày thuê thực tế và được quyết toán khi khách trả sách.' },
  {
    title: 'Thu mua sách cũ',
    text: 'Mỗi cuốn được thẩm định theo Grade A–D; Grade là cơ sở để hệ thống đề xuất khoảng giá thu mua.',
  },
]

const roles = [
  {
    name: 'Thu ngân',
    text: 'Thực hiện bán sách, cho thuê, nhận trả và thu mua sách cũ; mở và đóng ca thu ngân để đối soát két tiền cuối ca.',
  },
  {
    name: 'Quản lý kho',
    text: 'Quản lý danh mục sách, nhập hàng từ nhà cung cấp, in tem CopyBarcode và tổ chức kiểm kê.',
  },
  {
    name: 'Admin',
    text: 'Quản lý tài khoản, cấu hình chính sách và phê duyệt các trường hợp ngoại lệ như điều chỉnh giá hay chênh lệch kho.',
  },
]

const pages: BookPage[] = [
  { id: 'gioi-thieu', title: 'Giới thiệu Mây Portal', tone: 'bg-white' },
  { id: 'ban-thue-thu-mua', title: 'Bán, cho thuê và thu mua sách cũ', tone: 'bg-white' },
  { id: 'o-quay', title: 'Giao dịch tại quầy', tone: 'bg-slate-50' },
  { id: 'ai-dung', title: 'Phân quyền theo vai trò', tone: 'bg-white' },
  { id: 'thue-mua', title: 'Cho thuê và thu mua sách', tone: 'bg-slate-50' },
  { id: 'bat-dau', title: 'Bắt đầu ca làm việc', tone: 'bg-white' },
]

/** Runs page motion with the book's current page, so moments replay when their page is turned to. */
function MotionDirector({ root }: { root: RefObject<HTMLDivElement | null> }) {
  const { bookMode, activeId } = useBook()
  useLandingMotion(root, { bookMode, activeId })
  return null
}

const subscribeScroll = (notify: () => void) => {
  window.addEventListener('scroll', notify, { passive: true })
  return () => window.removeEventListener('scroll', notify)
}

/**
 * Over the hero the header turns see-through so the mist runs under it unbroken;
 * elsewhere it keeps its white bar and rule.
 */
function LandingHeader({ children }: { children: ReactNode }) {
  const { bookMode, activeId } = useBook()
  const atTop = useSyncExternalStore(subscribeScroll, () => window.scrollY < 24, () => true)
  const overHero = bookMode ? activeId === 'gioi-thieu' : atTop
  return (
    <header
      className={cn(
        'fixed inset-x-0 top-0 z-50 border-b transition-[background-color,border-color] duration-300 motion-reduce:transition-none',
        overHero ? 'border-transparent bg-transparent' : 'border-slate-200/80 bg-white',
      )}
    >
      {children}
    </header>
  )
}

export default function LandingPage() {
  const root = useRef<HTMLDivElement>(null)

  return (
    <BookProvider pages={pages}>
      <MotionDirector root={root} />
    <div ref={root} className="min-h-svh bg-white font-sans text-slate-800 antialiased">
      <title>{`${brand.productName} · Hệ thống quản lý ${brand.name}`}</title>
      <meta
        name="description"
        content="Mây Portal mang đến một giải pháp trọn vẹn để quản lý nhà sách, với đầy đủ chức năng từ bán sách, cho thuê đến nhập hàng và kiểm kho."
      />

      <a
        className="absolute -top-24 left-4 z-60 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white focus:top-3"
        href="#lp-main"
      >
        Bỏ qua thanh điều hướng
      </a>

      <LandingHeader>
        <div className={`${wrap} flex h-16 items-center justify-between gap-4`}>
          <Link
            className="flex min-h-11 items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
            to="/"
          >
            <Logo variant="mark" className="[&_img]:h-9" />
            <span className="text-base font-bold tracking-tight text-indigo-700">{brand.productName}</span>
          </Link>
        </div>
      </LandingHeader>

      <BookPages>
        <section className="relative flex min-h-svh items-center overflow-hidden pt-24 pb-12 lg:-mt-16 lg:min-h-0 lg:flex-1 lg:pt-24 lg:pb-8" id="gioi-thieu" aria-labelledby="lp-hero-title">
          <div className={`${wrap} grid gap-10 lg:grid-cols-12 lg:items-center lg:gap-6`}>
            <div className="relative z-40 lg:col-span-6">
              <h1
                data-motion="hero-title"
                className="text-[2.5rem] leading-[1.12] font-extrabold tracking-[-0.03em] text-balance text-slate-900 sm:text-[3.25rem] lg:text-[4rem]"
                id="lp-hero-title"
              >
                Chuyện ở{' '}
                <span className="mt-2 block text-[1.2em] leading-[1.1] tracking-[-0.035em] text-balance text-indigo-600">
                  NHÀ SÁCH MÂY
                </span>
              </h1>
              <p data-motion="hero-lead" className="mt-6 max-w-[34ch] text-lg leading-8 text-pretty text-slate-600 sm:text-xl sm:leading-9">
                Mây Portal mang đến một giải pháp trọn vẹn để quản lý nhà sách, với đầy đủ chức năng từ bán sách, cho thuê đến nhập hàng và kiểm kho.
              </p>
              <div data-motion="hero-actions" className="mt-8 flex flex-col gap-3 sm:flex-row">
                <LandingAction className="px-6 py-3 text-base" />
                <BookLink
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-3 text-base font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 motion-reduce:transition-none"
                  to="ban-thue-thu-mua"
                >
                  Lật sách 
                </BookLink>
              </div>
            </div>
            <CounterStage />
          </div>
          <MistLayer position="top" />
          <MistLayer />
        </section>

        <section className="scroll-mt-16 pt-8 pb-20 sm:pb-28 lg:py-10" id="ban-thue-thu-mua" aria-labelledby="lp-store-title">
          <div className={wrap}>
            <div className="grid gap-6 lg:grid-cols-12 lg:items-end lg:gap-6">
              <SectionHeading id="lp-store-title" title="Bán, cho thuê và thu mua sách cũ" className="lg:col-span-6" />
 
            </div>
            <p className="max-w-[80ch] text-base leading-7 text-pretty text-slate-600 sm:text-lg sm:leading-8 lg:col-span-5 lg:col-start-8">
                Nhà sách hoạt động với 2 họat động chính: thuê và bán sách. Mỗi cuốn sách có một mã
                CopyBarcode riêng, giúp theo dõi chính xác giá bán, tình trạng và lịch sử của từng bản sách.
              </p>
            <div className="mt-12 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-12 lg:grid-rows-2">
              <Photo
                id="1526243741027-444d633d7365"
                alt="Kệ sách trong một hiệu sách, nhiều cuốn trưng bìa ra ngoài"
                sizes="(min-width: 1024px) 58vw, 100vw"
                className="col-span-2 aspect-[4/3] lg:col-span-7 lg:row-span-2 lg:aspect-auto lg:h-[min(540px,50vh)]"
              />
              <Photo
                id="1550399105-c4db5fb85c18"
                alt="Chồng sách cũ bìa cứng nhiều màu"
                sizes="(min-width: 1024px) 40vw, 50vw"
                className="aspect-square lg:col-span-5 lg:aspect-auto lg:h-full"
              />
              <Photo
                id="1519682337058-a94d519337bc"
                alt="Bàn tay nâng một chồng sách nhỏ"
                sizes="(min-width: 1024px) 40vw, 50vw"
                className="aspect-square lg:col-span-5 lg:aspect-auto lg:h-full"
              />
            </div>
          </div>
        </section>

        <section className="scroll-mt-16 bg-slate-50 py-20 sm:py-28 lg:py-10" id="o-quay" aria-labelledby="lp-day-title">
          <div className={wrap}>
            <SectionHeading id="lp-day-title" title="Giao dịch tại quầy" />
            <p className={sectionLead}>
              Mỗi giao dịch tại quầy đi qua ba bước: quét mã, nhận tiền và in phiếu, tất cả tạo thành một quy trình rõ ràng và minh bạch cho cả nhân viên 
              và khách hàng. 
            </p>
            <CounterDay />
          </div>
        </section>

        <section className="scroll-mt-16 py-20 sm:py-28 lg:py-10" id="ai-dung" aria-labelledby="lp-roles-title">
          <div className={`${wrap} grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-6`}>
            <Photo
              id="1676605671155-dd5259839602"
              alt="Một người ngồi đọc sách giữa các kệ trong hiệu sách"
              sizes="(min-width: 1024px) 40vw, 100vw"
              className="aspect-[4/3] sm:aspect-[16/10] lg:col-span-5 lg:aspect-[4/5] lg:max-h-[68vh]"
            />
            <div className="lg:col-span-6 lg:col-start-7">
              <SectionHeading id="lp-roles-title" title="Phân quyền theo vai trò" />
              <p className={sectionLead}>
                Nhà sách có ba vai trò, với ba quyền hạn riêng biệt. Ma trận phân quyền minh bạch giúp nhà sách truy vết rõ
                ràng thông tin của từng thao tác trong nội bộ. 
              </p>
              <dl className="mt-10 divide-y divide-slate-200 border-y border-slate-200">
                {roles.map((role) => (
                  <div key={role.name} className="grid gap-2 py-6 sm:grid-cols-[11rem_1fr] sm:items-baseline sm:gap-8">
                    <dt className="text-2xl font-bold tracking-tight text-slate-900">{role.name}</dt>
                    <dd className="text-base leading-7 text-pretty text-slate-600">{role.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        <section className="scroll-mt-16 bg-slate-50 py-20 sm:py-28 lg:py-10" id="thue-mua" aria-labelledby="lp-rent-title">
          <div className={`${wrap} grid gap-12 lg:grid-cols-12 lg:gap-6`}>
            <div className="lg:col-span-5">
              <SectionHeading id="lp-rent-title" title="Cho thuê và thu mua sách" />
              <p className={sectionLead}>
                  Tiền cọc, phí thuê và giá thu mua sách cũ được tính tự động theo biểu phí niêm yết của cửa hàng. Mọi giao dịch đều được ghi nhận trên hệ thống và xuất phiếu xác nhận cho cả khách hàng lẫn bộ phận lưu trữ đối soát.
              </p>
              <dl className="mt-10 max-w-lg divide-y divide-slate-200 border-y border-slate-200">
                {rentalNotes.map((note) => (
                  <div key={note.title} className="grid gap-1 py-5 sm:grid-cols-[8rem_1fr] sm:gap-6">
                    <dt className="text-sm font-semibold text-slate-900">{note.title}</dt>
                    <dd className="text-sm leading-6 text-slate-600">{note.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="lg:col-span-6 lg:col-start-7">
              <RentalSlip />
            </div>
          </div>
        </section>

      <footer
        className="lp-closing relative isolate flex min-h-svh flex-col justify-center overflow-hidden lg:-mt-16 lg:min-h-0 lg:flex-1"
        id="bat-dau"
        aria-labelledby="lp-close-title"
      >
        {/* Oversized so the parallax drift never shows an edge. */}
        <div data-motion="closing-photo" aria-hidden="true" className="absolute inset-[-6%] -z-10">
          <img
            src="https://images.unsplash.com/photo-1495446815901-a7297e633e8d?auto=format&fit=crop&q=70&w=1920"
            srcSet="https://images.unsplash.com/photo-1495446815901-a7297e633e8d?auto=format&fit=crop&q=70&w=1280 1280w, https://images.unsplash.com/photo-1495446815901-a7297e633e8d?auto=format&fit=crop&q=70&w=1920 1920w, https://images.unsplash.com/photo-1495446815901-a7297e633e8d?auto=format&fit=crop&q=70&w=2560 2560w"
            sizes="112vw"
            alt=""
            decoding="async"
            className="h-full w-full object-cover"
          />
        </div>
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-slate-900/25" />
        <div className={`${wrap} py-24 lg:pt-28`}>
          <div data-motion="closing-card" className="max-w-xl rounded-2xl border border-slate-200 bg-white p-8 shadow-xl sm:p-12">
            <SectionHeading id="lp-close-title" title="Bắt đầu ca làm việc" />
            <p className="text-xl font-stretch-90%">Chúc bạn một ngày mới đầy năng lượng nhé!</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
              <LandingAction className="px-6 py-3 text-base" />
              <Link
                className="inline-flex min-h-11 items-center justify-center rounded-lg px-2 text-sm font-semibold text-indigo-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                to="/forgot-password"
              >
                Quên mật khẩu
              </Link>
            </div>
          </div>
        </div>
      </footer>
      </BookPages>
    </div>
    </BookProvider>
  )
}
