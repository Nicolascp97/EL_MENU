/**
 * customerMessages.ts — Qué se le manda al CLIENTE cuando hace un pedido.
 *
 * Funciones puras: arman el correo de confirmación sin enviar nada (el envío
 * vive en notify.ts). Cada producto va en su propia línea, igual que en los
 * avisos al dueño (ownerMessages.ts).
 */

import { clp, shortId } from './orderMessage'
import { deliveryText, itemLine, presentationLabel, type OrderRow, type PaymentKind, type EmailPayload } from './ownerMessages'
import { escapeHtml } from './email'
import { BANK_DATA } from './bankData'

/** Las respuestas del cliente al correo le llegan a Celso. */
export const REPLY_TO_EMAIL = process.env.CUSTOMER_REPLY_TO ?? 'verdurerias.elmenu@gmail.com'

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.el-menu.cl').replace(/\/$/, '')
}

/** Página donde el cliente ve su pedido y, si pagó por transferencia, sube el comprobante. */
export function orderPageUrl(orderId: string, kind: PaymentKind): string {
  const status = kind === 'transfer' ? 'transfer' : 'success'
  return `${appUrl()}/checkout/confirmacion?status=${status}&orderId=${orderId}`
}

export function customerOrderEmail(o: OrderRow, kind: PaymentKind): EmailPayload {
  const id      = shortId(o.id)
  const name    = o.name?.trim()
  const entrega = deliveryText(o)
  const note    = o.notes?.trim() || ''
  const link    = orderPageUrl(o.id, kind)
  const pago    = kind === 'webpay'
    ? 'Pagado con Webpay ✅'
    : 'Pendiente — falta tu transferencia y el comprobante'

  const subject = `Recibimos tu pedido #${id} — $${clp(o.total)}`

  const rows = o.items.map(i => `
    <tr>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;white-space:nowrap"><strong>${i.qty} ×</strong></td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee">${escapeHtml(i.product_name.trim())}
        <span style="color:#777">· ${escapeHtml(presentationLabel(i))}</span></td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">$${clp(i.qty * i.unit_price)}</td>
    </tr>`).join('')

  const bankHtml = kind === 'transfer' ? `
  <div style="background:#FFF4E5;border-left:4px solid #E8621A;padding:12px 14px;margin:0 0 16px">
    <strong>Cómo pagar por transferencia</strong>
    <table style="border-collapse:collapse;margin:8px 0">
      <tr><td style="padding:2px 12px 2px 0;color:#777">Nombre</td><td>${escapeHtml(BANK_DATA.razon)}</td></tr>
      <tr><td style="padding:2px 12px 2px 0;color:#777">RUT</td><td>${BANK_DATA.rut}</td></tr>
      <tr><td style="padding:2px 12px 2px 0;color:#777">Banco</td><td>${BANK_DATA.banco}</td></tr>
      <tr><td style="padding:2px 12px 2px 0;color:#777">Tipo de cuenta</td><td>${BANK_DATA.tipo}</td></tr>
      <tr><td style="padding:2px 12px 2px 0;color:#777">N° de cuenta</td><td><strong>${BANK_DATA.numero}</strong></td></tr>
      <tr><td style="padding:2px 12px 2px 0;color:#777">Monto</td><td><strong>$${clp(o.total)}</strong></td></tr>
    </table>
    <p style="margin:0 0 10px">Cuando transfieras, sube la foto o el PDF del comprobante. Preparamos tu pedido apenas lo recibamos.</p>
    <a href="${link}" style="background:#E8621A;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block">Subir comprobante</a>
  </div>` : ''

  const html = `
<div style="font-family:Arial,sans-serif;max-width:600px;color:#222">
  <h2 style="margin:0 0 4px">Recibimos tu pedido #${id}</h2>
  <p style="margin:0 0 16px;color:#555">${name ? `Hola ${escapeHtml(name)}, gracias` : 'Gracias'} por comprar en El Menú.</p>
  <table style="border-collapse:collapse;margin:0 0 16px">
    <tr><td style="padding:2px 12px 2px 0;color:#777">Pago</td><td>${escapeHtml(pago)}</td></tr>
    <tr><td style="padding:2px 12px 2px 0;color:#777">Entrega</td><td>${escapeHtml(entrega)}</td></tr>
  </table>
  ${note ? `<div style="background:#f7f7f7;border-left:4px solid #ccc;padding:10px 12px;margin:0 0 16px">
    <strong>Tu nota:</strong><br>${escapeHtml(note).replace(/\n/g, '<br>')}</div>` : ''}
  <table style="border-collapse:collapse;width:100%;margin:0 0 16px">
    <tr style="background:#f5f5f5"><th style="padding:6px 8px;text-align:left">Cant.</th>
      <th style="padding:6px 8px;text-align:left">Producto (${o.items.length})</th><th style="padding:6px 8px;text-align:right">Subtotal</th></tr>
    ${rows}
    <tr><td></td><td style="padding:8px;text-align:right"><strong>TOTAL</strong></td>
      <td style="padding:8px;text-align:right"><strong>$${clp(o.total)}</strong></td></tr>
  </table>
  ${bankHtml}
  <p style="margin:0;color:#777;font-size:13px">¿Dudas? Responde este correo y te contestamos.</p>
</div>`

  const text = [
    `Recibimos tu pedido #${id}`,
    name ? `Hola ${name}, gracias por comprar en El Menú.` : 'Gracias por comprar en El Menú.',
    '',
    `Pago: ${pago}`,
    `Entrega: ${entrega}`,
    ...(note ? ['', `Tu nota: ${note}`] : []),
    '',
    `Productos (${o.items.length}):`,
    ...o.items.map(itemLine),
    '',
    `TOTAL: $${clp(o.total)}`,
    ...(kind === 'transfer' ? [
      '',
      'CÓMO PAGAR POR TRANSFERENCIA',
      `Nombre: ${BANK_DATA.razon}`,
      `RUT: ${BANK_DATA.rut}`,
      `Banco: ${BANK_DATA.banco} · ${BANK_DATA.tipo}`,
      `N° de cuenta: ${BANK_DATA.numero}`,
      `Monto: $${clp(o.total)}`,
      '',
      `Cuando transfieras, sube tu comprobante aquí: ${link}`,
    ] : []),
    '',
    '¿Dudas? Responde este correo y te contestamos.',
  ].join('\n')

  return { subject, html, text, replyTo: REPLY_TO_EMAIL }
}
