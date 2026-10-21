/**
 * emailAddress.ts — Validación del correo del cliente. Módulo puro, lo usan el
 * checkout (cliente) y las rutas de checkout (servidor).
 */

/** Largo máximo de una dirección de correo (RFC 5321). */
export const MAX_EMAIL_LENGTH = 254

// Simple a propósito: algo@dominio.tld, sin espacios. La verificación real es
// que el correo llegue.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Devuelve el correo en minúsculas y sin espacios, o null si no es válido. */
export function normalizeEmail(input: string | null | undefined): string | null {
  const email = String(input ?? '').trim().toLowerCase()
  if (!email || email.length > MAX_EMAIL_LENGTH) return null
  return EMAIL_RE.test(email) ? email : null
}
