/**
 * ownerMessages.ts — Cómo se le muestra un pedido al DUEÑO (WhatsApp y correo).
 *
 * Funciones puras: arman texto a partir del pedido, sin enviar nada. El envío
 * vive en notify.ts.
 *
 * Cada producto va en su propia línea, legible de un vistazo para armar el
 * pedido:  "• 3 × Palta Hass Grande Cremosa (1 kg) — $11,400"
 * La presentación entre paréntesis se omite cuando el nombre ya la dice
 * ("Miel Natural 1kg", "Huevo Blanco 30u") para no repetir.
 *
 * El mensaje del cliente (botón naranjo) usa otro formato, en orderMessage.ts.
 */

import { clp, shortId, catalogUrl } from './orderMessage'
import { resolvePresentation } from './units'
import { cleanParam, truncate, templateFixedLength, MAX_BODY_CHARS, MAX_TEXT_CHARS } from './whatsapp'
import { escapeHtml } from './email'

export type OrderItemRow = {
  product_name: string
  qty:          number
  unit:         string
  unit_price:   number
  unit_qty?:    number | null
}

export type OrderRow = {
  id:              string
  total:           number
  phone:           string
  commune:         string
  address:         string
  name?:           string | null
  notes?:          string | null
  customer_type?:  'minorista' | 'mayorista' | null
  /** Correo del cliente (obligatorio en pedidos nuevos; los viejos no lo tienen). */
  customer_email?: string | null
  items:           OrderItemRow[]
}

export type PaymentKind = 'webpay' | 'transfer'

// ─── Piezas comunes ──────────────────────────────────────────────────────────

const isPickup = (o: OrderRow) => o.commune === 'Retiro en tienda' && o.address === 'Retiro en tienda'

export function deliveryText(o: OrderRow): string {
  return isPickup(o) ? 'Retiro en tienda' : `${o.address.replace(/\s+/g, ' ').trim()}, ${o.commune}`
}

export function paymentText(kind: PaymentKind): string {
  return kind === 'webpay'
    ? 'PAGADO con Webpay'
    : 'PENDIENTE — transferencia (esperar comprobante)'
}

function customerText(o: OrderRow): string {
  return `${o.name?.trim() || 'Sin nombre'} (${o.customer_type ?? 'minorista'})`
}

function panelUrl(): string {
  return `${(process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.el-menu.cl').replace(/\/$/, '')}/admin`
}

/** "500 gr", "Saco 24 kg", "Paquete 3 unidades"... (misma lógica del catálogo). */
export function presentationLabel(i: OrderItemRow): string {
  return resolvePresentation({
    price:              i.unit_price,
    price_wholesale:    null,
    unit:               i.unit,
    unit_wholesale:     null,
    unit_qty:           i.unit_qty ?? 1,
    unit_qty_wholesale: null,
  }).label
}

/** true si mostrar la presentación sería repetir lo que ya dice el nombre. */
function labelIsRedundant(name: string, label: string): boolean {
  if (/^1 unidad$/i.test(label)) return true
  const lower   = name.toLowerCase()
  const numbers = label.match(/\d+(?:[.,]\d+)?/g)
  // "Paquete", "Caja", "Atado": aportan, salvo que el nombre ya lo diga
  // ("Acelga Paquete grande").
  if (!numbers) return lower.includes(label.toLowerCase())
  const compact = lower.replace(/\s+/g, '')
  return numbers.every(n => compact.includes(n))
}

/** "3 × Palta Hass Grande Cremosa (1 kg)" — sin precio. */
export function itemDescription(i: OrderItemRow): string {
  const name  = i.product_name.trim()
  const label = presentationLabel(i)
  return `${i.qty} × ${name}${labelIsRedundant(name, label) ? '' : ` (${label})`}`
}

export function itemLine(i: OrderItemRow): string {
  return `• ${itemDescription(i)} — $${clp(i.qty * i.unit_price)}`
}

// ─── WhatsApp: texto libre (ventana de 24 h abierta) ─────────────────────────

/**
 * Mensaje completo y ordenado. Se manda cuando el dueño tiene la ventana de
 * 24 h abierta (o al tocar "Ver productos" en la plantilla).
 */
