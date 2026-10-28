/**
 * whatsapp.ts — Envío de mensajes de WhatsApp vía YCloud (sin n8n).
 *
 * Dos tipos de mensaje:
 *   - Plantilla aprobada por Meta: llega siempre, pero sus variables NO pueden
 *     llevar saltos de línea (por eso ahí no cabe una lista de productos).
 *   - Texto libre: admite cualquier formato y es gratis, pero solo llega si el
 *     destinatario le escribió (o tocó un botón) al número emisor en las
 *     últimas 24 h. Ver `whatsapp_contacts` y /api/webhook/ycloud.
 *
 * Plantillas (WABA 1924387368966214, idioma "es", categoría UTILITY):
 *   - pedido_web_resumen        → 8 variables + botón "Ver productos" (payload)
 *   - alerta_stock_bajo         → 1 variable (lista de productos)
 *   - registro_mayorista_nuevo  → 3 variables (nombre, correo, teléfono)
 *   - comprobante_recibido      → 3 variables (nº de pedido, cliente, total)
 *   - alerta_correo_no_entregado → 2 variables (cuántos correos, motivo) + botón URL;
 *                                  va a ALERT_WHATSAPP_TO, no al dueño
 *
 * Ojo: Meta re-categoriza como MARKETING (más cara y con topes de entrega) las
 * plantillas que suenan genéricas ("hay una novedad..."). Por eso cada aviso
 * tiene su propia plantilla con texto claramente transaccional.
 *
 * Variables de entorno:
 *   YCLOUD_API_KEY   → API key de YCloud (header X-API-Key)
 *   YCLOUD_FROM      → número emisor registrado en YCloud (+56978025768)
 */

const API_URL    = 'https://api.ycloud.com/v2/whatsapp/messages/sendDirectly'
const TIMEOUT_MS = 10_000

/** Meta rechaza el envío si el cuerpo ya hidratado supera este largo. */
export const MAX_BODY_CHARS = 1024
/** Tope de WhatsApp para un mensaje de texto libre. */
export const MAX_TEXT_CHARS = 4096

/**
 * Texto fijo de cada plantilla, idéntico al aprobado en Meta. Se usa solo para
 * calcular cuánto espacio queda para las variables antes de enviar; si se
 * edita la plantilla en YCloud, hay que actualizarlo aquí.
 */
export const TEMPLATES = {
  pedido_web_resumen:
    '🛒 *Nuevo pedido #{{1}}* en la tienda web.\n\n👤 Cliente: {{2}}\n📞 Teléfono: {{3}}\n📍 Entrega: {{4}}\n💳 Pago: {{5}}\n📝 Nota: {{6}}\n\n📦 Productos: {{7}}\n💰 *Total: ${{8}}*\n\nToca *Ver productos* y te envío la lista ordenada por aquí.',
  alerta_stock_bajo:
    'Alerta de inventario de tu tienda El Menú: tras el último pedido, estos productos quedaron con stock bajo: {{1}}.\n\nActualiza el stock desde el panel de administración para no quedar sin unidades.',
  comprobante_recibido:
    'Recibiste un comprobante de transferencia para el pedido #{{1}} de tu tienda El Menú.\n\nCliente: {{2}}\nMonto del pedido: ${{3}}\n\nRevisa el comprobante en el panel de administración, confirma el pago y prepara el despacho.',
  alerta_correo_no_entregado:
    'Aviso del sistema de pedidos de tu tienda El Menú: {{1}} correo(s) de aviso de pedidos no pudieron entregarse al correo del negocio. Motivo informado: {{2}}.\n\nRevisa el estado de los correos en el panel de administración.',
  registro_mayorista_nuevo:
    'Se registró una nueva cuenta mayorista en tu tienda El Menú.\n\nNombre: {{1}}\nCorreo: {{2}}\nTeléfono: {{3}}\n\nPuedes revisar y gestionar la cuenta desde el panel de administración.',
} as const

