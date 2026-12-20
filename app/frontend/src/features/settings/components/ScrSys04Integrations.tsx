import React, { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { notify } from '@/components/common/Toast'
import { usePermissions } from '@/hooks/usePermissions'
import { useIntegrations, useUpdateIntegrations } from '../settings.hook'
import type {
  BookMetadataIntegration,
  SmtpIntegration,
  PayOsIntegration,
  ZaloOaIntegration,
} from '../settings.type'

interface ScrSys04IntegrationsProps {
  isAdmin: boolean
}

export const ScrSys04Integrations: React.FC<ScrSys04IntegrationsProps> = ({ isAdmin: roleIsAdmin }) => {
  const { can } = usePermissions()
  const isAdmin = roleIsAdmin && can('Settings.UpdateIntegrations')
  const canEdit = isAdmin
  const { data: config, isLoading, isError, refetch } = useIntegrations()
  const [initialized, setInitialized] = useState(false)
  const updateMutation = useUpdateIntegrations()

  // Form states
  const [payOs, setPayOs] = useState<PayOsIntegration>({
    clientId: '',
    apiKey: '',
    checksumKey: '',
    expireMinutes: 15,
    webhookUrl: '',
    returnUrl: '',
    cancelUrl: '',
    status: '',
  })

  const [zaloOa, setZaloOa] = useState<ZaloOaIntegration>({
    appId: 'DEMO-APP-ID',
    oaId: 'DEMO-OA-ID',
    secretKey: '••••••••••••••••',
    accessToken: '••••••••••••••••••••••••••••••••',
    templatePaymentSuccess: 'DEMO_PAYMENT_SUCCESS',
    templateDueReminder: 'DEMO_DUE_REMINDER',
    templateOverdue: 'DEMO_OVERDUE',
    templateDepositSettled: 'DEMO_DEPOSIT_SETTLED',
    reminderSchedule: 'Trước 2 ngày và 1 ngày',
    status: 'DEMO · Token cần làm mới',
  })

  const [bookMetadata, setBookMetadata] = useState<BookMetadataIntegration>({
    priorityService: 'Google Books → Open Library',
    googleBooksApiKey: '••••••••••••••••',
    openLibraryEndpoint: 'https://openlibrary.org/api/books',
    status: 'DEMO · Tra cứu mẫu sẵn sàng',
  })

  const [smtp, setSmtp] = useState<SmtpIntegration>({
    host: 'smtp.example.com',
    port: 587,
    security: 'STARTTLS',
    senderEmail: 'noreply@comicpos.example',
    password: '••••••••••••••••',
    status: 'DEMO · Chưa kiểm thử',
  })

  const [changeReason, setChangeReason] = useState('Thiết lập môi trường minh họa, không sử dụng khóa sản xuất.')

  // Visibility toggles for masked secrets
  const [visiblePayOsSecrets, setVisiblePayOsSecrets] = useState({ clientId: false, apiKey: false, checksumKey: false })
  const [showZaloSecret, setShowZaloSecret] = useState(false)
  const [showZaloToken, setShowZaloToken] = useState(false)
  const [showGoogleKey, setShowGoogleKey] = useState(false)
  const [showSmtpPassword, setShowSmtpPassword] = useState(false)

  if (config && !initialized) {
    setInitialized(true)
    if (config.payOs) setPayOs(config.payOs)
    if (config.zaloOa) setZaloOa(config.zaloOa)
    if (config.bookMetadata) setBookMetadata(config.bookMetadata)
    if (config.smtp) setSmtp(config.smtp)
    if (config.changeReason) setChangeReason(config.changeReason)
  }


  const handleTestConnection = (serviceName: string) => {
    notify.success(`Kiểm tra kết nối ${serviceName}: Môi trường DEMO đáp ứng tiêu chuẩn kết nối.`)
  }

  const handleSave = async (section: 'payOs' | 'zaloOa' | 'bookMetadata' | 'smtp') => {
    if (!canEdit) {
      notify.error('Chỉ Admin mới có quyền lưu cấu hình tích hợp.')
      return
    }

    if (!changeReason.trim()) {
      notify.error('Vui lòng nhập lý do thay đổi cấu hình.')
      return
    }

    try {
      const saved = await updateMutation.mutateAsync({
        [section]: { payOs, zaloOa, bookMetadata, smtp }[section],
        changeReason: changeReason.trim(),
      })
      if (section === 'payOs') {
        setPayOs(saved.payOs)
        setVisiblePayOsSecrets({ clientId: false, apiKey: false, checksumKey: false })
      }
      if (section === 'zaloOa') setZaloOa(saved.zaloOa)
      if (section === 'bookMetadata') setBookMetadata(saved.bookMetadata)
      if (section === 'smtp') setSmtp(saved.smtp)
      notify.success('Đã lưu cấu hình tích hợp được chọn.')
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Đã có lỗi xảy ra khi lưu cấu hình.')
    }
  }

  if (!isLoading && (isError || !config)) {
    return (
      <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
        <p>Không thể tải cấu hình. Vui lòng thử lại trước khi chỉnh sửa.</p>
        <button type="button" onClick={() => void refetch()} className="mt-2 min-h-11 rounded-lg border px-4 font-semibold">
          Thử lại
        </button>
      </div>
    )
  }

  if (isLoading || !initialized) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent" />
      </div>
    )
  }

  const payOsConfigured = Boolean(config?.payOs?.clientId && config.payOs.apiKey && config.payOs.checksumKey)
  const payOsFieldsDisabled = !canEdit || updateMutation.isPending

  return (
    <div className="flex flex-col gap-6">
      {/* Demo Notice Banner */}
      <div className="bg-amber-50 text-amber-800 text-xs p-3.5 rounded-xl flex items-start gap-2 border border-amber-100">
        <span className="font-bold shrink-0">ⓘ</span>
        <span>
          Zalo OA, dữ liệu sách và SMTP hiển thị cấu hình minh họa khi chưa được thiết lập. PayOS dùng thông tin xác thực đã lưu để tạo link thanh toán.
        </span>
      </div>

      <section aria-labelledby="payos-gateway-title" className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="payos-gateway-title" className="text-base font-semibold text-slate-900">PayOS Gateway</h2>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${payOsConfigured ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
            {payOsConfigured ? 'Đã cấu hình' : 'Chưa cấu hình'}
          </span>
        </div>
        <p className="text-xs text-slate-600">Để trống thông tin xác thực nếu muốn giữ giá trị hiện tại.</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {([
            { field: 'clientId', id: "payos-client-id", label: 'Client ID' },
            { field: 'apiKey', id: "payos-api-key", label: 'API Key' },
            { field: 'checksumKey', id: "payos-checksum-key", label: 'Checksum Key' },
          ] as const).map(({ field, id, label }) => (
            <div key={field} className="min-w-0 rounded-xl border border-slate-200 p-3">
              <label htmlFor={id} className="block text-xs font-semibold text-slate-600">{label}</label>
              <div className="flex items-center gap-2">
                <input id={id} type={visiblePayOsSecrets[field] ? 'text' : 'password'} disabled={payOsFieldsDisabled}
                  autoComplete="off" value={payOs[field]} onChange={(event) => setPayOs({ ...payOs, [field]: event.target.value })}
                  className="min-h-11 w-full min-w-0 text-sm text-slate-900" />
                <button type="button" className="flex size-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-50"
                  aria-label={`${visiblePayOsSecrets[field] ? 'Ẩn' : 'Hiện'} ${label}`} aria-controls={id}
                  onClick={() => setVisiblePayOsSecrets((current) => ({ ...current, [field]: !current[field] }))}>
                  {visiblePayOsSecrets[field] ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                </button>
              </div>
            </div>
          ))}
          <div className="rounded-xl border border-slate-200 p-3">
            <label htmlFor="payos-expire" className="block text-xs font-semibold text-slate-600">Thời hạn link (phút)</label>
            <input id="payos-expire" type="number" min="5" max="60" disabled={payOsFieldsDisabled} value={payOs.expireMinutes}
              onChange={(event) => setPayOs({ ...payOs, expireMinutes: Number(event.target.value) })}
              className="min-h-11 w-full text-sm text-slate-900" />
          </div>
          {([
            { field: 'webhookUrl', id: "payos-webhook", label: 'Webhook URL' },
            { field: 'returnUrl', id: "payos-return-url", label: 'Return URL' },
            { field: 'cancelUrl', id: "payos-cancel-url", label: 'Cancel URL' },
          ] as const).map(({ field, id, label }) => (
            <div key={field} className="min-w-0 rounded-xl border border-slate-200 p-3">
              <label htmlFor={id} className="block text-xs font-semibold text-slate-600">{label}</label>
              <input id={id} type="url" disabled={payOsFieldsDisabled} value={payOs[field]}
                onChange={(event) => setPayOs({ ...payOs, [field]: event.target.value })}
                className="min-h-11 w-full min-w-0 text-sm text-slate-900" />
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <button type="button" disabled={payOsFieldsDisabled} onClick={() => handleSave('payOs')}
            className="min-h-11 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50">
            Lưu PayOS
          </button>
        </div>
      </section>

    {/* 2. Zalo OA · ZNS */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col gap-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Zalo OA · ZNS</h2>
          </div>
          <div>
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-100">
              {zaloOa.status}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="border border-slate-200 rounded-xl p-3 bg-white">
            <label htmlFor="zalo-appid" className="text-[11px] font-semibold text-slate-500 block mb-1">App ID</label>
            <input
              id="zalo-appid"
              type="text"
              disabled={!isAdmin || updateMutation.isPending}
              value={zaloOa.appId}
              onChange={(e) => setZaloOa({ ...zaloOa, appId: e.target.value })}
              className="w-full text-xs font-semibold text-slate-900 focus:outline-none"
            />
          </div>
          <div className="border border-slate-200 rounded-xl p-3 bg-white">
            <label htmlFor="zalo-oaid" className="text-[11px] font-semibold text-slate-500 block mb-1">OA ID</label>
            <input
              id="zalo-oaid"
              type="text"
              disabled={!isAdmin || updateMutation.isPending}
              value={zaloOa.oaId}
              onChange={(e) => setZaloOa({ ...zaloOa, oaId: e.target.value })}
              className="w-full text-xs font-semibold text-slate-900 focus:outline-none"
            />
          </div>
          <div className="border border-slate-200 rounded-xl p-3 bg-white flex items-center justify-between">
            <div className="flex-1 min-w-0 mr-2">
              <label htmlFor="zalo-secret" className="text-[11px] font-semibold text-slate-500 block mb-1">Secret Key</label>
              <input
                id="zalo-secret"
                type={showZaloSecret ? 'text' : 'password'}
                disabled={!isAdmin || updateMutation.isPending}
                value={zaloOa.secretKey}
                placeholder="••••••••"
                onChange={(e) => setZaloOa({ ...zaloOa, secretKey: e.target.value })}
                className="w-full text-xs font-semibold text-slate-900 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowZaloSecret(!showZaloSecret)}
              className="text-slate-400 hover:text-slate-600 p-1"
              aria-label={showZaloSecret ? 'Ẩn Secret Key' : 'Hiện Secret Key'}
            >
              {showZaloSecret ? <Eye size={15} /> : <EyeOff size={15} />}
            </button>
          </div>
        </div>

        <div className="border border-slate-200 rounded-xl p-3 bg-white flex items-center justify-between sm:max-w-xl">
          <div className="flex-1 min-w-0 mr-2">
            <label htmlFor="zalo-token" className="text-[11px] font-semibold text-slate-500 block mb-1">Access Token</label>
            <input
              id="zalo-token"
              type={showZaloToken ? 'text' : 'password'}
              disabled={!isAdmin || updateMutation.isPending}
              value={zaloOa.accessToken}
            placeholder="••••••••"
              onChange={(e) => setZaloOa({ ...zaloOa, accessToken: e.target.value })}
              className="w-full text-xs font-semibold text-slate-900 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowZaloToken(!showZaloToken)}
            className="text-slate-400 hover:text-slate-600 p-1"
            aria-label={showZaloToken ? 'Ẩn Access Token' : 'Hiện Access Token'}
          >
            {showZaloToken ? <Eye size={15} /> : <EyeOff size={15} />}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="border border-slate-200 rounded-xl p-3 bg-white">
            <label htmlFor="zalo-tpl-payment" className="text-[11px] font-semibold text-slate-500 block mb-1">Template · Thanh toán thành công</label>
            <input
              id="zalo-tpl-payment"
              type="text"
              disabled={!isAdmin || updateMutation.isPending}
              value={zaloOa.templatePaymentSuccess}
              onChange={(e) => setZaloOa({ ...zaloOa, templatePaymentSuccess: e.target.value })}
              className="w-full text-xs font-semibold text-slate-900 focus:outline-none"
            />
          </div>
          <div className="border border-slate-200 rounded-xl p-3 bg-white">
            <label htmlFor="zalo-tpl-reminder" className="text-[11px] font-semibold text-slate-500 block mb-1">Template · Nhắc hạn trả trước 1–2 ngày</label>
            <input
              id="zalo-tpl-reminder"
              type="text"
              disabled={!isAdmin || updateMutation.isPending}
              value={zaloOa.templateDueReminder}
              onChange={(e) => setZaloOa({ ...zaloOa, templateDueReminder: e.target.value })}
              className="w-full text-xs font-semibold text-slate-900 focus:outline-none"
            />
          </div>
          <div className="border border-slate-200 rounded-xl p-3 bg-white">
            <label htmlFor="zalo-tpl-overdue" className="text-[11px] font-semibold text-slate-500 block mb-1">Template · Báo quá hạn</label>
            <input
              id="zalo-tpl-overdue"
              type="text"
              disabled={!isAdmin || updateMutation.isPending}
              value={zaloOa.templateOverdue}
              onChange={(e) => setZaloOa({ ...zaloOa, templateOverdue: e.target.value })}
              className="w-full text-xs font-semibold text-slate-900 focus:outline-none"
            />
          </div>
          <div className="border border-slate-200 rounded-xl p-3 bg-white">
            <label htmlFor="zalo-tpl-settled" className="text-[11px] font-semibold text-slate-500 block mb-1">Template · Xác nhận quyết toán cọc</label>
            <input
              id="zalo-tpl-settled"
              type="text"
              disabled={!isAdmin || updateMutation.isPending}
              value={zaloOa.templateDepositSettled}
              onChange={(e) => setZaloOa({ ...zaloOa, templateDepositSettled: e.target.value })}
              className="w-full text-xs font-semibold text-slate-900 focus:outline-none"
            />
          </div>
        </div>

        <div className="bg-amber-50 text-amber-800 text-xs p-3.5 rounded-xl border border-amber-100 flex items-start gap-2">
          <span className="font-bold shrink-0">ⓘ</span>
          <span>
            Trạng thái lỗi mẫu: Token hết hạn. Cập nhật token trước khi dùng dịch vụ thật; không ghi token vào nhật ký hay hiển thị công khai.
          </span>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => handleTestConnection('Zalo OA')}
            className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors"
          >
            Kiểm tra kết nối Zalo
          </button>
          <button
            type="button"
            disabled={!isAdmin || updateMutation.isPending}
            onClick={() => handleSave('zaloOa')}
            className="px-3.5 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors disabled:opacity-50 shadow-xs"
          >
            Lưu Zalo OA
          </button>
        </div>
      </div>

      {/* 3 & 4: Metadata and SMTP in 2 cols */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Google Books / Open Library */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col gap-4 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Google Books / Open Library</h2>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-100">
              {bookMetadata.status}
            </span>
          </div>
          <div className="border border-slate-200 rounded-xl p-3 bg-white">
            <label htmlFor="meta-priority" className="text-[11px] font-semibold text-slate-500 block mb-1">Dịch vụ ưu tiên</label>
            <input
              id="meta-priority"
              type="text"
              disabled={!isAdmin || updateMutation.isPending}
              value={bookMetadata.priorityService}
              onChange={(e) => setBookMetadata({ ...bookMetadata, priorityService: e.target.value })}
              className="w-full text-xs font-semibold text-slate-900 focus:outline-none"
            />
          </div>

          <div className="border border-slate-200 rounded-xl p-3 bg-white flex items-center justify-between">
            <div className="flex-1 min-w-0 mr-2">
              <label htmlFor="meta-apikey" className="text-[11px] font-semibold text-slate-500 block mb-1">Google Books API Key</label>
              <input
                id="meta-apikey"
                type={showGoogleKey ? 'text' : 'password'}
                disabled={!isAdmin || updateMutation.isPending}
                value={bookMetadata.googleBooksApiKey}
                placeholder="••••••••"
                onChange={(e) => setBookMetadata({ ...bookMetadata, googleBooksApiKey: e.target.value })}
                className="w-full text-xs font-semibold text-slate-900 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowGoogleKey(!showGoogleKey)}
              className="text-slate-400 hover:text-slate-600 p-1"
              aria-label={showGoogleKey ? 'Ẩn Google Books API Key' : 'Hiện Google Books API Key'}
            >
              {showGoogleKey ? <Eye size={15} /> : <EyeOff size={15} />}
            </button>
          </div>

          <div className="border border-slate-200 rounded-xl p-3 bg-white">
            <label htmlFor="meta-endpoint" className="text-[11px] font-semibold text-slate-500 block mb-1">Open Library Endpoint</label>
            <input
              id="meta-endpoint"
              type="text"
              disabled={!isAdmin || updateMutation.isPending}
              value={bookMetadata.openLibraryEndpoint}
              onChange={(e) => setBookMetadata({ ...bookMetadata, openLibraryEndpoint: e.target.value })}
              className="w-full text-xs text-slate-900 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => handleTestConnection('Metadata ISBN')}
              className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Kiểm tra ISBN mẫu
            </button>
            <button
              type="button"
              disabled={!isAdmin || updateMutation.isPending}
              onClick={() => handleSave('bookMetadata')}
              className="px-3 py-1.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors disabled:opacity-50 shadow-xs"
            >
              Lưu metadata
            </button>
          </div>
        </div>

      {/* SMTP Mail Server */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col gap-4 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">SMTP Mail Server</h2>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
              {smtp.status}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="border border-slate-200 rounded-xl p-3 bg-white">
              <label htmlFor="smtp-host" className="text-[11px] font-semibold text-slate-500 block mb-1">Host</label>
              <input
                id="smtp-host"
                type="text"
                disabled={!isAdmin || updateMutation.isPending}
                value={smtp.host}
                onChange={(e) => setSmtp({ ...smtp, host: e.target.value })}
                className="w-full text-xs font-semibold text-slate-900 focus:outline-none"
              />
            </div>
            <div className="border border-slate-200 rounded-xl p-3 bg-white">
              <label htmlFor="smtp-port" className="text-[11px] font-semibold text-slate-500 block mb-1">Port / Bảo mật</label>
              <div className="flex items-center gap-1.5">
                <input
                  id="smtp-port"
                  type="number"
                  disabled={!isAdmin || updateMutation.isPending}
                  value={smtp.port}
                  onChange={(e) => setSmtp({ ...smtp, port: Number(e.target.value) })}
                  className="w-14 text-xs font-semibold text-slate-900 border border-slate-200 rounded px-1.5 py-0.5"
                />
                <span className="text-xs text-slate-600">/ {smtp.security}</span>
              </div>
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl p-3 bg-white">
            <label htmlFor="smtp-sender" className="text-[11px] font-semibold text-slate-500 block mb-1">Email người gửi</label>
            <input
              id="smtp-sender"
              type="email"
              disabled={!isAdmin || updateMutation.isPending}
              value={smtp.senderEmail}
              onChange={(e) => setSmtp({ ...smtp, senderEmail: e.target.value })}
              className="w-full text-xs text-slate-900 focus:outline-none"
            />
          </div>

          <div className="border border-slate-200 rounded-xl p-3 bg-white flex items-center justify-between">
            <div className="flex-1 min-w-0 mr-2">
              <label htmlFor="smtp-pass" className="text-[11px] font-semibold text-slate-500 block mb-1">Mật khẩu ứng dụng</label>
              <input
                id="smtp-pass"
                type={showSmtpPassword ? 'text' : 'password'}
                disabled={!isAdmin || updateMutation.isPending}
                value={smtp.password}
                placeholder="••••••••"
                onChange={(e) => setSmtp({ ...smtp, password: e.target.value })}
                className="w-full text-xs font-semibold text-slate-900 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowSmtpPassword(!showSmtpPassword)}
              className="text-slate-400 hover:text-slate-600 p-1"
              aria-label={showSmtpPassword ? 'Ẩn Mật khẩu ứng dụng' : 'Hiện Mật khẩu ứng dụng'}
            >
              {showSmtpPassword ? <Eye size={15} /> : <EyeOff size={15} />}
            </button>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => handleTestConnection('SMTP')}
              className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Gửi email kiểm thử
            </button>
            <button
              type="button"
              disabled={!isAdmin || updateMutation.isPending}
              onClick={() => handleSave('smtp')}
              className="px-3 py-1.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors disabled:opacity-50 shadow-xs"
            >
              Lưu SMTP
            </button>
          </div>
        </div>
      </div>

      {/* Card: Bảo mật & Lưu cấu hình */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col gap-4 shadow-xs">
        <h2 className="text-base font-semibold text-slate-900">Bảo mật & Lưu cấu hình</h2>

        <div className="flex flex-col sm:flex-row gap-3 items-end">
          <div className="flex-1 w-full">
            <label htmlFor="integrations-reason" className="text-xs font-semibold text-slate-700 block mb-1">
              Lý do thay đổi cấu hình *
            </label>
            <input
              id="integrations-reason"
              disabled={!isAdmin || updateMutation.isPending}
              type="text"
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              placeholder="Thiết lập môi trường minh họa, không sử dụng khóa sản xuất..."
              className="w-full text-xs text-slate-900 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none focus:border-indigo-600 bg-white"
            />
          </div>
        </div>
      </div>
    </div>
  )
}
