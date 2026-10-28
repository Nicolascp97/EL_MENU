/**
 * resendWebhook.ts — Lógica PURA del webhook de Resend (sin DB ni red).
 *
 * Resend firma sus webhooks con Svix:
 *   - cabeceras svix-id, svix-timestamp (segundos) y svix-signature
 *   - firma = base64( HMAC-SHA256( clave, `${svix-id}.${svix-timestamp}.${cuerpo crudo}` ) )
 *   - la clave es el secreto `whsec_<base64>` con la parte base64 decodificada
 *   - svix-signature trae una o más firmas separadas por espacio: "v1,<base64> v1,<base64>"
 *
 * Aquí también viven el mapeo de eventos de entrega a un estado, la regla de
 * "un estado final no retrocede" y los criterios que usan el cron y el panel.
 * Sin imports con alias "@/" para poder probarlo con `npm test`.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'

/** Se rechazan firmas con más de 5 min de diferencia (evita reenvíos viejos). */
export const SIGNATURE_TOLERANCE_S = 300

export type DeliveryStatus = 'delivered' | 'delayed' | 'bounced' | 'complained' | 'failed'

// ─── Firma Svix ──────────────────────────────────────────────────────────────

export type SvixInput = {
  id:         string | null
  timestamp:  string | null
  signature:  string | null
  body:       string
  /** Secreto `whsec_...` tal como lo muestra el dashboard de Resend. */
  secret:     string
  /** Solo para tests. */
  nowMs?:     number
  toleranceS?: number
}

function secretKey(secret: string): Buffer {
  const raw = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret
  return Buffer.from(raw, 'base64')
}

export function verifySvixSignature(input: SvixInput): boolean {
  const { id, timestamp, signature, body, secret } = input
  if (!id || !timestamp || !signature || !secret) return false

  const ts = Number(timestamp)
  if (!Number.isFinite(ts)) return false
  const nowS = (input.nowMs ?? Date.now()) / 1000
  if (Math.abs(nowS - ts) > (input.toleranceS ?? SIGNATURE_TOLERANCE_S)) return false

  const expected = createHmac('sha256', secretKey(secret))
    .update(`${id}.${timestamp}.${body}`)
    .digest()

  // Se compara contra TODAS las firmas v1 de la cabecera (Svix rota secretos y
  // manda varias a la vez) sin cortar antes, para no filtrar cuál coincidió.
  let ok = false
  for (const part of signature.split(' ')) {
    const comma = part.indexOf(',')
    if (comma < 0 || part.slice(0, comma) !== 'v1') continue
    const given = Buffer.from(part.slice(comma + 1), 'base64')
    if (given.length === expected.length && timingSafeEqual(given, expected)) ok = true
  }
  return ok
}

// ─── Eventos de entrega ──────────────────────────────────────────────────────

const EVENT_TO_STATUS: Record<string, DeliveryStatus> = {
  'email.delivered':        'delivered',
  'email.delivery_delayed': 'delayed',
  'email.bounced':          'bounced',
  'email.complained':       'complained',
  'email.failed':           'failed',
  // Resend no envió porque la dirección está en su lista de supresión (rebote previo).
  'email.suppressed':       'failed',
}

