import assert from 'node:assert/strict'
import test from 'node:test'
import { createHmac } from 'node:crypto'
import {
  verifySvixSignature, parseResendEvent, shouldAdvance, isFailureStatus,
  alertReason, ownerEmailState, SILENT_AFTER_MS, SILENT_LOOKBACK_MS,
} from '../src/lib/resendWebhook.ts'

const SECRET_B64 = Buffer.from('clave-de-prueba-de-32-bytes-xxxxx').toString('base64')
const SECRET = `whsec_${SECRET_B64}`
const NOW = 1_800_000_000_000
const BODY = JSON.stringify({ type: 'email.delivered', data: { email_id: 'abc' } })

function sign(id: string, ts: string, body: string, secretB64 = SECRET_B64): string {
  const sig = createHmac('sha256', Buffer.from(secretB64, 'base64')).update(`${id}.${ts}.${body}`).digest('base64')
  return `v1,${sig}`
}

const base = () => {
  const ts = String(NOW / 1000)
  return { id: 'msg_1', timestamp: ts, signature: sign('msg_1', ts, BODY), body: BODY, secret: SECRET, nowMs: NOW }
}

test('firma válida', () => {
  assert.equal(verifySvixSignature(base()), true)
})

test('firma inválida: cuerpo alterado, secreto distinto o basura', () => {
  assert.equal(verifySvixSignature({ ...base(), body: BODY + ' ' }), false)
  const other = Buffer.from('otro-secreto-completamente-distinto').toString('base64')
  assert.equal(verifySvixSignature({ ...base(), secret: `whsec_${other}` }), false)
  assert.equal(verifySvixSignature({ ...base(), signature: 'v1,AAAA' }), false)
  assert.equal(verifySvixSignature({ ...base(), signature: 'basura' }), false)
  assert.equal(verifySvixSignature({ ...base(), signature: 'v2,' + base().signature.slice(3) }), false)
})

test('faltan cabeceras o secreto → rechaza', () => {
  assert.equal(verifySvixSignature({ ...base(), id: null }), false)
  assert.equal(verifySvixSignature({ ...base(), timestamp: null }), false)
  assert.equal(verifySvixSignature({ ...base(), signature: null }), false)
  assert.equal(verifySvixSignature({ ...base(), secret: '' }), false)
  assert.equal(verifySvixSignature({ ...base(), timestamp: 'no-es-numero' }), false)
})

test('timestamp viejo o del futuro (> 5 min) se rechaza, aunque la firma sea correcta', () => {
  const old = String(NOW / 1000 - 301)
  assert.equal(verifySvixSignature({ ...base(), timestamp: old, signature: sign('msg_1', old, BODY) }), false)
  const future = String(NOW / 1000 + 301)
  assert.equal(verifySvixSignature({ ...base(), timestamp: future, signature: sign('msg_1', future, BODY) }), false)
  const edge = String(NOW / 1000 - 299)
  assert.equal(verifySvixSignature({ ...base(), timestamp: edge, signature: sign('msg_1', edge, BODY) }), true)
})

test('varias firmas v1 en la cabecera: basta con que una coincida', () => {
  const good = base().signature
  assert.equal(verifySvixSignature({ ...base(), signature: `v1,AAAAAAAA ${good}` }), true)
  assert.equal(verifySvixSignature({ ...base(), signature: `${good} v1,BBBBBBBB` }), true)
  assert.equal(verifySvixSignature({ ...base(), signature: 'v1,AAAAAAAA v1,BBBBBBBB' }), false)
})

test('el secreto también funciona sin el prefijo whsec_', () => {
  assert.equal(verifySvixSignature({ ...base(), secret: SECRET_B64 }), true)
})

test('mapea los eventos de entrega', () => {
  const ev = (type: string, data: object = {}) => parseResendEvent({ type, data: { email_id: 'id1', ...data } })
  assert.deepEqual(ev('email.delivered'), { emailId: 'id1', status: 'delivered', error: null })
  assert.equal(ev('email.delivery_delayed')?.status, 'delayed')
  assert.equal(ev('email.complained')?.status, 'complained')
  assert.equal(ev('email.failed', { failed: { reason: 'quota' } })?.error, 'quota')
  const b = ev('email.bounced', { bounce: { type: 'Permanent', subType: 'General', message: 'The recipient does not exist' } })
  assert.equal(b?.status, 'bounced')
  assert.equal(b?.error, 'Permanent/General: The recipient does not exist')
})

