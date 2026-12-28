import type { SaleInvoiceDetail } from './pos-sale.service'
import type { RentalDetail } from './pos-rental.type'

function escapeHtml(raw: string | null | undefined): string {
  return (raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function formatVnd(amount: number | null | undefined): string {
  return `${Math.round(amount ?? 0).toLocaleString('vi-VN')} đ`
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return new Date().toLocaleString('vi-VN')
  const parsed = new Date(iso)
  return Number.isNaN(parsed.getTime()) ? iso : parsed.toLocaleString('vi-VN')
}

function printHtmlDocument(html: string): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false
  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  iframe.setAttribute('aria-hidden', 'true')
  document.body.appendChild(iframe)

  const doc = iframe.contentDocument ?? iframe.contentWindow?.document
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe)
    return false
  }

  doc.open()
  doc.write(html)
  doc.close()

  const trigger = () => {
    try {
      iframe.contentWindow?.focus()
      iframe.contentWindow?.print()
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe)
      }, 1500)
    }
  }

  window.setTimeout(trigger, 150)
  return true
}

const RECEIPT_STYLES = `
  <style>
    @page { size: 80mm auto; margin: 6mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; font-size: 12px; line-height: 1.45; margin: 0; padding: 8px; }
    .header { text-align: center; border-bottom: 1px dashed #94a3b8; padding-bottom: 8px; margin-bottom: 8px; }
    .brand { font-size: 15px; font-weight: 700; letter-spacing: 0.02em; }
    .title { font-size: 13px; font-weight: 700; margin-top: 4px; text-transform: uppercase; }
    .meta { font-size: 11px; margin-bottom: 8px; }
    .meta div { display: flex; justify-content: space-between; gap: 8px; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 11px; }
    th, td { padding: 4px 0; border-bottom: 1px dotted #cbd5e1; text-align: left; vertical-align: top; }
    th.num, td.num { text-align: right; white-space: nowrap; }
    .code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; color: #475569; }
    .totals { border-top: 1px dashed #94a3b8; padding-top: 8px; margin-top: 8px; font-size: 12px; }
    .totals .row { display: flex; justify-content: space-between; margin-bottom: 3px; }
    .totals .grand { font-size: 14px; font-weight: 700; margin-top: 4px; }
    .footer { text-align: center; font-size: 10px; color: #64748b; border-top: 1px dashed #94a3b8; margin-top: 10px; padding-top: 8px; }
  </style>
`

export function printSaleInvoice(invoice: SaleInvoiceDetail): boolean {
  const rowsHtml = invoice.lines
    .filter((line) => line.status !== 'REVERSED')
    .map(
      (line) => `
        <tr>
          <td>
            <div>${escapeHtml(line.titleName)}</div>
            <div class="code">${escapeHtml(line.copyBarcode)}</div>
          </td>
          <td class="num">${formatVnd(line.finalPrice)}</td>
        </tr>`,
    )
    .join('')

  const payment = invoice.payments?.find((item) => item.status === 'SUCCEEDED') ?? invoice.payments?.[0]
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8" /><title>Hóa đơn ${escapeHtml(invoice.invoiceNo)}</title>${RECEIPT_STYLES}</head><body>
    <div class="header">
      <div class="brand">NHÀ SÁCH MÂY</div>
      <div class="title">HÓA ĐƠN BÁN SÁCH</div>
    </div>
    <div class="meta">
      <div><span>Mã hóa đơn:</span><strong>${escapeHtml(invoice.invoiceNo)}</strong></div>
      <div><span>Thời gian:</span><span>${escapeHtml(formatDateTime(invoice.paidAt ?? invoice.createdAt))}</span></div>
      <div><span>Khách hàng:</span><span>${escapeHtml(invoice.customer?.fullName ?? 'Khách vãng lai')}</span></div>
      ${invoice.customer?.phone ? `<div><span>SĐT:</span><span>${escapeHtml(invoice.customer.phone)}</span></div>` : ''}
      ${payment ? `<div><span>Thanh toán:</span><span>${payment.method === 'CASH' ? 'Tiền mặt' : 'Chuyển khoản PayOS'}</span></div>` : ''}
    </div>
    <table>
      <thead><tr><th>Sách / CopyBarcode</th><th class="num">Thành tiền</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="totals">
      <div class="row"><span>Tạm tính (${invoice.lines.length} cuốn):</span><span>${formatVnd(invoice.subtotal)}</span></div>
      ${invoice.discountTotal > 0 ? `<div class="row"><span>Giảm giá thành viên (${invoice.appliedDiscountPct}%):</span><span>-${formatVnd(invoice.discountTotal)}</span></div>` : ''}
      <div class="row grand"><span>Tổng thanh toán:</span><span>${formatVnd(invoice.totalPayable)}</span></div>
      ${payment?.method === 'CASH' && payment.cashReceived ? `<div class="row"><span>Khách đưa:</span><span>${formatVnd(payment.cashReceived)}</span></div><div class="row"><span>Tiền thừa:</span><span>${formatVnd(Math.max(0, payment.cashReceived - invoice.totalPayable))}</span></div>` : ''}
    </div>
    <div class="footer">Cảm ơn quý khách đã mua sách tại Nhà sách Mây!</div>
  </body></html>`

  return printHtmlDocument(html)
}

export function printRentalSlip(slip: RentalDetail): boolean {
  const rowsHtml = slip.lines
    .map(
      (line) => `
        <tr>
          <td>
            <div>${escapeHtml(line.titleName)}</div>
            <div class="code">${escapeHtml(line.copyBarcode)} · ${formatVnd(line.dailyRate)}/ngày</div>
          </td>
          <td class="num">${formatVnd(line.depositAmount)}</td>
        </tr>`,
    )
    .join('')

  const dueAt = slip.lines[0]?.dueAt
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8" /><title>Phiếu thuê ${escapeHtml(slip.slipNo)}</title>${RECEIPT_STYLES}</head><body>
    <div class="header">
      <div class="brand">NHÀ SÁCH MÂY</div>
      <div class="title">PHIẾU CHO THUÊ SÁCH</div>
    </div>
    <div class="meta">
      <div><span>Mã phiếu thuê:</span><strong>${escapeHtml(slip.slipNo)}</strong></div>
      <div><span>Ngày lập:</span><span>${escapeHtml(formatDateTime(slip.activatedAt ?? slip.createdAt))}</span></div>
      ${dueAt ? `<div><span>Hạn trả:</span><strong>${escapeHtml(formatDateTime(dueAt))}</strong></div>` : ''}
      <div><span>Khách hàng:</span><span>${escapeHtml(slip.customer.fullName)}</span></div>
      <div><span>SĐT:</span><span>${escapeHtml(slip.customer.phone)}</span></div>
    </div>
    <table>
      <thead><tr><th>Bản sách / CopyBarcode</th><th class="num">Tiền cọc</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="totals">
      <div class="row grand"><span>Tổng tiền cọc (100% giá bán):</span><span>${formatVnd(slip.totalDeposit)}</span></div>
      <div class="row"><span>Số bản sách thuê:</span><span>${slip.lines.length} cuốn</span></div>
    </div>
    <div class="footer">Tiền thuê được quyết toán khi trả đủ sách. Vui lòng giữ phiếu hoặc đọc SĐT khi trả sách.</div>
  </body></html>`

  return printHtmlDocument(html)
}