export type DeliveryEvent = {
  emailId: string
  status:  DeliveryStatus
  /** Motivo exacto que informa Resend (rebote, falla, demora), si lo hay. */
  error:   string | null
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

/**
 * Convierte el cuerpo de un webhook en un evento de entrega. Devuelve null
 * para todo lo que no sea de entrega (sent, opened, clicked, desconocidos...):
 * esos se ignoran sin fallar.
 */
export function parseResendEvent(payload: unknown): DeliveryEvent | null {
  if (!payload || typeof payload !== 'object') return null
  const p = payload as { type?: unknown; data?: unknown }
  const type = str(p.type)
  const status = type ? EVENT_TO_STATUS[type] : undefined
  if (!status) return null
  if (!p.data || typeof p.data !== 'object') return null

  const d = p.data as {
    email_id?: unknown
    bounce?:   { message?: unknown; type?: unknown; subType?: unknown }
    failed?:   { reason?: unknown }
    reason?:   unknown
    delay?:    { message?: unknown }
  }
  const emailId = str(d.email_id)
  if (!emailId) return null

  let error: string | null = null
  if (status === 'bounced' && d.bounce) {
    const kind = [str(d.bounce.type), str(d.bounce.subType)].filter(Boolean).join('/')
    error = [kind, str(d.bounce.message)].filter(Boolean).join(': ') || null
  } else if (status === 'failed') {
    error = str(d.failed?.reason) ?? str(d.reason) ?? type
  } else if (status === 'delayed') {
    error = str(d.delay?.message) ?? str(d.reason)
  } else if (status === 'complained') {
    error = 'El destinatario marcó el correo como spam'
  }

  return { emailId, status, error: error ? error.slice(0, 500) : null }
}

// ─── Reglas de estado ────────────────────────────────────────────────────────

/** Mayor número = estado más "final". `delayed` es transitorio. */
const RANK: Record<DeliveryStatus, number> = {
  delayed: 1, delivered: 2, failed: 3, bounced: 3, complained: 4,
}

export function isDeliveryStatus(v: unknown): v is DeliveryStatus {
  return typeof v === 'string' && v in RANK
}

/** Rebotado, reportado como spam o fallido: el correo NO llegó bien. */
export function isFailureStatus(s: string | null | undefined): boolean {
  return s === 'bounced' || s === 'complained' || s === 'failed'
}

/**
 * ¿Aplica `next` sobre el estado actual? Un evento repetido o atrasado nunca
 * retrocede: `delayed` no pisa a `delivered`/`bounced`, y `delivered` no pisa
 * a un rebote. Sí avanza: delayed → delivered → complained, etc.
 */
export function shouldAdvance(current: string | null | undefined, next: DeliveryStatus): boolean {
  if (!isDeliveryStatus(current)) return true
  return RANK[next] > RANK[current]
}

// ─── Criterios de alerta (cron) y panel ──────────────────────────────────────

/** Un correo "enviado" sin evento de entrega pasado este tiempo se considera sospechoso. */
export const SILENT_AFTER_MS = 30 * 60 * 1000
/** Pasado este tiempo ya no se alerta por silencio (evita alertar por correos viejos). */
export const SILENT_LOOKBACK_MS = 6 * 60 * 60 * 1000

export type OwnerEmailRow = {
  status:          string
  delivery_status: string | null
  sent_at:         string | null
}

/**
 * - 'problem': Resend informó rebote / spam / falla, o el envío quedó fallido.
 * - 'silent' : aceptado por Resend hace más de 30 min y sin ningún evento.
 * - null     : todo en orden (o aún muy reciente / muy antiguo para opinar).
 */
export function alertReason(row: OwnerEmailRow, nowMs: number): 'problem' | 'silent' | null {
  // 'fallido' sin evento de entrega = Resend ni siquiera aceptó el envío.
  if (isFailureStatus(row.delivery_status) || row.status === 'fallido') return 'problem'
  if (row.delivery_status || row.status !== 'enviado' || !row.sent_at) return null
  const age = nowMs - new Date(row.sent_at).getTime()
  return age >= SILENT_AFTER_MS && age <= SILENT_LOOKBACK_MS ? 'silent' : null
}

export type OwnerEmailState =
  | { kind: 'delivered' }
  | { kind: 'in_transit' }
  | { kind: 'problem'; detail: string }

/**
 * Estado del correo al dueño de un pedido, para la tarjeta del panel.
 * null = no hay correo registrado para ese pedido (no se muestra nada).
 * Con varios destinatarios gana el peor caso.
 */
export function ownerEmailState(
  rows: { status: string; delivery_status: string | null; delivery_error: string | null }[],
): OwnerEmailState | null {
  if (rows.length === 0) return null
  const bad = rows.find(r => isFailureStatus(r.delivery_status) || r.status === 'fallido')
  if (bad) {
    const label = bad.delivery_status === 'complained' ? 'marcado como spam'
      : bad.delivery_status === 'bounced' ? 'rebotó' : 'no se pudo enviar'
    return { kind: 'problem', detail: bad.delivery_error ? `${label} (${bad.delivery_error})` : label }
  }
  return rows.every(r => r.delivery_status === 'delivered') ? { kind: 'delivered' } : { kind: 'in_transit' }
}
