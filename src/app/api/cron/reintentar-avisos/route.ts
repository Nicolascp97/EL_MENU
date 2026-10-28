import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import type { SupabaseClient } from '@supabase/supabase-js'
import { attemptDelivery, notifyCorreoNoEntregado, MAX_ATTEMPTS, type NotificationRow } from '@/lib/notify'
import { alertReason } from '@/lib/resendWebhook'

/**
 * GET /api/cron/reintentar-avisos — Vercel Cron cada 5 min (ver vercel.json).
 *
 * Reintenta los avisos al dueño que quedaron `pendiente` en la tabla
 * `notifications` (YCloud o Resend caídos, timeout, etc.).
 */

export const maxDuration = 60

/** Por corrida. Con ~10 pedidos al día nunca debería haber más que esto. */
const BATCH = 20
/** Un aviso recién creado se está enviando en el `after()` de la ruta que lo
 *  originó; se le da este margen para no mandarlo dos veces. */
const GRACE_MS = 60_000

export async function GET(req: Request) {
  const auth = req.headers.get('authorization') ?? ''
  const cronSecret = process.env.CRON_SECRET ?? ''
  if (!cronSecret) {
    console.error('CRON_SECRET no está configurado')
    return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 })
  }
  const expected = Buffer.from(`Bearer ${cronSecret}`)
  let cronValid = false
  try {
    const recv = Buffer.from(auth)
    cronValid = recv.length === expected.length && timingSafeEqual(recv, expected)
  } catch { cronValid = false }
  if (!cronValid) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('notifications')
    .select('id, event, channel, recipient, payload, attempts')
    .eq('status', 'pendiente')
    .lt('attempts', MAX_ATTEMPTS)
    .lte('next_attempt_at', new Date(Date.now() - GRACE_MS).toISOString())
    .order('next_attempt_at', { ascending: true })
    .limit(BATCH)

  if (error) {
    console.error('[cron/reintentar-avisos] no pude leer notifications', error)
    return NextResponse.json({ error: 'DB error' }, { status: 500 })
  }

  const rows = (data ?? []) as NotificationRow[]
  let sent = 0
  for (const row of rows) {
    if (await attemptDelivery(admin, row)) sent++
  }

  if (rows.length) console.log(`[cron/reintentar-avisos] ${sent}/${rows.length} avisos reenviados.`)

  let alerted = 0
  try {
    alerted = await alertarCorreosNoEntregados(admin)
  } catch (err) {
    console.error('[cron/reintentar-avisos] falló la revisión de entrega de correos', err)
  }
  return NextResponse.json({ ok: true, retried: rows.length, sent, alerted })
}

/** Solo se miran correos de las últimas 24 h: lo anterior ya no es un incidente nuevo. */
const ALERT_LOOKBACK_MS = 24 * 60 * 60 * 1000

/**
 * Avisa a Nico por WhatsApp (no por correo, que es lo que podría estar roto)
 * cuando un correo al dueño rebotó / fue spam / falló, o lleva más de 30 min
 * "enviado" sin ningún evento de entrega de Resend.
 *
 * Una sola alerta por incidente: mientras no llegue un correo al dueño que sí
 * se entregó después de la última alerta, el incidente sigue abierto y los
 * correos nuevos con problema solo se marcan como ya alertados.
 *
 * Sin RESEND_WEBHOOK_SECRET no hay eventos de entrega, así que no se puede
 * juzgar el silencio y no se hace nada.
 */
async function alertarCorreosNoEntregados(admin: SupabaseClient): Promise<number> {
  if (!process.env.RESEND_WEBHOOK_SECRET) return 0

  const now = Date.now()
  const iso = (ms: number) => new Date(ms).toISOString()
  const { data, error } = await admin
    .from('notifications')
    .select('id, status, recipient, delivery_status, delivery_error, sent_at')
    .eq('channel', 'email')
    .neq('event', 'confirmacion_cliente')
    .is('delivery_alerted_at', null)
    .gte('created_at', iso(now - ALERT_LOOKBACK_MS))
    .limit(100)
  if (error) {
    console.error('[cron/reintentar-avisos] no pude leer la entrega de correos', error)
    return 0
  }

  const bad = (data ?? [])
    .map(r => ({ r, reason: alertReason(r, now) }))
    .filter(x => x.reason !== null)
  if (bad.length === 0) return 0

  const ids = bad.map(x => x.r.id as string)
  const markAlerted = () => admin.from('notifications').update({ delivery_alerted_at: iso(now) }).in('id', ids)

  const [{ data: lastAlert }, { data: lastOk }] = await Promise.all([
    admin.from('notifications').select('delivery_alerted_at')
      .eq('channel', 'email').neq('event', 'confirmacion_cliente').not('delivery_alerted_at', 'is', null)
      .order('delivery_alerted_at', { ascending: false }).limit(1).maybeSingle(),
    admin.from('notifications').select('delivered_at')
      .eq('channel', 'email').neq('event', 'confirmacion_cliente').eq('delivery_status', 'delivered')
      .order('delivered_at', { ascending: false }).limit(1).maybeSingle(),
  ])
  const alertedAt   = lastAlert?.delivery_alerted_at ? new Date(lastAlert.delivery_alerted_at as string).getTime() : null
  const deliveredAt = lastOk?.delivered_at ? new Date(lastOk.delivered_at as string).getTime() : null
  if (alertedAt !== null && (deliveredAt === null || deliveredAt < alertedAt)) {
    console.warn(`[cron/reintentar-avisos] incidente de correos ya avisado; ${bad.length} correo(s) más con problema, sin nueva alerta.`)
    await markAlerted()
    return 0
  }

  const motivos = [...new Set(bad.map(({ r, reason }) =>
    reason === 'silent'
      ? 'Resend aceptó el correo pero no confirma entrega tras 30 minutos'
      : `${r.delivery_status ?? 'fallido'}${r.delivery_error ? `: ${r.delivery_error}` : ''}`))]
  const sent = await notifyCorreoNoEntregado(bad.length, motivos.slice(0, 2).join(' | '))
  if (!sent) return 0

  await markAlerted()
  console.error(`[cron/reintentar-avisos] ALERTA: ${bad.length} correo(s) al dueño no entregados (${motivos.join(' | ')}).`)
  return bad.length
}
