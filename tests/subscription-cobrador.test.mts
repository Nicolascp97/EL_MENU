import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mapEstadoCobrador, type EstadoCobrador } from '../src/lib/subscription-cobrador.ts'

const base: EstadoCobrador = {
  estado: 'al_dia',
  diasHastaVencimiento: 12,
  mesesAdeudados: 0,
  montoAdeudado: 0,
  montoMes: 40000,
  proximoVencimiento: '2026-11-01',
  montoProximo: 40000,
  pagoAutomatico: false,
  payUrl: 'https://cobros.sistemasnexo.cl/p/el-menu.abc',
}

test('al día: estado active, vencimiento calculado desde hoy y link personal', () => {
  const r = mapEstadoCobrador({ ...base, diasHastaVencimiento: 6 }, '2026-10-26')
  assert.deepEqual(r, {
    nextDueDate: '2026-11-01',
    amountClp: 40000,
    state: 'active',
    daysUntilDue: 6,
    monthsOwed: 0,
    amountOwed: 0,
    payLink: 'https://cobros.sistemasnexo.cl/p/el-menu.abc',
    autoPay: false,
  })
})

test('gracia y atraso mapean a grace / overdue con la deuda junta', () => {
  const g = mapEstadoCobrador({ ...base, estado: 'gracia', diasHastaVencimiento: -2, mesesAdeudados: 1, montoAdeudado: 40000 }, '2026-11-03')
  assert.equal(g?.state, 'grace')
  assert.equal(g?.nextDueDate, '2026-11-01')

  const o = mapEstadoCobrador({ ...base, estado: 'atrasado', diasHastaVencimiento: -32, mesesAdeudados: 2, montoAdeudado: 80000 }, '2026-12-03')
  assert.equal(o?.state, 'overdue')
  assert.equal(o?.monthsOwed, 2)
  assert.equal(o?.amountOwed, 80000)
  assert.equal(o?.nextDueDate, '2026-11-01') // la cuota impaga más antigua
})

test('en revisión (transferencia avisada) es un estado propio y no exige días', () => {
  const r = mapEstadoCobrador({ ...base, estado: 'en_revision', diasHastaVencimiento: null, proximoVencimiento: null, montoProximo: 0 }, '2026-11-10')
  assert.equal(r?.state, 'review')
  assert.equal(r?.daysUntilDue, 0)
})

test('sin deuda ni próximo vencimiento no hay nada que mostrar', () => {
  assert.equal(mapEstadoCobrador({ ...base, diasHastaVencimiento: null, proximoVencimiento: null, montoProximo: 0 }, '2026-11-10'), null)
})

test('respuestas inválidas se descartan en vez de romper el panel', () => {
  assert.equal(mapEstadoCobrador(null, '2026-11-10'), null)
  assert.equal(mapEstadoCobrador({ ...base, payUrl: 'javascript:alert(1)' }, '2026-11-10'), null)
  assert.equal(mapEstadoCobrador({ ...base, payUrl: '' }, '2026-11-10'), null)
  assert.equal(mapEstadoCobrador({ ...base, estado: 'raro' as never }, '2026-11-10'), null)
})

test('el pago automático activo se propaga', () => {
  assert.equal(mapEstadoCobrador({ ...base, diasHastaVencimiento: 6, pagoAutomatico: true }, '2026-10-26')?.autoPay, true)
})

test('al día: nada se muestra antes del día 25, aparece desde el 25 (también entre años)', () => {
  assert.notEqual(mapEstadoCobrador({ ...base, diasHastaVencimiento: 7 }, '2026-10-25'), null) // vence 1-nov: el 25-oct ya cuenta
  assert.equal(mapEstadoCobrador({ ...base, diasHastaVencimiento: 8 }, '2026-10-24'), null)
  assert.notEqual(mapEstadoCobrador({ ...base, diasHastaVencimiento: 7 }, '2026-12-25'), null) // vence 1-ene-2027
  assert.equal(mapEstadoCobrador({ ...base, diasHastaVencimiento: 8 }, '2026-12-24'), null)
  assert.notEqual(mapEstadoCobrador({ ...base, estado: 'gracia', diasHastaVencimiento: -2 }, '2026-12-03'), null) // la gracia no se filtra
})