test('eventos desconocidos o no de entrega se ignoran sin fallar', () => {
  assert.equal(parseResendEvent({ type: 'email.opened', data: { email_id: 'x' } }), null)
  assert.equal(parseResendEvent({ type: 'email.sent', data: { email_id: 'x' } }), null)
  assert.equal(parseResendEvent({ type: 'algo.nuevo', data: {} }), null)
  assert.equal(parseResendEvent({ type: 'email.delivered', data: {} }), null)
  assert.equal(parseResendEvent({ type: 'email.delivered' }), null)
  assert.equal(parseResendEvent(null), null)
  assert.equal(parseResendEvent('texto'), null)
  assert.equal(parseResendEvent({}), null)
})

test('un estado final no retrocede', () => {
  assert.equal(shouldAdvance(null, 'delayed'), true)
  assert.equal(shouldAdvance('delayed', 'delivered'), true)
  assert.equal(shouldAdvance('delayed', 'bounced'), true)
  assert.equal(shouldAdvance('delivered', 'delayed'), false)
  assert.equal(shouldAdvance('bounced', 'delayed'), false)
  assert.equal(shouldAdvance('complained', 'delayed'), false)
  assert.equal(shouldAdvance('bounced', 'delivered'), false)
  assert.equal(shouldAdvance('complained', 'delivered'), false)
  // evento repetido: no cambia nada
  assert.equal(shouldAdvance('delivered', 'delivered'), false)
  assert.equal(shouldAdvance('bounced', 'bounced'), false)
  // un reporte de spam llega DESPUÉS de la entrega y sí debe registrarse
  assert.equal(shouldAdvance('delivered', 'complained'), true)
  // un valor basura en la base no bloquea el avance
  assert.equal(shouldAdvance('???', 'delivered'), true)
})

test('isFailureStatus', () => {
  assert.equal(isFailureStatus('bounced'), true)
  assert.equal(isFailureStatus('complained'), true)
  assert.equal(isFailureStatus('failed'), true)
  assert.equal(isFailureStatus('delivered'), false)
  assert.equal(isFailureStatus('delayed'), false)
  assert.equal(isFailureStatus(null), false)
})

test('alertReason: problema, silencio y casos sin alerta', () => {
  const min = 60_000
  const sentAgo = (m: number) => new Date(NOW - m * min).toISOString()
  assert.equal(alertReason({ status: 'fallido', delivery_status: 'bounced', sent_at: sentAgo(1) }, NOW), 'problem')
  assert.equal(alertReason({ status: 'enviado', delivery_status: null, sent_at: sentAgo(31) }, NOW), 'silent')
  assert.equal(alertReason({ status: 'enviado', delivery_status: null, sent_at: sentAgo(10) }, NOW), null)
  assert.equal(alertReason({ status: 'enviado', delivery_status: 'delivered', sent_at: sentAgo(90) }, NOW), null)
  assert.equal(alertReason({ status: 'enviado', delivery_status: 'delayed', sent_at: sentAgo(90) }, NOW), null)
  // correos de hace días (los 50 viejos) no disparan alerta de silencio
  assert.equal(alertReason({ status: 'enviado', delivery_status: null, sent_at: sentAgo(8 * 24 * 60) }, NOW), null)
  assert.equal(alertReason({ status: 'pendiente', delivery_status: null, sent_at: null }, NOW), null)
  // Resend nunca aceptó el envío (agotó los reintentos)
  assert.equal(alertReason({ status: 'fallido', delivery_status: null, sent_at: null }, NOW), 'problem')
  assert.ok(SILENT_AFTER_MS < SILENT_LOOKBACK_MS)
})

test('ownerEmailState: lo que ve el panel', () => {
  assert.equal(ownerEmailState([]), null)
  assert.deepEqual(ownerEmailState([{ status: 'enviado', delivery_status: 'delivered', delivery_error: null }]), { kind: 'delivered' })
  assert.deepEqual(ownerEmailState([{ status: 'enviado', delivery_status: null, delivery_error: null }]), { kind: 'in_transit' })
  assert.deepEqual(ownerEmailState([{ status: 'enviado', delivery_status: 'delayed', delivery_error: null }]), { kind: 'in_transit' })
  const bad = ownerEmailState([
    { status: 'enviado', delivery_status: 'delivered', delivery_error: null },
    { status: 'fallido', delivery_status: 'bounced', delivery_error: 'no existe' },
  ])
  assert.deepEqual(bad, { kind: 'problem', detail: 'rebotó (no existe)' })
  assert.deepEqual(ownerEmailState([{ status: 'fallido', delivery_status: null, delivery_error: null }]), { kind: 'problem', detail: 'no se pudo enviar' })
})