export function orderWhatsAppText(o: OrderRow, kind: PaymentKind): string {
  const note = o.notes?.trim()
  const head = [
    `🛒 *Nuevo pedido #${shortId(o.id)}*`,
    `💳 ${kind === 'webpay' ? '*PAGADO* con Webpay' : '*PENDIENTE* — transferencia (esperar comprobante)'}`,
    '',
    `👤 ${customerText(o)}`,
    `📞 ${o.phone}`,
    `📍 ${deliveryText(o)}`,
    ...(note ? ['', '📝 *Nota del cliente:*', note] : []),
    '',
    `📦 *Productos (${o.items.length}):*`,
  ]
  const tail = ['', `💰 *Total: $${clp(o.total)}*`]

  // Un pedido mayorista enorme podría pasarse del tope de WhatsApp: se listan
  // los que quepan y el resto queda en el panel/correo.
  const budget = MAX_TEXT_CHARS - head.join('\n').length - tail.join('\n').length - 80
  const lines: string[] = []
  let used = 0
  for (const [idx, item] of o.items.entries()) {
    const line = itemLine(item)
    if (used + line.length + 1 > budget) {
      lines.push(`… y ${o.items.length - idx} producto(s) más. Revisa el panel o el correo.`)
      break
    }
    lines.push(line)
    used += line.length + 1
  }

  return [...head, ...lines, ...tail].join('\n')
}

// ─── WhatsApp: plantilla pedido_web_resumen (ventana cerrada) ────────────────

/** Tope para la nota en la plantilla; el texto libre y el correo la llevan entera. */
const MAX_NOTE_CHARS = 400

/** Las 8 variables de `pedido_web_resumen`, sin pasarse de 1024 caracteres. */
export function orderTemplateParams(o: OrderRow, kind: PaymentKind): string[] {
  const params = [
    shortId(o.id),
    customerText(o),
    o.phone,
    deliveryText(o),
    paymentText(kind),
    o.notes || 'Sin nota',
    String(o.items.length),
    clp(o.total),
  ].map(cleanParam)

  // Lo único largo es la nota: se recorta si hace falta.
  const others = params.reduce((n, p, i) => (i === 5 ? n : n + p.length), 0)
  const budget = MAX_BODY_CHARS - templateFixedLength('pedido_web_resumen') - others - 30
  params[5] = truncate(params[5], Math.min(MAX_NOTE_CHARS, Math.max(budget, 20)))
  return params
}

// ─── Correo ──────────────────────────────────────────────────────────────────

export type EmailPayload = { subject: string; html: string; text: string; replyTo?: string }

export function orderEmail(o: OrderRow, kind: PaymentKind): EmailPayload {
  const id      = shortId(o.id)
  const name    = o.name?.trim() || 'Sin nombre'
  const pago    = paymentText(kind)
  const entrega = deliveryText(o)
  const note    = o.notes?.trim() || ''
  const panel   = panelUrl()

  const subject = `🛒 Pedido #${id} — $${clp(o.total)} — ${name} (${kind === 'webpay' ? 'PAGADO' : 'PENDIENTE'})`

  const rows = o.items.map(i => `
    <tr>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;white-space:nowrap"><strong>${i.qty} ×</strong></td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee">${escapeHtml(i.product_name.trim())}
        <span style="color:#777">· ${escapeHtml(presentationLabel(i))}</span></td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">$${clp(i.qty * i.unit_price)}</td>
    </tr>`).join('')

  const html = `
<div style="font-family:Arial,sans-serif;max-width:600px;color:#222">
  <h2 style="margin:0 0 4px">🛒 Nuevo pedido #${id}</h2>
  <p style="margin:0 0 16px;color:#555">${escapeHtml(pago)}</p>
  ${note ? `<div style="background:#FFF4E5;border-left:4px solid #F28C28;padding:10px 12px;margin:0 0 16px">
    <strong>📝 Nota del cliente:</strong><br>${escapeHtml(note).replace(/\n/g, '<br>')}</div>` : ''}
  <table style="border-collapse:collapse;margin:0 0 16px">
    <tr><td style="padding:2px 12px 2px 0;color:#777">Cliente</td><td>${escapeHtml(customerText(o))}</td></tr>
    <tr><td style="padding:2px 12px 2px 0;color:#777">Teléfono</td><td>${escapeHtml(o.phone)}</td></tr>
    <tr><td style="padding:2px 12px 2px 0;color:#777">Entrega</td><td>${escapeHtml(entrega)}</td></tr>
    <tr><td style="padding:2px 12px 2px 0;color:#777">Catálogo</td><td>${catalogUrl(o.customer_type)}</td></tr>
  </table>
  <table style="border-collapse:collapse;width:100%">
    <tr style="background:#f5f5f5"><th style="padding:6px 8px;text-align:left">Cant.</th>
      <th style="padding:6px 8px;text-align:left">Producto (${o.items.length})</th><th style="padding:6px 8px;text-align:right">Subtotal</th></tr>
    ${rows}
    <tr><td></td><td style="padding:8px;text-align:right"><strong>TOTAL</strong></td>
      <td style="padding:8px;text-align:right"><strong>$${clp(o.total)}</strong></td></tr>
  </table>
  <p style="margin:24px 0 0"><a href="${panel}" style="background:#2E7D32;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Abrir panel</a></p>
</div>`

  const text = [
    `Nuevo pedido #${id}`,
    pago,
    '',
    ...(note ? [`NOTA DEL CLIENTE: ${note}`, ''] : []),
    `Cliente: ${customerText(o)}`,
    `Teléfono: ${o.phone}`,
    `Entrega: ${entrega}`,
    '',
    `Productos (${o.items.length}):`,
    ...o.items.map(itemLine),
    '',
    `TOTAL: $${clp(o.total)}`,
    '',
    `Panel: ${panel}`,
  ].join('\n')

  return { subject, html, text }
}

