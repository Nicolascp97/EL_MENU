import { NextRequest, NextResponse, after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { checkOrigin } from '@/lib/csrf'
import { detectFileType } from '@/lib/fileType'
import { notifyComprobante, type OrderRow } from '@/lib/notify'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Vercel rechaza cuerpos de más de 4,5 MB antes de que la ruta corra, así que
// ese es el techo real. La página comprime las fotos grandes antes de subirlas.
const MAX_BYTES = 4 * 1024 * 1024

// Rate limiting: máx 10 subidas/hora/IP (alcanza para equivocarse de archivo).
const rateMap = new Map<string, { count: number; resetAt: number }>()

function checkRateLimit(ip: string): boolean {
  const now = Date.now()
  const entry = rateMap.get(ip)
  if (!entry || now > entry.resetAt) {
    rateMap.set(ip, { count: 1, resetAt: now + 3_600_000 })
    return true
  }
  if (entry.count >= 10) return false
  entry.count++
  return true
}

// El aviso a Celso corre en `after()` (WhatsApp + correo, timeout 10s y un
// reintento inmediato). El default de Vercel no alcanza si el proveedor está lento.
export const maxDuration = 30

export async function POST(req: NextRequest) {
  const csrfError = checkOrigin(req)
  if (csrfError) return csrfError

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  if (process.env.NODE_ENV !== 'development' && !checkRateLimit(ip)) {
    return NextResponse.json({
      error: 'Has subido demasiados archivos. Intenta más tarde o envíanos el comprobante por WhatsApp.',
    }, { status: 429 })
  }

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 })
  }

  const orderId = form.get('orderId')
  const file    = form.get('file')
  if (typeof orderId !== 'string' || !UUID_RE.test(orderId)) {
    return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })
  }
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'Selecciona el archivo del comprobante.' }, { status: 400 })
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'El archivo pesa más de 4 MB. Sube una captura o foto más liviana.' }, { status: 413 })
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  // El tipo se verifica con los bytes del archivo, no con su nombre ni su Content-Type.
  const type = detectFileType(bytes)
  if (!type) {
    return NextResponse.json({ error: 'Formato no permitido. Sube una foto (JPG, PNG, WebP) o un PDF.' }, { status: 415 })
  }

  const admin = createAdminClient()

  const { data: order } = await admin
    .from('orders')
    .select('id, payment_method, payment_status, comprobante_path')
    .eq('id', orderId)
    .maybeSingle()
  if (!order) {
    return NextResponse.json({ error: 'No encontramos ese pedido.' }, { status: 404 })
  }
  if (order.payment_method !== 'transfer') {
    return NextResponse.json({ error: 'Este pedido no es por transferencia.' }, { status: 400 })
  }
  if (order.payment_status !== 'pendiente') {
    return NextResponse.json({ error: 'Este pedido ya no está pendiente de pago.' }, { status: 409 })
  }

  const path = `${orderId}/${Date.now()}.${type.ext}`
  const { error: upErr } = await admin.storage
    .from('comprobantes')
    .upload(path, bytes, { contentType: type.mime, upsert: false })
  if (upErr) {
    console.error('[comprobante] no pude subir el archivo', upErr)
    return NextResponse.json({ error: 'No pudimos guardar el comprobante. Intenta de nuevo.' }, { status: 500 })
  }

  const { data: updated, error: dbErr } = await admin
    .from('orders')
    .update({ comprobante_path: path, comprobante_at: new Date().toISOString() })
    .eq('id', orderId)
    .eq('payment_status', 'pendiente')
    .select('id, total, phone, commune, address, name, notes, customer_type, customer_email, items')
    .maybeSingle()
  if (dbErr || !updated) {
    console.error('[comprobante] no pude registrar el comprobante en el pedido', dbErr)
    await admin.storage.from('comprobantes').remove([path])
    return NextResponse.json({ error: 'No pudimos registrar el comprobante. Intenta de nuevo.' }, { status: 500 })
  }

  // Si el cliente reemplaza el comprobante, el anterior ya no sirve.
  if (order.comprobante_path) {
    await admin.storage.from('comprobantes').remove([order.comprobante_path])
  }

  // Aviso a Celso dentro de `after()`: en Vercel la función se congela apenas
  // responde, así que un envío suelto se quedaría a medio camino.
  after(async () => {
    await notifyComprobante(updated as OrderRow)
  })

  return NextResponse.json({ ok: true })
}
