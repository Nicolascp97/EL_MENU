import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Lleva al admin al comprobante de transferencia de un pedido: redirige a una
 * URL firmada que vence en 60 s (el bucket `comprobantes` es privado).
 */
export async function GET(req: NextRequest) {
  const orderId = req.nextUrl.searchParams.get('orderId') ?? ''
  if (!UUID_RE.test(orderId)) {
    return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 })
  }

  const sb = await createClient()
  const { data: { user } } = await sb.auth.getUser()
  if (!user) {
    // Quien llega desde el correo sin sesión iniciada va al login y vuelve aquí.
    const next = encodeURIComponent(`/api/admin/comprobante?orderId=${orderId}`)
    return NextResponse.redirect(new URL(`/login?next=${next}`, req.url))
  }

  const { data: profile } = await sb.from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const admin = createAdminClient()
  const { data: order } = await admin
    .from('orders')
    .select('comprobante_path')
    .eq('id', orderId)
    .maybeSingle()
  if (!order?.comprobante_path) {
    return NextResponse.json({ error: 'Este pedido no tiene comprobante.' }, { status: 404 })
  }

  const { data, error } = await admin.storage
    .from('comprobantes')
    .createSignedUrl(order.comprobante_path, 60)
  if (error || !data?.signedUrl) {
    console.error('[comprobante] no pude firmar la URL', error)
    return NextResponse.json({ error: 'No pude abrir el comprobante.' }, { status: 500 })
  }

  return NextResponse.redirect(data.signedUrl)
}
