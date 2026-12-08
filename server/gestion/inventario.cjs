// Inventario para el MCP: crear, modificar, eliminar materiales y registrar
// entradas/salidas de stock (kardex 'movimientosInventario', igual que la web).

const crypto = require('node:crypto')
const { getAdminDb } = require('../cotizaciones/firebase-repository.cjs')
const { texto, leerDoc, leerColeccion, normalizeSearch } = require('./util.cjs')

const UNIDADES = ['m2', 'ml', 'unidad', 'plancha', 'rollo', 'caja', 'kilo', 'litro']

async function resolverMaterial(db, { id, material }) {
  if (id) {
    const m = await leerDoc(db, 'inventario', id)
    return m ? { item: m } : { error: `No existe un material con id ${id}.` }
  }
  const q = normalizeSearch(material)
  if (!q) return { error: 'Indica el id o el nombre del material.' }
  const todos = await leerColeccion(db, 'inventario')
  const exactos = todos.filter(i => normalizeSearch(i.nombre) === q)
  const cand = exactos.length ? exactos : todos.filter(i => normalizeSearch(i.nombre).includes(q))
  if (cand.length === 1) return { item: cand[0] }
  if (!cand.length) return { error: `No encontré materiales que coincidan con "${material}".` }
  return { error: `Hay ${cand.length} materiales que coinciden con "${material}": ${cand.slice(0, 10).map(i => `${i.nombre} (id ${i.id})`).join('; ')}. Indica cuál.` }
}

function numero(v, campo, err, { entero = false } = {}) {
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0 || (entero && !Number.isInteger(n))) { err.push(campo); return undefined }
  return n
}

function limpiar(c, err) {
  const d = {}
  if (c.nombre !== undefined) { const v = texto(c.nombre, 200); if (!v) err.push('nombre'); else d.nombre = v }
  if (c.grupo !== undefined) d.grupo = texto(c.grupo, 120)
  if (c.unidad !== undefined) { if (!UNIDADES.includes(c.unidad)) err.push(`unidad (${UNIDADES.join(', ')})`); else d.tipo = c.unidad }
  if (c.cantidad !== undefined) d.cantidad = numero(c.cantidad, 'cantidad (>= 0)', err)
  if (c.stock_optimo !== undefined) d.stockVerde = numero(c.stock_optimo, 'stock_optimo (>= 0)', err)
  if (c.stock_minimo !== undefined) d.stockMinimo = numero(c.stock_minimo, 'stock_minimo (>= 0)', err)
  if (c.precio_unitario !== undefined) d.precio = numero(c.precio_unitario, 'precio_unitario (entero >= 0)', err, { entero: true })
  if (c.nota !== undefined) d.nota = texto(c.nota, 500)
  return d
}

async function crearMaterial(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const err = []
  const d = limpiar(input, err)
  if (!d.nombre) err.push('nombre')
  if (err.length) return { ok: false, message: `Datos inválidos: ${[...new Set(err)].join('; ')}.` }
  const todos = await leerColeccion(db, 'inventario')
  const dup = todos.find(i => normalizeSearch(i.nombre) === normalizeSearch(d.nombre))
  if (dup) return { ok: false, code: 'DUPLICATE', message: `Ya existe "${dup.nombre}" (id ${dup.id}). Usa modificar_material o mover_stock.` }
  const id = crypto.randomUUID()
  const item = {
    id, nombre: d.nombre, grupo: d.grupo || '', tipo: d.tipo || 'unidad', cantidad: d.cantidad || 0,
    stockVerde: d.stockVerde || 0, stockMinimo: d.stockMinimo || 0, precio: d.precio || 0,
    proveedorId: '', nota: d.nota || '', origen: 'mcp', createdAt: new Date().toISOString(),
  }
  await db.collection('inventario').doc(id).set(item)
  return { ok: true, item }
}

async function modificarMaterial(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const r = await resolverMaterial(db, input)
  if (!r.item) return { ok: false, message: r.error }
  const err = []
  const d = limpiar(input.cambios || {}, err)
  if (err.length) return { ok: false, message: `Datos inválidos: ${err.join('; ')}.` }
  if (!Object.keys(d).length) return { ok: false, message: 'No indicaste ningún cambio.' }
  d.updatedAt = new Date().toISOString()
  await db.collection('inventario').doc(r.item.id).set(d, { merge: true })
  return { ok: true, antes: r.item, item: { ...r.item, ...d } }
}

async function eliminarMaterial(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const r = await resolverMaterial(db, input)
  if (!r.item) return { ok: false, message: r.error }
  if (input.confirmar !== true) {
    return { ok: false, code: 'CONFIRM', message: `Vas a eliminar "${r.item.nombre}" (stock ${r.item.cantidad || 0} ${r.item.tipo || ''}) del inventario. Confirma con el usuario y vuelve a llamar con confirmar=true.` }
  }
  await db.collection('inventario').doc(r.item.id).delete()
  return { ok: true, item: r.item }
}

// Igual que registrarMovimiento() de la web.
async function moverStock(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const r = await resolverMaterial(db, input)
  if (!r.item) return { ok: false, message: r.error }
  const tipo = input.tipo === 'salida' ? 'salida' : input.tipo === 'entrada' ? 'entrada' : null
  const cant = Math.abs(Number(input.cantidad) || 0)
  if (!tipo || cant <= 0) return { ok: false, message: 'Indica tipo (entrada o salida) y una cantidad mayor que 0.' }
  const anterior = Number(r.item.cantidad) || 0
  const nueva = Math.max(0, anterior + (tipo === 'salida' ? -cant : cant))
  await db.collection('inventario').doc(r.item.id).set({ cantidad: nueva }, { merge: true })
  const id = crypto.randomUUID()
  const mov = {
    id, itemId: r.item.id, itemNombre: r.item.nombre || '', tipo, cantidad: cant,
    motivo: texto(input.motivo, 200), fecha: /^\d{4}-\d{2}-\d{2}$/.test(input.fecha || '') ? input.fecha : new Date().toISOString().slice(0, 10),
    stockResultante: nueva,
    costoUnitario: input.costo_unitario != null ? Number(input.costo_unitario) : null,
    nota: texto(input.nota, 300), origen: 'mcp', createdAt: new Date().toISOString(),
  }
  await db.collection('movimientosInventario').doc(id).set(mov)
  return { ok: true, item: r.item, anterior, nueva, movimiento: mov }
}

module.exports = { UNIDADES, crearMaterial, modificarMaterial, eliminarMaterial, moverStock, resolverMaterial }
