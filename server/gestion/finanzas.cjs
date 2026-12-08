// Gastos e ingresos para el MCP: listar (con id), modificar y eliminar.
// Mismas colecciones que la web ('gastos' y 'pagos') y misma reversa al
// borrar: gasto con movimiento de inventario -> revierte stock; ingreso que
// fue retiro Birth->Personal -> borra también su gasto vinculado.

const { getAdminDb } = require('../cotizaciones/firebase-repository.cjs')
const { rangoFechas, CATEGORIAS } = require('../gastos/gastos-repository.cjs')
const { normalizarFolio } = require('../cotizaciones/consultas.cjs')
const { texto, esFecha, leerDoc, leerColeccion, normalizeSearch, clp } = require('./util.cjs')

const ambitoDe = x => (x && x.ambito === 'personal' ? 'personal' : 'birth')
const TIPOS_INGRESO = ['anticipo', 'saldo', 'total', 'otro']

async function filtrarPeriodo(db, coleccion, input) {
  const { inicio, fin, etiqueta } = rangoFechas(input)
  const snap = await db.collection(coleccion).where('fecha', '>=', inicio).where('fecha', '<=', fin).get()
  return { filas: snap.docs.map(d => ({ ...d.data(), id: d.id })), etiqueta }
}

async function listarGastos(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const limite = Math.min(Math.max(parseInt(input.limite, 10) || 30, 1), 200)
  let { filas, etiqueta } = await filtrarPeriodo(db, 'gastos', input)
  if (['birth', 'personal'].includes(input.ambito)) filas = filas.filter(g => ambitoDe(g) === input.ambito)
  if (input.categoria) filas = filas.filter(g => g.categoria === input.categoria)
  const q = normalizeSearch(input.busqueda)
  if (q) filas = filas.filter(g => normalizeSearch(`${g.descripcion} ${g.notas || ''}`).includes(q))
  filas.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  const total = filas.reduce((s, g) => s + (Number(g.monto) || 0), 0)
  return { ok: true, etiqueta, cantidad: filas.length, total, truncado: filas.length > limite, items: filas.slice(0, limite) }
}

async function listarIngresos(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const limite = Math.min(Math.max(parseInt(input.limite, 10) || 30, 1), 200)
  let { filas, etiqueta } = await filtrarPeriodo(db, 'pagos', input)
  if (['birth', 'personal'].includes(input.ambito)) filas = filas.filter(p => ambitoDe(p) === input.ambito)
  const cotizaciones = await leerColeccion(db, 'cotizaciones')
  const cotPorId = new Map(cotizaciones.map(c => [c.id, c]))
  if (input.folio) {
    const num = normalizarFolio(input.folio)
    filas = filas.filter(p => (cotPorId.get(p.cotizacionId) || {}).numero === num)
  }
  filas = filas.map(p => {
    const c = cotPorId.get(p.cotizacionId)
    return { ...p, folio: c ? `#${c.numero}` : '', clienteNombre: c ? c.clienteNombre || '' : '' }
  })
  filas.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))
  const total = filas.reduce((s, p) => s + (Number(p.monto) || 0), 0)
  return { ok: true, etiqueta, cantidad: filas.length, total, truncado: filas.length > limite, items: filas.slice(0, limite) }
}

async function modificarGasto(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const g = await leerDoc(db, 'gastos', input.id)
  if (!g) return { ok: false, message: `No existe un gasto con id ${input.id}. Usa consultar_gastos para ver los ids.` }
  const c = input.cambios || {}
  const patch = {}
  const err = []
  if (c.descripcion !== undefined) { const v = texto(c.descripcion, 300); if (!v || v.length > 200) err.push('descripcion'); else patch.descripcion = v }
  if (c.monto !== undefined) { const v = Number(c.monto); if (!Number.isInteger(v) || v <= 0 || v > 100000000) err.push('monto (entero CLP > 0)'); else patch.monto = v }
  if (c.fecha !== undefined) { if (!esFecha(c.fecha)) err.push('fecha (YYYY-MM-DD)'); else patch.fecha = c.fecha }
  if (c.categoria !== undefined) { if (![...CATEGORIAS, 'Retiro'].includes(c.categoria)) err.push(`categoria (${CATEGORIAS.join(', ')})`); else patch.categoria = c.categoria }
  if (c.notas !== undefined) patch.notas = texto(c.notas, 500)
  if (c.ambito !== undefined) { if (!['birth', 'personal'].includes(c.ambito)) err.push('ambito (birth o personal)'); else patch.ambito = c.ambito }
  if (err.length) return { ok: false, message: `Datos inválidos: ${err.join('; ')}.` }
  if (!Object.keys(patch).length) return { ok: false, message: 'No indicaste ningún cambio.' }
  patch.updatedAt = new Date().toISOString()
  await db.collection('gastos').doc(g.id).set(patch, { merge: true })
  return { ok: true, antes: g, gasto: { ...g, ...patch } }
}

