import { NextResponse, after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  verifySvixSignature, parseResendEvent, shouldAdvance, isFailureStatus,
  type DeliveryEvent,
} from '@/lib/resendWebhook'

/**
 * POST /api/webhook/resend — Eventos de entrega que manda Resend.
 *
 * "enviado" en `notifications` solo quiere decir que Resend aceptó el correo.
 * Este webhook guarda lo que pasó después (entregado, demorado, rebotado,
 * reportado como spam, fallido) en delivery_status / delivered_at /
 * delivery_error, para poder demostrar que un aviso llegó.
 *
 * Si un correo al DUEÑO rebota, es reportado como spam o falla, la fila pasa
 * a status 'fallido'. El cron /api/cron/reintentar-avisos avisa a Nico por
 * WhatsApp. Los correos al cliente (confirmacion_cliente) solo registran el
 * estado de entrega.
 *
 * Eventos que no son de entrega (sent, opened, clicked...) se ignoran con 200.
 * Los ids que no están en `notifications` también: el webhook de Resend es de
 * toda la cuenta y puede traer correos de otros proyectos.
 *
 * Variables de entorno:
 *   RESEND_WEBHOOK_SECRET → "Signing secret" (whsec_...) del endpoint en Resend
 */

export const maxDuration = 30

/** El evento puede llegar antes de que guardemos el provider_id del envío. */
const LOOKUP_RETRY_MS = 4_000

export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET
  if (!secret) {
    console.error('[webhook/resend] RESEND_WEBHOOK_SECRET no está configurado')
    return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 })
  }

  const raw = await req.text()
  const valid = verifySvixSignature({
    id:        req.headers.get('svix-id'),
    timestamp: req.headers.get('svix-timestamp'),
    signature: req.headers.get('svix-signature'),
    body:      raw,
    secret,
  })
  if (!valid) {
    console.warn('[webhook/resend] firma inválida, evento descartado')
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }

  const event = parseResendEvent(payload)
  if (!event) return NextResponse.json({ ok: true, ignored: true })

  console.log(`[webhook/resend] ${event.status} (${event.emailId})`)

  // Resend espera un 2xx rápido; el trabajo sigue en `after()`.
  after(async () => {
    try {
      await applyDeliveryEvent(event)
    } catch (err) {
      console.error(`[webhook/resend] error procesando ${event.status} (${event.emailId})`, err)
    }
  })

  return NextResponse.json({ ok: true })
}

type Row = {
  id: string
  event: string
  channel: string
  recipient: string
  delivery_status: string | null
}

async function findRow(emailId: string): Promise<Row | null> {
  const { data } = await createAdminClient()
    .from('notifications')
    .select('id, event, channel, recipient, delivery_status')
    .eq('provider_id', emailId)
    .maybeSingle()
  return (data as Row | null) ?? null
}

async function applyDeliveryEvent(event: DeliveryEvent): Promise<void> {
  let row = await findRow(event.emailId)
  if (!row) {
    await new Promise(r => setTimeout(r, LOOKUP_RETRY_MS))
    row = await findRow(event.emailId)
  }
  if (!row) {
    console.log(`[webhook/resend] ${event.emailId} no está en notifications, se ignora.`)
    return
  }
  if (!shouldAdvance(row.delivery_status, event.status)) return

  const update: Record<string, unknown> = {
    delivery_status: event.status,
    delivery_error:  event.error,
  }
  if (event.status === 'delivered') update.delivered_at = new Date().toISOString()

  // Un aviso al dueño que no llegó queda visible como fallido. No se reintenta:
  // reenviar a una casilla que rebota no sirve, hay que arreglar el destino.
  const ownerEmail = row.channel === 'email' && row.event !== 'confirmacion_cliente'
  if (ownerEmail && isFailureStatus(event.status)) {
    update.status = 'fallido'
    update.last_error = `Correo no entregado (${event.status}): ${event.error ?? 'sin detalle'}`.slice(0, 1000)
  }

  // La condición sobre delivery_status evita pisar a un evento concurrente más final.
  const q = createAdminClient().from('notifications').update(update).eq('id', row.id)
  const { error } = await (row.delivery_status === null ? q.is('delivery_status', null) : q.eq('delivery_status', row.delivery_status))
  if (error) throw error

  if (isFailureStatus(event.status) && ownerEmail) {
    console.error(`[webhook/resend] CORREO AL DUEÑO NO ENTREGADO a ${row.recipient}: ${event.status} — ${event.error ?? 'sin detalle'}`)
  }
}
