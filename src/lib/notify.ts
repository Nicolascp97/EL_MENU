/**
 * notify.ts — Módulo centralizado de notificaciones al dueño
 *
 * Todos los avisos que el sistema manda al negocio pasan por aquí. Antes iban
 * a un workflow de n8n; desde oct-2026 se mandan directo:
 *   - WhatsApp → YCloud (ver whatsapp.ts)
 *   - Correo   → Resend, con el detalle completo (ver email.ts)
 * El texto de cada mensaje se arma en ownerMessages.ts.
 *
 * WhatsApp de un pedido nuevo, según la ventana de 24 h del dueño:
 *   - Abierta (escribió o tocó un botón hace < 23 h) → texto libre con la lista
 *     de productos ordenada, línea por línea. Gratis.
 *   - Cerrada → plantilla `pedido_web_resumen` (resumen + botón "Ver
 *     productos"). Al tocarlo, /api/webhook/ycloud le manda la lista completa y
 *     de paso abre la ventana para los pedidos siguientes.
 *
 * Cada aviso queda primero en la tabla `notifications` (bandeja de salida) y
 * después se intenta enviar. Si falla por algo transitorio queda `pendiente` y
 * el cron /api/cron/reintentar-avisos lo reintenta con backoff. Así un aviso
 * nunca se pierde en silencio, que es lo que pasó cuando n8n se cayó.
 *
 * Variables de entorno:
 *   OWNER_WHATSAPP_TO  → número(s) que reciben el WhatsApp, separados por coma
 *   OWNER_EMAIL_TO     → correo(s) que reciben el aviso, separados por coma
 *   ALERT_WHATSAPP_TO  → número de quien administra el sistema: recibe la alerta
 *                        cuando los correos al dueño no se entregan (cron)
 *   + las de whatsapp.ts (YCLOUD_*) y email.ts (RESEND_API_KEY, NOTIFY_EMAIL_FROM)
 *
 * REGLA: llamar a notify*() siempre dentro de `after()` de next/server, y la
 * ruta declara `maxDuration = 30`. En Vercel la función se congela apenas
 * responde: un fetch suelto muere a medio camino.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from './supabase/admin'
import {
  sendWhatsAppTemplate, sendWhatsAppText, templateFixedLength, cleanParam, truncate, toE164,
  MAX_BODY_CHARS, type TemplateName, type WhatsAppResult,
} from './whatsapp'
import { sendEmail, isEmailConfigured, type EmailResult } from './email'
import {
  orderWhatsAppText, orderTemplateParams, orderEmail, alertEmail,
  comprobanteWhatsAppText, comprobanteTemplateParams, comprobanteEmail,
  type OrderRow, type PaymentKind, type EmailPayload,
} from './ownerMessages'
import { customerOrderEmail } from './customerMessages'

export type { OrderRow, PaymentKind } from './ownerMessages'

/** Intentos totales por aviso (el primero + reintentos del cron). */
export const MAX_ATTEMPTS = 6
/** Espera antes del intento N+1, según cuántos van. El cron corre cada 5 min,
 *  así que en la práctica el retraso real se redondea hacia arriba. */
const RETRY_DELAYS_MIN = [1, 5, 15, 60, 180]
/** Un reintento inmediato dentro de la misma invocación para errores de red
 *  pasajeros; el resto queda para el cron. */
const INLINE_RETRY_MS = 2_000
/** La ventana de WhatsApp dura 24 h; se usa 23 h para no quedar justo en el borde. */
const WINDOW_MS = 23 * 60 * 60 * 1000

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

type StockItem = {
  name:  string
  stock: number
  unit:  string
}

type TemplatePayload = { template: TemplateName; params: string[]; buttonPayload?: string }
/** `fallback`: plantilla a usar si WhatsApp rechaza el texto (ventana cerrada). */
type TextPayload     = { text: string; fallback?: TemplatePayload }
type WhatsAppPayload = TemplatePayload | TextPayload

type Delivery =
  | { channel: 'whatsapp'; recipient: string; payload: WhatsAppPayload }
  | { channel: 'email';    recipient: string; payload: EmailPayload }

export type NotificationRow = Delivery & { id: string; event: string; attempts: number }

// ─── Destinatarios y ventana de 24 h ─────────────────────────────────────────

