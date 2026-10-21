/**
 * email.ts — Envío de correos transaccionales vía Resend (API HTTP, sin SDK).
 *
 * El correo lleva el detalle COMPLETO del pedido (todos los productos, la nota
 * entera), que no cabe en la plantilla de WhatsApp (tope de 1024 caracteres).
 *
 * Variables de entorno:
 *   RESEND_API_KEY     → API key de Resend
 *   NOTIFY_EMAIL_FROM  → remitente con dominio verificado en Resend,
 *                        ej: "El Menú <avisos@el-menu.cl>"
 */

const API_URL    = 'https://api.resend.com/emails'
const TIMEOUT_MS = 10_000

export type EmailMessage = {
  to:       string
  subject:  string
  html:     string
  text:     string
  /** Adónde van las respuestas del destinatario (ej: el cliente le responde a Celso). */
  replyTo?: string
}

export type EmailResult =
  | { ok: true;  id: string | null }
  | { ok: false; error: string; retryable: boolean }

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_EMAIL_FROM)
}

export async function sendEmail(msg: EmailMessage): Promise<EmailResult> {
  const apiKey = process.env.RESEND_API_KEY
  const from   = process.env.NOTIFY_EMAIL_FROM
  if (!apiKey || !from) {
    return { ok: false, error: 'Correo no configurado (falta RESEND_API_KEY o NOTIFY_EMAIL_FROM)', retryable: false }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(API_URL, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body:    JSON.stringify({
        from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text,
        ...(msg.replyTo ? { reply_to: msg.replyTo } : {}),
      }),
      signal:  controller.signal,
    })
    const text = await res.text().catch(() => '')
    if (!res.ok) {
      return {
        ok: false,
        error: `Resend ${res.status}: ${text.slice(0, 300)}`,
        retryable: res.status === 429 || res.status >= 500,
      }
    }
    let id: string | null = null
    try { id = (JSON.parse(text) as { id?: string }).id ?? null } catch { /* sin id */ }
    return { ok: true, id }
  } catch (err) {
    const reason = err instanceof Error && err.name === 'AbortError'
      ? `timeout tras ${TIMEOUT_MS}ms`
      : (err instanceof Error ? err.message : String(err))
    return { ok: false, error: `Error de red con Resend: ${reason}`, retryable: true }
  } finally {
    clearTimeout(timer)
  }
}

/** Escapa texto del cliente antes de meterlo en el HTML del correo. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
