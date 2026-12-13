import test from 'node:test'
import assert from 'node:assert/strict'
import { pagoParaComprobante } from './comprobanteCompra.js'
const pago = { id:'p1', cotizacionId:'c1', monto:55000, fecha:'2026-12-12', tipo:'anticipo' }

test('usa exactamente el abono registrado y su fecha', () => {
  assert.deepEqual(pagoParaComprobante('c1', pago), {
    id:'p1', monto:55000, fecha:'2026-12-12', fechaVisible:'12-12-2026', tipo:'Anticipo', automatico:false,
  })
})
test('marca operaciones automáticas para pedir confirmación', () => {
  assert.equal(pagoParaComprobante('c1', { ...pago, automatico:true }).automatico, true)
  assert.equal(pagoParaComprobante('c1', { ...pago, origen:'cotizacion_aceptada' }).automatico, true)
})
test('rechaza datos ajenos, montos inválidos y fechas inexistentes', () => {
  for (const item of [undefined, {...pago,monto:0}, {...pago,monto:'x'}, {...pago,fecha:'2026-02-31'}, {...pago,cotizacionId:'otra'}]) {
    assert.equal(pagoParaComprobante('c1', item), null)
  }
})
