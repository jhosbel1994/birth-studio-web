import test from 'node:test'
import assert from 'node:assert/strict'
import { netoComprobante } from './comprobanteCompra.js'

test('usa el neto guardado sin recontar descuento ni traslado', () => {
  assert.equal(netoComprobante({ total: 130900, iva: 20900, subtotal: 90000, traslado: 20000, montoDescuento: 10000 }), 110000)
})
test('conserva el neto de cotizaciones sin IVA y acepta cero real', () => {
  assert.equal(netoComprobante({ total: '100000', iva: '0' }), 100000)
  assert.equal(netoComprobante({ total: 0, iva: 0 }), 0)
})
test('acepta registros antiguos con subtotal neto y traslado', () => {
  assert.equal(netoComprobante({ subtotal: 90000, traslado: 20000, conIva: true }), 110000)
  assert.equal(netoComprobante({ total: 100000, conIva: false }), 100000)
})
test('no emite un monto inventado con datos faltantes o inválidos', () => {
  for (const datos of [{}, { total: 100000 }, { subtotal: '' }, { total: 0, iva: 5 }, { total: false, iva: 0 }, { subtotal: 100000, traslado: -1 }]) {
    assert.equal(netoComprobante(datos), null)
  }
})