// ─── Comprobante de transferencia subido por el cliente ──────────────────────

/** Ruta del admin que redirige al comprobante con una URL firmada de 60 s. */
export function comprobanteAdminUrl(orderId: string): string {
  return `${(process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.el-menu.cl').replace(/\/$/, '')}/api/admin/comprobante?orderId=${orderId}`
}

/** Texto libre (ventana de 24 h abierta). */
export function comprobanteWhatsAppText(o: OrderRow): string {
  return [
    `🧾 *Comprobante recibido* — pedido #${shortId(o.id)}`,
    '',
    `👤 ${customerText(o)}`,
    `📞 ${o.phone}`,
    `💰 *Total: $${clp(o.total)}*`,
    '',
    'El cliente subió su comprobante de transferencia. Míralo y confirma el pago aquí:',
    comprobanteAdminUrl(o.id),
  ].join('\n')
}

/** Las 3 variables de `comprobante_recibido`: nº de pedido, cliente, total. */
export function comprobanteTemplateParams(o: OrderRow): string[] {
  return [shortId(o.id), customerText(o), clp(o.total)].map(cleanParam)
}

export function comprobanteEmail(o: OrderRow): EmailPayload {
  const id    = shortId(o.id)
  const name  = o.name?.trim() || 'Sin nombre'
  const link  = comprobanteAdminUrl(o.id)
  const panel = panelUrl()

  const html = `
<div style="font-family:Arial,sans-serif;max-width:600px;color:#222">
  <h2 style="margin:0 0 4px">🧾 Comprobante recibido — pedido #${id}</h2>
  <p style="margin:0 0 16px;color:#555">El cliente subió su comprobante de transferencia. Revísalo y confirma el pago.</p>
  <table style="border-collapse:collapse;margin:0 0 16px">
    <tr><td style="padding:2px 12px 2px 0;color:#777">Cliente</td><td>${escapeHtml(customerText(o))}</td></tr>
    <tr><td style="padding:2px 12px 2px 0;color:#777">Teléfono</td><td>${escapeHtml(o.phone)}</td></tr>
    <tr><td style="padding:2px 12px 2px 0;color:#777">Total</td><td><strong>$${clp(o.total)}</strong></td></tr>
  </table>
  <p style="margin:0"><a href="${link}" style="background:#2E7D32;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Ver comprobante</a>
     &nbsp; <a href="${panel}" style="color:#2E7D32">Abrir panel</a></p>
  <p style="margin:16px 0 0;color:#777;font-size:12px">Debes tener la sesión de administrador iniciada para ver el comprobante.</p>
</div>`

  const text = [
    `Comprobante recibido — pedido #${id}`,
    '',
    `Cliente: ${customerText(o)}`,
    `Teléfono: ${o.phone}`,
    `Total: $${clp(o.total)}`,
    '',
    `Ver comprobante: ${link}`,
    `Panel: ${panel}`,
  ].join('\n')

  return { subject: `🧾 Comprobante recibido — pedido #${id} — ${name} — $${clp(o.total)}`, html, text }
}

// ─── Alertas (correo simple) ─────────────────────────────────────────────────

export function alertEmail(title: string, detail: string): EmailPayload {
  return {
    subject: `🔔 El Menú — ${title}`,
    text:    `${title}\n\n${detail}`,
    html:    `<div style="font-family:Arial,sans-serif"><h3>🔔 ${escapeHtml(title)}</h3>` +
             `<p>${escapeHtml(detail).replace(/\n/g, '<br>')}</p></div>`,
  }
}
