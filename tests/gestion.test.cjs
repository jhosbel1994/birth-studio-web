const test = require('node:test')
const assert = require('node:assert/strict')
const { makeFakeDb } = require('./helpers/fake-firestore.cjs')
const clientes = require('../server/gestion/clientes.cjs')
const cotizaciones = require('../server/gestion/cotizaciones.cjs')
const envios = require('../server/gestion/envios.cjs')
const finanzas = require('../server/gestion/finanzas.cjs')
const inventario = require('../server/gestion/inventario.cjs')
const gastosRepo = require('../server/gastos/gastos-repository.cjs')

function seed() {
  return makeFakeDb({
    clientes: [
      { id: 'c1', nombre: 'Ana Pérez', empresa: 'Óptica Cielo Azul', telefono: '+56 9 1111 2222', correo: 'ana@optica.cl' },
      { id: 'c2', nombre: 'Luis Soto', empresa: 'Ferretería Sur', telefono: '987654321', correo: '' },
    ],
    cotizaciones: [
      {
        id: 'q1', numero: '00312', clienteId: 'c1', clienteNombre: 'Ana Pérez', estado: 'por_aceptar',
        descripcion: 'Letrero corpóreo', conIva: true, fecha: '2026-12-01', validez: 15, fechaVencimiento: '2026-12-16',
        items: [{ descripcion: 'Letrero', cantidad: 1, precioUnitario: 100000, total: 100000 }],
        subtotal: 100000, iva: 19000, total: 119000, anticipo: 59500, saldo: 59500, createdAt: '2026-12-01T10:00:00Z',
      },
    ],
    pagos: [],
    gastos: [],
    inventario: [{ id: 'm1', nombre: 'Acrílico opal 3mm', tipo: 'plancha', cantidad: 5 }],
  })
}

test('buscar_clientes encuentra por teléfono parcial y entrega link de WhatsApp', async () => {
  const db = seed()
  const r = await clientes.buscarClientes({ busqueda: '1111' }, { db })
  assert.equal(r.items.length, 1)
  assert.equal(r.items[0].nombre, 'Ana Pérez')
  assert.equal(r.items[0].whatsapp, 'https://wa.me/56911112222')
  assert.equal(r.items[0].cotizaciones[0].folio, '#00312')
})

test('crear, modificar y eliminar cliente (con confirmación y antiduplicado)', async () => {
  const db = seed()
  const dup = await clientes.crearCliente({ nombre: 'Otra', correo: 'ANA@optica.cl' }, { db })
  assert.equal(dup.code, 'DUPLICATE')
  const c = await clientes.crearCliente({ nombre: 'Pedro', empresa: 'Pizzería Roma', telefono: '+56 9 5555 0000' }, { db })
  assert.ok(c.ok)
  const m = await clientes.modificarCliente({ cliente: 'Pizzería Roma', cambios: { correo: 'pedro@roma.cl' } }, { db })
  assert.ok(m.ok)
  assert.equal(db._store.clientes.find(x => x.id === c.cliente.id).correo, 'pedro@roma.cl')
  const sin = await clientes.eliminarCliente({ id: c.cliente.id }, { db })
  assert.equal(sin.code, 'CONFIRM')
  assert.equal(db._store.clientes.length, 3)
  const del = await clientes.eliminarCliente({ id: c.cliente.id, confirmar: true }, { db })
  assert.ok(del.ok)
  assert.equal(db._store.clientes.length, 2)
})

test('modificar cotización recalcula totales igual que la web', async () => {
  const db = seed()
  const r = await cotizaciones.modificarCotizacion({
    folio: '312',
    cambios: { agregar_items: [{ descripcion: 'Instalación', cantidad: 1, precio_unitario_neto: 50000 }], descuento_pct: 10 },
  }, { db })
  assert.ok(r.ok)
  const q = db._store.cotizaciones[0]
  assert.equal(q.items.length, 2)
  assert.equal(q.montoDescuento, 15000)
  assert.equal(q.subtotal, 135000)
  assert.equal(q.iva, 25650)
  assert.equal(q.total, 160650)
})

