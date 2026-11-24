/**
 * subscription-cobrador.ts — Traduce la respuesta del cobrador central de Nexo
 * (nexo-cobros, GET /api/estado) al SubscriptionInfo que ya entiende el aviso del panel.
 *
 * Función PURA y sin imports de runtime a propósito: se prueba con `npm test` (node:test)
 * sin levantar Next ni Supabase.
 */

import type { SubscriptionInfo } from './subscription'

/** Forma de GET {NEXO_COBROS_URL}/api/estado (ver nexo-cobros/src/index.ts → EstadoApi). */
export interface EstadoCobrador {
  estado: 'al_dia' | 'gracia' | 'atrasado' | 'en_revision'
  diasHastaVencimiento: number | null
  mesesAdeudados: number
  montoAdeudado: number
  montoMes: number
  proximoVencimiento: string | null
  montoProximo: number
  pagoAutomatico: boolean
  payUrl: string
}

const ESTADOS = {
  al_dia: 'active',
  gracia: 'grace',
  atrasado: 'overdue',
  en_revision: 'review',
} as const

/** El aviso de un vencimiento próximo aparece desde el día 25 del mes anterior a ese vencimiento. */
const DIA_INICIO_AVISO = 25

function inicioAviso(vencimiento: string): string {
  const [y, m] = vencimiento.split('-').map(Number)
  const ant = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 }
  return `${ant.y}-${String(ant.m).padStart(2, '0')}-${DIA_INICIO_AVISO}`
}

function sumarDias(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * `hoy` = 'YYYY-MM-DD' en Chile. Devuelve null si la respuesta no sirve o si no hay nada
 * que mostrar (sin deuda y sin próximo vencimiento): en ese caso el panel no muestra aviso.
 */
export function mapEstadoCobrador(api: EstadoCobrador | null | undefined, hoy: string): SubscriptionInfo | null {
  if (!api || typeof api.payUrl !== 'string' || !api.payUrl.startsWith('http')) return null
  const state = ESTADOS[api.estado as keyof typeof ESTADOS]
  if (!state) return null
  if (api.diasHastaVencimiento === null && state !== 'review') return null

  const daysUntilDue = api.diasHastaVencimiento ?? 0
  const nextDueDate = sumarDias(hoy, daysUntilDue) // vencimiento de la cuota impaga más antigua
  // Al día: no se muestra nada hasta el día 25 del mes anterior al vencimiento.
  if (state === 'active' && hoy < inicioAviso(nextDueDate)) return null
  return {
    nextDueDate,
    amountClp:    api.montoMes > 0 ? api.montoMes : api.montoProximo,
    state,
    daysUntilDue,
    monthsOwed:   api.mesesAdeudados,
    amountOwed:   api.montoAdeudado,
    payLink:      api.payUrl,
    autoPay:      api.pagoAutomatico,
  }
}
