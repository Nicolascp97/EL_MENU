/**
 * checkoutContact.ts — Valida y normaliza teléfono y correo del checkout.
 * Lo comparten las dos rutas (Webpay y transferencia) para que rechacen
 * exactamente lo mismo y guarden siempre el mismo formato.
 */

import { normalizeChilePhone } from './phone'
import { normalizeEmail } from './emailAddress'

export type ContactResult =
  | { ok: true;  phone: string; email: string }
  | { ok: false; error: string }

export function validateContact(input: { phone?: unknown; email?: unknown }): ContactResult {
  const phone = normalizeChilePhone(typeof input.phone === 'string' ? input.phone : '')
  if (!phone) {
    return {
      ok: false,
      error: 'El teléfono no es válido. Escribe los 9 dígitos de tu número, por ejemplo 9 1234 5678.',
    }
  }
  const email = normalizeEmail(typeof input.email === 'string' ? input.email : '')
  if (!email) {
    return { ok: false, error: 'El correo no es válido. Lo necesitamos para enviarte la confirmación del pedido.' }
  }
  return { ok: true, phone: phone.e164, email }
}