async function eliminarGasto(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const g = await leerDoc(db, 'gastos', input.id)
  if (!g) return { ok: false, message: `No existe un gasto con id ${input.id}.` }
  const conStock = g.inventarioId && g.inventarioCantidad && g.inventarioMovimiento && g.inventarioMovimiento !== 'ninguno'
  if (input.confirmar !== true) {
    return {
      ok: false, code: 'CONFIRM',
      message: `Vas a eliminar el gasto "${g.descripcion}" de ${clp(g.monto)} (${g.fecha}, ${ambitoDe(g) === 'personal' ? 'Personal' : 'Birth'})` +
        (conStock ? '; además se revertirá su movimiento de inventario' : '') +
        '. Confirma con el usuario y vuelve a llamar con confirmar=true.',
    }
  }
  if (conStock) {
    const item = await leerDoc(db, 'inventario', g.inventarioId)
    if (item) {
      const delta = g.inventarioMovimiento === 'sumar' ? -g.inventarioCantidad : g.inventarioCantidad
      await db.collection('inventario').doc(item.id).set({ cantidad: Math.max(0, (Number(item.cantidad) || 0) + delta) }, { merge: true })
    }
  }
  // Nota: la foto de la boleta (Storage) queda; se puede borrar desde la web.
  await db.collection('gastos').doc(g.id).delete()
  return { ok: true, gasto: g, stockRevertido: Boolean(conStock), teniaBoleta: Boolean(g.boletaPath) }
}

async function modificarIngreso(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const p = await leerDoc(db, 'pagos', input.id)
  if (!p) return { ok: false, message: `No existe un ingreso con id ${input.id}. Usa consultar_ingresos para ver los ids.` }
  const c = input.cambios || {}
  const patch = {}
  const err = []
  if (c.monto !== undefined) { const v = Number(c.monto); if (!Number.isInteger(v) || v <= 0 || v > 100000000) err.push('monto (entero CLP > 0)'); else patch.monto = v }
  if (c.fecha !== undefined) { if (!esFecha(c.fecha)) err.push('fecha (YYYY-MM-DD)'); else patch.fecha = c.fecha }
  if (c.tipo !== undefined) { if (!TIPOS_INGRESO.includes(c.tipo)) err.push(`tipo (${TIPOS_INGRESO.join(', ')})`); else patch.tipo = c.tipo }
  if (c.notas !== undefined) patch.notas = texto(c.notas, 300)
  if (c.ambito !== undefined) {
    if (!['birth', 'personal'].includes(c.ambito)) err.push('ambito (birth o personal)')
    else { patch.ambito = c.ambito; if (c.ambito === 'personal') patch.cotizacionId = null }
  }
  if (c.folio !== undefined) {
    if (!c.folio) patch.cotizacionId = null
    else {
      const snap = await db.collection('cotizaciones').where('numero', '==', normalizarFolio(c.folio)).get()
      if (!snap.docs.length) err.push(`folio (no existe #${normalizarFolio(c.folio)})`)
      else patch.cotizacionId = snap.docs[0].id
    }
  }
  if (err.length) return { ok: false, message: `Datos inválidos: ${err.join('; ')}.` }
  if (!Object.keys(patch).length) return { ok: false, message: 'No indicaste ningún cambio.' }
  patch.updatedAt = new Date().toISOString()
  await db.collection('pagos').doc(p.id).set(patch, { merge: true })
  // Si era un retiro, mantiene el gasto vinculado con el mismo monto/fecha.
  if (p.gastoVinculadoId && (patch.monto || patch.fecha)) {
    await db.collection('gastos').doc(p.gastoVinculadoId).set(
      { ...(patch.monto ? { monto: patch.monto } : {}), ...(patch.fecha ? { fecha: patch.fecha } : {}) }, { merge: true })
  }
  return { ok: true, antes: p, ingreso: { ...p, ...patch }, automatico: p.automatico === true }
}

async function eliminarIngreso(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const p = await leerDoc(db, 'pagos', input.id)
  if (!p) return { ok: false, message: `No existe un ingreso con id ${input.id}.` }
  if (input.confirmar !== true) {
    return {
      ok: false, code: 'CONFIRM',
      message: `Vas a eliminar el ingreso de ${clp(p.monto)} (${p.fecha}, ${p.tipo || 'otro'})` +
        (p.gastoVinculadoId ? '; era un retiro, también se borrará su gasto vinculado en Birth' : '') +
        (p.automatico ? '. OJO: es un pago AUTOMÁTICO de una cotización aceptada/terminada; se volverá a crear si cambias su estado' : '') +
        '. Confirma con el usuario y vuelve a llamar con confirmar=true.',
    }
  }
  if (p.gastoVinculadoId) await db.collection('gastos').doc(p.gastoVinculadoId).delete()
  await db.collection('pagos').doc(p.id).delete()
  return { ok: true, ingreso: p }
}

module.exports = {
  listarGastos,
  listarIngresos,
  modificarGasto,
  eliminarGasto,
  modificarIngreso,
  eliminarIngreso,
  ambitoDe,
}
