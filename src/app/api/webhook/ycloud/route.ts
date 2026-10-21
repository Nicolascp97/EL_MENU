import { NextResponse, after } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { toE164 } from '@/lib/whatsapp'
import {
  isOwnerPhone, recordInbound, notifyDetallePedido, handleDeliveryFailure,
  type OrderRow,
} from '@/lib/notify'

/**
 * POST /api/webhook/ycloud — Eventos de WhatsApp que manda YCloud.
 *
 *  - whatsapp.inbound_message.received (del dueño):
 *      · cualquier mensaje → abre su ventana de 24 h (whatsapp_contacts)
 *      · botón "Ver productos" (payload "ver_pedido:<uuid>") → le manda la
 *        lista completa y ordenada de ese pedido
 *  - whatsapp.message.updated con status "failed" → marca el aviso como
 *    fallido y, si era texto libre con plantilla de respaldo, manda la plantilla
 *
 * Los mensajes de clientes al número emisor se ignoran por ahora.
 *
 * Variables de entorno:
 *   YCLOUD_WEBHOOK_SECRET → secreto del endpoint en YCloud (whsec_...)
 */

export const maxDuration = 30

/** Se rechazan firmas con más de 5 min de antigüedad (evita reenvíos viejos). */
const SIGNATURE_TOLERANCE_S = 300
/** Si YCloud repite el evento del botón, no se manda la lista dos veces. */
const DEDUP_MS = 60_000

type InboundMessage = {
  id?:     string
  from?:   string
  type?:   string
  button?: { payload?: string; text?: string }
  text?:   { body?: string }
}

type YCloudEvent = {
  id?:                     string
  type?:                   string
  whatsappInboundMessage?: InboundMessage
  whatsappMessage?:        { id?: string; status?: string; errorCode?: string; errorMessage?: string }
}

/** Header "YCloud-Signature: t=<unix>,s=<hex>", firma HMAC-SHA256 de "<t>.<body>". */
function verifySignature(raw: string, header: string | null, secret: string): boolean {
  if (!header) return false
  const parts = Object.fromEntries(
    header.split(',').map(p => {
      const i = p.indexOf('=')
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()]
    }),
  )
  const t = parts.t
  const s = parts.s
  if (!t || !s) return false
  if (Math.abs(Date.now() / 1000 - Number(t)) > SIGNATURE_TOLERANCE_S) return false

  const expected = createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')
  try {
    const a = Buffer.from(s, 'hex')
    const b = Buffer.from(expected, 'hex')
    return a.length === b.length && timingSafeEqual(a, b)
  } catch {
    return false
  }
}

export async function POST(req: Request) {
  const secret = process.env.YCLOUD_WEBHOOK_SECRET
  if (!secret) {
    console.error('[webhook/ycloud] YCLOUD_WEBHOOK_SECRET no está configurado')
    return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 })
  }

  const raw = await req.text()
  if (!verifySignature(raw, req.headers.get('ycloud-signature'), secret)) {
    console.warn('[webhook/ycloud] firma inválida, evento descartado')
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let event: YCloudEvent
  try {
    event = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }

  console.log(`[webhook/ycloud] evento ${event.type} (${event.id})`)

  // YCloud espera un 2xx rápido; el trabajo sigue en `after()`.
  after(async () => {
    try {
      if (event.type === 'whatsapp.inbound_message.received' && event.whatsappInboundMessage) {
        await handleInbound(event.whatsappInboundMessage)
      } else if (event.type === 'whatsapp.message.updated' && event.whatsappMessage?.status === 'failed') {
        const m = event.whatsappMessage
        if (m.id) await handleDeliveryFailure(m.id, `${m.errorCode ?? ''} ${m.errorMessage ?? ''}`.trim())
      }
    } catch (err) {
      console.error(`[webhook/ycloud] error procesando evento ${event.type} (${event.id})`, err)
    }
  })

  return NextResponse.json({ ok: true })
}

async function handleInbound(msg: InboundMessage): Promise<void> {
  if (!msg.from || !isOwnerPhone(msg.from)) return
  const phone = toE164(msg.from)

  await recordInbound(phone)

  if (msg.type !== 'button') return
  const orderId = msg.button?.payload?.startsWith('ver_pedido:')
    ? msg.button.payload.slice('ver_pedido:'.length)
    : await lastNotifiedOrder(phone)
  if (!orderId) return

  const admin = createAdminClient()
  const { data: recent } = await admin
    .from('notifications')
    .select('id')
    .eq('event', 'detalle_pedido')
    .eq('order_id', orderId)
    .eq('recipient', phone)
    .gte('created_at', new Date(Date.now() - DEDUP_MS).toISOString())
    .limit(1)
  if (recent?.length) return

  const { data: order } = await admin
    .from('orders')
    .select('id, total, phone, commune, address, name, notes, customer_type, items, payment_method')
    .eq('id', orderId)
    .maybeSingle()
  if (!order) {
    console.warn(`[webhook/ycloud] "Ver productos" de un pedido que no existe: ${orderId}`)
    return
  }

  await notifyDetallePedido(phone, order as OrderRow, order.payment_method === 'webpay' ? 'webpay' : 'transfer')
}

/** Por si el botón llega sin payload: el último pedido avisado a ese número. */
async function lastNotifiedOrder(phone: string): Promise<string | null> {
  const { data } = await createAdminClient()
    .from('notifications')
    .select('order_id')
    .eq('recipient', phone)
    .in('event', ['pedido_webpay', 'pedido_transferencia'])
    .not('order_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return (data?.order_id as string | undefined) ?? null
}
