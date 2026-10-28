import { createClient } from '@/lib/supabase/server'
import OrdersRealtimeClient from '@/components/admin/OrdersRealtimeClient'
import { ownerEmailState, type OwnerEmailState } from '@/lib/resendWebhook'
import type { Order } from '@/types/database'

export const dynamic = 'force-dynamic'

async function getOrders(): Promise<Order[]> {
  const supabase = await createClient()
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayISO = today.toISOString()

  const [{ data: active }, { data: todayDone }] = await Promise.all([
    supabase
      .from('orders').select('*')
      .not('status', 'eq', 'entregado').not('status', 'eq', 'cancelado')
      .order('created_at', { ascending: false }).limit(50),
    supabase
      .from('orders').select('*')
      .gte('created_at', todayISO)
      .in('status', ['entregado', 'cancelado'])
      .order('created_at', { ascending: false }),
  ])

  return [
    ...(active as Order[] ?? []),
    ...(todayDone as Order[] ?? []),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
}

/**
 * Estado del correo de aviso al dueño de cada pedido (tabla `notifications`,
 * que el admin puede leer). Si la consulta falla el panel sigue funcionando,
 * solo que sin esa línea.
 */
async function getEmailStates(orderIds: string[]): Promise<Record<string, OwnerEmailState>> {
  if (orderIds.length === 0) return {}
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('notifications')
    .select('order_id, status, delivery_status, delivery_error')
    .eq('channel', 'email')
    .neq('event', 'confirmacion_cliente')
    .in('order_id', orderIds)
  if (error || !data) {
    if (error) console.error('[admin] no pude leer el estado de los correos', error)
    return {}
  }

  const byOrder = new Map<string, typeof data>()
  for (const r of data) {
    const list = byOrder.get(r.order_id as string) ?? []
    list.push(r)
    byOrder.set(r.order_id as string, list)
  }
  const states: Record<string, OwnerEmailState> = {}
  for (const [id, rows] of byOrder) {
    const s = ownerEmailState(rows)
    if (s) states[id] = s
  }
  return states
}

export default async function AdminOrdersPage() {
  const orders = await getOrders()
  const emailStates = await getEmailStates(orders.map(o => o.id))
  return <OrdersRealtimeClient initialOrders={orders} emailStates={emailStates} />
}
