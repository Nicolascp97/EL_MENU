import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { attemptDelivery, MAX_ATTEMPTS, type NotificationRow } from '@/lib/notify'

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
  return NextResponse.json({ ok: true, retried: rows.length, sent })
}