test('aceptar crea abono 50%, terminar registra saldo y pone fase entregado', async () => {
  const db = seed()
  const malo = await cotizaciones.cambiarEstado({ folio: '312', estado: 'terminada' }, { db })
  assert.equal(malo.ok, false)

  const a = await cotizaciones.cambiarEstado({ folio: '312', estado: 'aceptada' }, { db })
  assert.ok(a.ok)
  assert.equal(a.anticipo.monto, 59500)
  assert.equal(db._store.pagos.length, 1)

  const f = await cotizaciones.cambiarFase({ folio: '312', fase: 'mitad' }, { db })
  assert.ok(f.ok)
  assert.match(f.seguimiento, /\/api\/seguimiento\?t=/)
  assert.match(f.avisoWhatsApp, /^https:\/\/wa\.me\/56911112222\?text=/)

  const t = await cotizaciones.cambiarEstado({ folio: '312', estado: 'terminada' }, { db })
  assert.ok(t.ok)
  assert.equal(t.pago.monto, 59500)
  const q = db._store.cotizaciones[0]
  assert.equal(q.fase, 'entregado')
  assert.equal(q.faseHistorial.length, 2)

  // Reabrir: revierte el saldo automático.
  const re = await cotizaciones.cambiarEstado({ folio: '312', estado: 'aceptada' }, { db })
  assert.deepEqual(re.revertidos, ['saldo-final-q1'])
  assert.equal(db._store.pagos.length, 1)
})

test('fase no aplica a cotización por aceptar', async () => {
  const db = seed()
  const r = await cotizaciones.cambiarFase({ folio: '312', fase: 'inicial' }, { db })
  assert.equal(r.ok, false)
})

test('eliminar cotización exige confirmar y borra pagos automáticos', async () => {
  const db = seed()
  await cotizaciones.cambiarEstado({ folio: '312', estado: 'aceptada' }, { db })
  const c = await cotizaciones.eliminarCotizacion({ folio: '312' }, { db })
  assert.equal(c.code, 'CONFIRM')
  const r = await cotizaciones.eliminarCotizacion({ folio: '312', confirmar: true }, { db })
  assert.ok(r.ok)
  assert.equal(db._store.cotizaciones.length, 0)
  assert.equal(db._store.pagos.length, 0)
})

test('enviar por correo usa EmailJS y marca la cotización como enviada', async () => {
  const db = seed()
  let body
  const fetch = async (url, opts) => { body = JSON.parse(opts.body); return { ok: true, status: 200, text: async () => 'OK' } }
  const r = await envios.enviarCorreo({ folio: '312' }, { db, fetch })
  assert.ok(r.enviado)
  assert.equal(body.template_params.to_email, 'ana@optica.cl')
  assert.match(body.template_params.cuerpo_texto, /TOTAL: \$119\.000/)
  assert.ok(db._store.cotizaciones[0].enviadaAt)
})

test('si EmailJS falla devuelve link de Gmail listo', async () => {
  const db = seed()
  const fetch = async () => ({ ok: false, status: 403, text: async () => 'API calls are disabled for non-browser applications' })
  const r = await envios.enviarCorreo({ folio: '312' }, { db, fetch })
  assert.equal(r.enviado, false)
  assert.match(r.gmail, /^https:\/\/mail\.google\.com/)
  assert.equal(db._store.cotizaciones[0].enviadaAt, undefined)
})

