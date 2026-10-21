import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeChilePhone } from '../src/lib/phone.ts'
import { normalizeEmail } from '../src/lib/emailAddress.ts'

test('prefijo duplicado de pedidos reales: "+56+56998223045"', () => {
  assert.deepEqual(normalizeChilePhone('+56+56998223045'), { e164: '+56998223045', isMobile: true })
})

test('número corto de pedidos reales: "+5693106258" es inválido', () => {
  assert.equal(normalizeChilePhone('+5693106258'), null)
})

test('lo que escribe el cliente después del +56 fijo', () => {
  assert.deepEqual(normalizeChilePhone('9 1234 5678'), { e164: '+56912345678', isMobile: true })
})

test('formato completo con espacios', () => {
  assert.deepEqual(normalizeChilePhone('+56 9 1234 5678'), { e164: '+56912345678', isMobile: true })
})

test('prefijo 56 sin "+", repetido varias veces', () => {
  assert.equal(normalizeChilePhone('56 9 1234 5678')?.e164, '+56912345678')
  assert.equal(normalizeChilePhone('565656912345678')?.e164, '+56912345678')
})

test('guiones, paréntesis y puntos', () => {
  assert.equal(normalizeChilePhone('(9) 1234-5678')?.e164, '+56912345678')
})

test('fijo de 9 dígitos es válido pero no es celular', () => {
  assert.deepEqual(normalizeChilePhone('2 2345 6789'), { e164: '+56223456789', isMobile: false })
})

test('inválidos: vacío, null, letras, demasiado largo', () => {
  assert.equal(normalizeChilePhone(''), null)
  assert.equal(normalizeChilePhone(null), null)
  assert.equal(normalizeChilePhone(undefined), null)
  assert.equal(normalizeChilePhone('hola'), null)
  assert.equal(normalizeChilePhone('9123456789'), null)
  assert.equal(normalizeChilePhone('+56 9 1234 567'), null)
})

test('un número nacional de 9 dígitos que no parte con 56 no se recorta', () => {
  assert.equal(normalizeChilePhone('912345678')?.e164, '+56912345678')
})

test('correo: minúsculas, sin espacios, válido', () => {
  assert.equal(normalizeEmail('  Cliente@Gmail.COM '), 'cliente@gmail.com')
})

test('correo inválido o demasiado largo', () => {
  assert.equal(normalizeEmail(''), null)
  assert.equal(normalizeEmail(null), null)
  assert.equal(normalizeEmail('sin-arroba.cl'), null)
  assert.equal(normalizeEmail('a@b'), null)
  assert.equal(normalizeEmail('a b@c.cl'), null)
  assert.equal(normalizeEmail(`${'a'.repeat(250)}@b.cl`), null)
})