export type TemplateName = keyof typeof TEMPLATES

/** Largo del texto fijo de la plantilla, sin las variables. */
export function templateFixedLength(name: TemplateName): number {
  return TEMPLATES[name].replace(/\{\{\d+\}\}/g, '').length
}

/**
 * Meta no acepta variables con saltos de línea, tabs ni más de 4 espacios
 * seguidos, y tampoco variables vacías.
 */
export function cleanParam(value: string | null | undefined): string {
  const v = String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
  return v || '—'
}

/** Recorta a `max` caracteres agregando "…" si sobra texto. */
export function truncate(value: string, max: number): string {
  if (value.length <= max) return value
  return value.slice(0, Math.max(0, max - 1)).trimEnd() + '…'
}

/** YCloud exige formato E.164 con "+". */
export function toE164(phone: string): string {
  return `+${phone.replace(/[^\d]/g, '')}`
}

export type WhatsAppResult =
  | { ok: true;  id: string | null }
  | { ok: false; error: string; retryable: boolean }

async function send(to: string, message: Record<string, unknown>): Promise<WhatsAppResult> {
  const apiKey = process.env.YCLOUD_API_KEY
  const from   = process.env.YCLOUD_FROM
  if (!apiKey || !from) {
    return { ok: false, error: 'YCloud no configurado (falta YCLOUD_API_KEY o YCLOUD_FROM)', retryable: false }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(API_URL, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
      body:    JSON.stringify({ from, to, ...message }),
      signal:  controller.signal,
    })

    const text = await res.text().catch(() => '')
    let json: { id?: string; status?: string; errorCode?: string; errorMessage?: string; error?: { message?: string } } = {}
    try { json = JSON.parse(text) } catch { /* respuesta no JSON */ }

    if (!res.ok) {
      // 4xx = problema de configuración/plantilla (no se arregla reintentando),
      // salvo 429 (rate limit). 5xx = YCloud con problemas, se reintenta.
      const retryable = res.status === 429 || res.status >= 500
      return {
        ok: false,
        error: `YCloud ${res.status}: ${json.error?.message ?? text.slice(0, 300)}`,
        retryable,
      }
    }
    if (json.status === 'failed') {
      return {
        ok: false,
        error: `WhatsApp rechazó el mensaje: ${json.errorCode ?? ''} ${json.errorMessage ?? ''}`.trim(),
        retryable: false,
      }
    }
    return { ok: true, id: json.id ?? null }
  } catch (err) {
    const reason = err instanceof Error && err.name === 'AbortError'
      ? `timeout tras ${TIMEOUT_MS}ms`
      : (err instanceof Error ? err.message : String(err))
    return { ok: false, error: `Error de red con YCloud: ${reason}`, retryable: true }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Envía una plantilla. `buttonPayload` es lo que vuelve en el webhook cuando el
 * destinatario toca el primer botón de respuesta rápida (ej: "ver_pedido:<uuid>").
 */
export function sendWhatsAppTemplate(
  to: string,
  template: TemplateName,
  params: string[],
  buttonPayload?: string,
): Promise<WhatsAppResult> {
  const components: Record<string, unknown>[] = [{
    type:       'body',
    parameters: params.map(p => ({ type: 'text', text: cleanParam(p) })),
  }]
  if (buttonPayload) {
    components.push({
      type:       'button',
      sub_type:   'quick_reply',
      index:      '0',
      parameters: [{ type: 'payload', payload: buttonPayload }],
    })
  }
  return send(to, {
    type:     'template',
    template: { name: template, language: { code: 'es' }, components },
  })
}

/** Texto libre: solo llega dentro de la ventana de 24 h. */
export function sendWhatsAppText(to: string, body: string): Promise<WhatsAppResult> {
  return send(to, { type: 'text', text: { body: truncate(body, MAX_TEXT_CHARS), preview_url: false } })
}