test('WhatsApp genera link wa.me con el detalle', async () => {
  const db = seed()
  const r = await envios.enviarWhatsApp({ folio: '00312' }, { db })
  assert.ok(r.url.startsWith('https://wa.me/56911112222?text='))
  assert.match(r.mensaje, /#00312/)
  assert.match(r.mensaje, /TOTAL: \$119\.000/)
})

test('gastos personales, listado, modificación y eliminación', async () => {
  const db = seed()
  const g = await gastosRepo.registrarGasto({ descripcion: 'Supermercado', monto: 20000, fecha: '2026-12-05', categoria: 'Comida', ambito: 'personal' }, { db })
  assert.equal(g.gasto.ambito, 'personal')
  await gastosRepo.registrarGasto({ descripcion: 'Sodimac', monto: 30000, fecha: '2026-12-05', categoria: 'Materiales' }, { db })

  const bal = await gastosRepo.consultarBalance({ periodo: 'personalizado', fecha_inicio: '2026-12-01', fecha_fin: '2026-12-31' }, { db })
  assert.equal(bal.porAmbito.personal.gastos, 20000)
  assert.equal(bal.porAmbito.birth.gastos, 30000)
  const solo = await gastosRepo.consultarBalance({ periodo: 'personalizado', fecha_inicio: '2026-12-01', fecha_fin: '2026-12-31', ambito: 'personal' }, { db })
  assert.equal(solo.total, 20000)

  const l = await finanzas.listarGastos({ periodo: 'personalizado', fecha_inicio: '2026-12-01', fecha_fin: '2026-12-31', ambito: 'birth' }, { db })
  assert.equal(l.items.length, 1)
  const m = await finanzas.modificarGasto({ id: l.items[0].id, cambios: { monto: 31000 } }, { db })
  assert.ok(m.ok)
  const d1 = await finanzas.eliminarGasto({ id: l.items[0].id }, { db })
  assert.equal(d1.code, 'CONFIRM')
  const d2 = await finanzas.eliminarGasto({ id: l.items[0].id, confirmar: true }, { db })
  assert.ok(d2.ok)
  assert.equal(db._store.gastos.length, 1)
})

test('ingresos: listar por folio, modificar y eliminar retiro con su gasto', async () => {
  const db = makeFakeDb({
    cotizaciones: [{ id: 'q1', numero: '00312', clienteNombre: 'Ana' }],
    pagos: [
      { id: 'p1', monto: 50000, fecha: '2026-12-02', tipo: 'anticipo', cotizacionId: 'q1', ambito: 'birth' },
      { id: 'p2', monto: 10000, fecha: '2026-12-03', tipo: 'otro', ambito: 'personal', origenBirth: true, gastoVinculadoId: 'g1' },
    ],
    gastos: [{ id: 'g1', monto: 10000, fecha: '2026-12-03', categoria: 'Retiro', ambito: 'birth' }],
  })
  const l = await finanzas.listarIngresos({ periodo: 'personalizado', fecha_inicio: '2026-12-01', fecha_fin: '2026-12-31', folio: '312' }, { db })
  assert.equal(l.items.length, 1)
  assert.equal(l.items[0].folio, '#00312')
  const m = await finanzas.modificarIngreso({ id: 'p2', cambios: { monto: 12000 } }, { db })
  assert.ok(m.ok)
  assert.equal(db._store.gastos[0].monto, 12000)
  const d = await finanzas.eliminarIngreso({ id: 'p2', confirmar: true }, { db })
  assert.ok(d.ok)
  assert.equal(db._store.gastos.length, 0)
})

test('inventario: crear, mover stock con kardex, modificar y eliminar', async () => {
  const db = seed()
  const c = await inventario.crearMaterial({ nombre: 'Cinta LED 12V', unidad: 'rollo', cantidad: 3, stock_minimo: 1 }, { db })
  assert.ok(c.ok)
  const s = await inventario.moverStock({ material: 'acrilico opal', tipo: 'salida', cantidad: 2, motivo: 'Trabajo #312' }, { db })
  assert.ok(s.ok)
  assert.equal(s.nueva, 3)
  assert.equal(db._store.movimientosInventario.length, 1)
  const m = await inventario.modificarMaterial({ material: 'Cinta LED 12V', cambios: { precio_unitario: 15000 } }, { db })
  assert.ok(m.ok)
  const d = await inventario.eliminarMaterial({ id: c.item.id, confirmar: true }, { db })
  assert.ok(d.ok)
  assert.equal(db._store.inventario.length, 1)
})
