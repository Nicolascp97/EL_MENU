/**
 * phone.ts — Normalización de teléfonos chilenos. Módulo puro (sin imports),
 * lo usan el checkout (cliente) y las rutas de checkout (servidor).
 *
 * El checkout antepone "+56" al campo y muchos clientes lo vuelven a escribir,
 * así que llegaban cosas como "+56+56998223045". Aquí se quitan los prefijos 56
 * repetidos y se deja siempre E.164: "+569XXXXXXXX".
 */

export type ChilePhone = {
  /** "+56" + 9 dígitos. */
  e164: string
  /** Celular (empieza con 9). Un fijo es válido pero no recibe WhatsApp. */
  isMobile: boolean
}

/** Devuelve el teléfono normalizado, o null si no son exactamente 9 dígitos. */
export function normalizeChilePhone(input: string | null | undefined): ChilePhone | null {
  let digits = String(input ?? '').replace(/\D/g, '')

  // Ningún número nacional chileno parte con 56, así que un "56" inicial en un
  // número de más de 9 dígitos es siempre el código de país (a veces repetido).
  while (digits.length > 9 && digits.startsWith('56')) digits = digits.slice(2)

  if (digits.length !== 9) return null
  return { e164: `+56${digits}`, isMobile: digits.startsWith('9') }
}
