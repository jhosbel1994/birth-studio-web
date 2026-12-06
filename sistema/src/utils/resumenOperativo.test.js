import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resumenOperativo } from './resumenOperativo.js'

test('separa trabajos y mantiene visibles las entregas pendientes aunque estén vencidas', () => {
  const r = resumenOperativo([
    { id: '1', estado: 'aceptada', fechaEntrega: '2026-12-10' },
    { id: '2', estado: 'terminada', fechaEntrega: '2026-12-03' },
    { id: '3', estado: 'aceptada', fechaEntrega: '2026-12-05' },
    { id: '4', estado: 'por_aceptar' },
  ], [], [], '2026-12-06')
  assert.deepEqual([r.porAceptar, r.enCurso, r.terminadas], [1, 2, 1])
  assert.deepEqual(r.entregas.map(c => c.id), ['3', '1'])
})

test('suma cobros pendientes con pagos históricos y muestra solo movimientos del mes de Birth', () => {
  const cots = [
    { id: 'a', estado: 'aceptada', total: 120000 },
    { id: 'b', estado: 'terminada', total: 70000 },
    { id: 'c', estado: 'por_aceptar', total: 35000 },
  ]
  const pagos = [
    { cotizacionId: 'a', fecha: '2026-11-30', monto: 20000 },
    { cotizacionId: 'a', fecha: '2026-12-01', monto: 30000 },
    { cotizacionId: 'b', fecha: '2026-12-05', monto: 80000 },
    { fecha: '2026-12-06', ambito: 'personal', monto: 100000 },
  ]
  const gastos = [
    { fecha: '2026-12-01', monto: 14500 },
    { fecha: '2026-12-01', ambito: 'personal', monto: 8000 },
  ]
  const r = resumenOperativo(cots, pagos, gastos, '2026-12-06')
  assert.deepEqual([r.ingresos, r.egresos, r.saldo], [110000, 14500, 70000])
  assert.deepEqual(r.porCobrar.map(c => c.cotizacion.id), ['a'])
})