function listEnv(name: string): string[] {
  return (process.env[name] ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
}

export function ownerPhones(): string[] {
  return listEnv('OWNER_WHATSAPP_TO').map(toE164)
}

export function isOwnerPhone(phone: string): boolean {
  return ownerPhones().includes(toE164(phone))
}

/** Registra que el dueño le escribió al número emisor: abre la ventana de 24 h. */
export async function recordInbound(phone: string): Promise<void> {
  const { error } = await createAdminClient()
    .from('whatsapp_contacts')
    .upsert({ phone: toE164(phone), last_inbound_at: new Date().toISOString() })
  if (error) console.error('[notify] no pude registrar el mensaje entrante', error)
}

/** Números con la ventana abierta. Ante cualquier duda (error de DB), ninguno. */
async function phonesWithOpenWindow(admin: SupabaseClient, phones: string[]): Promise<Set<string>> {
  if (phones.length === 0) return new Set()
  const { data, error } = await admin
    .from('whatsapp_contacts')
    .select('phone')
    .in('phone', phones)
    .gte('last_inbound_at', new Date(Date.now() - WINDOW_MS).toISOString())
  if (error) {
    console.error('[notify] no pude consultar whatsapp_contacts, se usa plantilla', error)
    return new Set()
  }
  return new Set((data ?? []).map(r => r.phone as string))
}

function emailDeliveries(email: EmailPayload): Delivery[] {
  // El correo es complementario: si todavía no está configurado no se crean
  // filas que fallarían para siempre.
  if (!isEmailConfigured()) return []
  return listEnv('OWNER_EMAIL_TO').map(e => ({ channel: 'email' as const, recipient: e, payload: email }))
}

/** `whatsapp: null` = aviso solo por correo. */
function buildDeliveries(whatsapp: WhatsAppPayload | null, email: EmailPayload): Delivery[] {
  const deliveries: Delivery[] = []
  if (whatsapp) {
    const phones = ownerPhones()
    if (phones.length === 0) {
      console.error('[notify] OWNER_WHATSAPP_TO no está configurado: no se manda WhatsApp.')
    }
    for (const p of phones) deliveries.push({ channel: 'whatsapp', recipient: p, payload: whatsapp })
  }
  return [...deliveries, ...emailDeliveries(email)]
}

// ─── Core ────────────────────────────────────────────────────────────────────

function sendTemplate(to: string, p: TemplatePayload): Promise<WhatsAppResult> {
  return sendWhatsAppTemplate(to, p.template, p.params, p.buttonPayload)
}

async function deliver(d: Delivery): Promise<WhatsAppResult | EmailResult> {
  if (d.channel === 'email') return sendEmail({ to: d.recipient, ...d.payload })

  const p = d.payload
  if (!('text' in p)) return sendTemplate(d.recipient, p)

  const res = await sendWhatsAppText(d.recipient, p.text)
  if (!res.ok && !res.retryable && p.fallback) {
    console.warn(`[notify] WhatsApp rechazó el texto a ${d.recipient} (${res.error}); se manda la plantilla.`)
    return sendTemplate(d.recipient, p.fallback)
  }
  return res
}

/**
 * Intenta enviar un aviso ya guardado y deja registrado el resultado.
 * Lo usan tanto el envío inicial como el cron de reintentos.
 */
export async function attemptDelivery(
  admin: SupabaseClient,
  row: NotificationRow,
  { inlineRetry = false } = {},
): Promise<boolean> {
  let result = await deliver(row)
  let attempts = row.attempts + 1

  if (!result.ok && result.retryable && inlineRetry && attempts < MAX_ATTEMPTS) {
    await sleep(INLINE_RETRY_MS)
    result = await deliver(row)
    attempts++
  }

  if (result.ok) {
    console.log(`[notify] "${row.event}" enviado por ${row.channel} a ${row.recipient} (intento ${attempts}).`)
    await admin.from('notifications').update({
      status:      'enviado',
      attempts,
      provider_id: result.id,
      last_error:  null,
      sent_at:     new Date().toISOString(),
    }).eq('id', row.id)
    return true
  }

  const giveUp = !result.retryable || attempts >= MAX_ATTEMPTS
  const delayMin = RETRY_DELAYS_MIN[Math.min(attempts - 1, RETRY_DELAYS_MIN.length - 1)]
  console.error(
    `[notify] fallo "${row.event}" por ${row.channel} a ${row.recipient} ` +
    `(intento ${attempts}/${MAX_ATTEMPTS}): ${result.error}` +
    (giveUp ? ' — AVISO PERDIDO, no se reintenta.' : ` — se reintenta en ~${delayMin} min.`),
  )
  await admin.from('notifications').update({
    status:          giveUp ? 'fallido' : 'pendiente',
    attempts,
    last_error:      result.error.slice(0, 1000),
    next_attempt_at: new Date(Date.now() + delayMin * 60_000).toISOString(),
  }).eq('id', row.id)
  return false
}

async function dispatch(event: string, orderId: string | null, deliveries: Delivery[]): Promise<void> {
  if (deliveries.length === 0) return
  const admin = createAdminClient()

  const { data: rows, error } = await admin
    .from('notifications')
    .insert(deliveries.map(d => ({
      event,
      order_id:  orderId,
      channel:   d.channel,
      recipient: d.recipient,
      payload:   d.payload,
    })))
    .select('id, event, channel, recipient, payload, attempts')

  if (error || !rows) {
    // Si la DB falla igual se intenta avisar: es preferible un aviso sin
    // registro a no avisar.
    console.error(`[notify] no pude guardar "${event}" en notifications, envío sin registro.`, error)
    await Promise.all(deliveries.map(async d => {
      const r = await deliver(d)
      if (!r.ok) console.error(`[notify] AVISO PERDIDO "${event}" por ${d.channel} a ${d.recipient}: ${r.error}`)
    }))
    return
  }

  await Promise.all(
    (rows as NotificationRow[]).map(r => attemptDelivery(admin, r, { inlineRetry: true })),
  )
}

/**
 * WhatsApp avisó (vía webhook) que un mensaje ya aceptado falló al entregarse.
 * Se marca el aviso como fallido y, si era un texto con plantilla de respaldo
 * (la ventana se había cerrado), se manda la plantilla.
 */
export async function handleDeliveryFailure(providerId: string, error: string): Promise<void> {
  const admin = createAdminClient()
  const { data: row } = await admin
    .from('notifications')
    .select('id, event, order_id, channel, recipient, payload')
    .eq('provider_id', providerId)
    .maybeSingle()
  if (!row) return

  await admin.from('notifications')
    .update({ status: 'fallido', last_error: `Entrega fallida: ${error}`.slice(0, 1000) })
    .eq('id', row.id)

  const payload = row.payload as WhatsAppPayload
  if (row.channel === 'whatsapp' && 'text' in payload && payload.fallback) {
    console.warn(`[notify] texto de "${row.event}" no se entregó a ${row.recipient}; reenvío como plantilla.`)
    await dispatch(row.event, row.order_id, [{ channel: 'whatsapp', recipient: row.recipient, payload: payload.fallback }])
  }
}

// ─── Pedidos ─────────────────────────────────────────────────────────────────

function orderTemplate(order: OrderRow, kind: PaymentKind): TemplatePayload {
  return {
    template:      'pedido_web_resumen',
    params:        orderTemplateParams(order, kind),
    buttonPayload: `ver_pedido:${order.id}`,
  }
}

async function notifyPedido(event: string, order: OrderRow, kind: PaymentKind): Promise<void> {
  const admin    = createAdminClient()
  const phones   = ownerPhones()
  const open     = await phonesWithOpenWindow(admin, phones)
  const template = orderTemplate(order, kind)
  const text     = orderWhatsAppText(order, kind)

  if (phones.length === 0) console.error('[notify] OWNER_WHATSAPP_TO no está configurado: no se manda WhatsApp.')

  await dispatch(event, order.id, [
    ...phones.map(p => ({
      channel:   'whatsapp' as const,
      recipient: p,
      payload:   open.has(p) ? { text, fallback: template } : template,
    })),
    ...emailDeliveries(orderEmail(order, kind)),
  ])
}

/**
 * El dueño tocó "Ver productos": se le manda la lista completa. La ventana ya
 * está abierta (tocar el botón cuenta como mensaje entrante).
 */
export async function notifyDetallePedido(phone: string, order: OrderRow, kind: PaymentKind): Promise<void> {
  await dispatch('detalle_pedido', order.id, [
    { channel: 'whatsapp', recipient: toE164(phone), payload: { text: orderWhatsAppText(order, kind) } },
  ])
}

// ─── 1. Nuevo pedido por TRANSFERENCIA ───────────────────────────────────────

export async function notifyPedidoTransferencia(order: OrderRow): Promise<void> {
  await notifyPedido('pedido_transferencia', order, 'transfer')
}

// ─── 2. Nuevo pedido por WEBPAY (pago aprobado) ──────────────────────────────

export async function notifyPedidoWebpay(order: OrderRow): Promise<void> {
  await notifyPedido('pedido_webpay', order, 'webpay')
}

// ─── Confirmación al CLIENTE por correo ──────────────────────────────────────

/**
 * Correo de "Recibimos tu pedido" al correo que dejó el cliente. Pasa por la
 * bandeja `notifications` como todo aviso, así que se reintenta si Resend falla.
 * Los pedidos viejos no tienen correo: en ese caso no se manda nada.
 */
export async function notifyConfirmacionCliente(order: OrderRow, kind: PaymentKind): Promise<void> {
  const to = order.customer_email?.trim()
  if (!to) return
  if (!isEmailConfigured()) {
    console.error('[notify] correo no configurado: no se manda la confirmación al cliente.')
    return
  }
  await dispatch('confirmacion_cliente', order.id, [
    { channel: 'email', recipient: to, payload: customerOrderEmail(order, kind) },
  ])
}

// ─── Comprobante de transferencia subido por el cliente ──────────────────────

export async function notifyComprobante(order: OrderRow): Promise<void> {
  const admin    = createAdminClient()
  const phones   = ownerPhones()
  const open     = await phonesWithOpenWindow(admin, phones)
  const template: TemplatePayload = { template: 'comprobante_recibido', params: comprobanteTemplateParams(order) }
  const text     = comprobanteWhatsAppText(order)

  if (phones.length === 0) console.error('[notify] OWNER_WHATSAPP_TO no está configurado: no se manda WhatsApp.')

  await dispatch('comprobante_recibido', order.id, [
    ...phones.map(p => ({
      channel:   'whatsapp' as const,
      recipient: p,
      payload:   open.has(p) ? { text, fallback: template } : template,
    })),
    ...emailDeliveries(comprobanteEmail(order)),
  ])
}

// ─── Alerta técnica: correos al dueño que no llegaron ────────────────────────

/** Número de quien administra el sistema (Nico). NO es el del dueño. */
export function alertPhones(): string[] {
  return listEnv('ALERT_WHATSAPP_TO').map(toE164)
}

/**
 * Avisa por WhatsApp (canal que no depende del correo roto) que correos al
 * dueño no se entregaron. Siempre va por plantilla: son pocos y así no hay que
 * rastrear la ventana de 24 h de otro número.
 * Devuelve false si no hay a quién avisar (ALERT_WHATSAPP_TO sin configurar).
 */
export async function notifyCorreoNoEntregado(count: number, motivo: string): Promise<boolean> {
  const phones = alertPhones()
  if (phones.length === 0) {
    console.error('[notify] ALERT_WHATSAPP_TO no está configurado: no se avisa que los correos al dueño no llegan.')
    return false
  }
  const budget = MAX_BODY_CHARS - templateFixedLength('alerta_correo_no_entregado') - 10
  const template: TemplatePayload = {
    template: 'alerta_correo_no_entregado',
    params:   [String(count), truncate(cleanParam(motivo), budget)],
  }
  await dispatch('alerta_correo', null, phones.map(p => ({ channel: 'whatsapp' as const, recipient: p, payload: template })))
  return true
}

// ─── 3. Nueva solicitud de registro MAYORISTA ────────────────────────────────

export async function notifyRegistroMayorista(data: {
  name:  string
  email: string
  phone: string
}): Promise<void> {
  const phone = data.phone || 'No indicó'
  await dispatch('registro_mayorista', null, buildDeliveries(
    { template: 'registro_mayorista_nuevo', params: [truncate(data.name, 200), truncate(data.email, 200), truncate(phone, 30)] },
    alertEmail('Nuevo registro mayorista', `${data.name}\n${data.email}\nTel: ${phone}`),
  ))
}

// ─── 4. Mayorista APROBADO ────────────────────────────────────────────────────

/** Solo correo: lo aprueba el mismo dueño desde el panel, no necesita un
 *  WhatsApp pagado para enterarse de lo que acaba de hacer. */
export async function notifyMayoristaAprobado(data: {
  name:  string
  email: string
}): Promise<void> {
  await dispatch('mayorista_aprobado', null, buildDeliveries(
    null,
    alertEmail('Mayorista aprobado', `${data.name}\n${data.email}`),
  ))
}

// ─── 5. Alerta de STOCK BAJO ─────────────────────────────────────────────────

export async function notifyStockBajo(items: StockItem[]): Promise<void> {
  if (items.length === 0) return
  const lines = items.map(i => `${i.name}: ${i.stock} ${i.unit} restante${i.stock !== 1 ? 's' : ''}`)
  const budget = MAX_BODY_CHARS - templateFixedLength('alerta_stock_bajo') - 30
  await dispatch('stock_bajo', null, buildDeliveries(
    { template: 'alerta_stock_bajo', params: [truncate(cleanParam(lines.join(' · ')), budget)] },
    alertEmail('Stock bajo', lines.join('\n')),
  ))
}
