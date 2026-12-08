// Gestión de cotizaciones para el MCP: ver detalle, modificar, cambiar estado
// (por aceptar / aceptada / terminada / rechazada), cambiar fase del trabajo y
// eliminar. Replica la lógica de sistema/src/utils/storage.js
// (updateCotizacionEstado, actualizarFaseCotizacion, deleteCotizaciones) para
// que el resultado sea idéntico a hacerlo desde la web.

const { getAdminDb } = require('../cotizaciones/firebase-repository.cjs')
const { normalizarFolio, ESTADOS, ESTADO_ETIQUETA } = require('../cotizaciones/consultas.cjs')
const { addCalendarDays } = require('../cotizaciones/domain.cjs')
const { sincronizarPagos, initialDepositId, finalPaymentId } = require('./pagos-automaticos.cjs')
const { resolverCliente, nombreCompleto } = require('./clientes.cjs')
const { texto, leerDoc, nuevoToken, urlSeguimiento, urlWhatsApp, clp } = require('./util.cjs')

// Debe coincidir con sistema/src/utils/fases.js y api/seguimiento.js.
const FASES = [
  { id: 'inicial', label: 'Fase inicial' },
  { id: 'mitad', label: 'A mitad de fase' },
  { id: 'termino', label: 'En término' },
  { id: 'entregado', label: 'Entregado' },
]
const faseLabel = id => (FASES.find(f => f.id === id) || {}).label || 'Sin iniciar'

// Igual que calcularTotales() en Cotizaciones.jsx / Cotizador.jsx.
function calcularTotales(items, conIva, descuento = 0, traslado = 0) {
  const subtotalBruto = items.reduce((s, i) => s + (Number(i.total) || 0), 0)
  const pctDesc = Math.min(Math.max(parseFloat(descuento) || 0, 0), 100)
  const montoDescuento = pctDesc > 0 ? Math.round(subtotalBruto * pctDesc / 100) : 0
  const subtotal = subtotalBruto - montoDescuento
  const montoTraslado = Math.round(parseFloat(traslado) || 0)
  const baseAfecta = subtotal + montoTraslado
  const iva = conIva ? Math.round(baseAfecta * 0.19) : 0
  const total = baseAfecta + iva
  const anticipo = Math.round(total * 0.5)
  const saldo = total - anticipo
  return { subtotal, iva, total, anticipo, saldo, descuento: pctDesc, montoDescuento, traslado: montoTraslado }
}

async function buscarPorFolio(db, folio) {
  const numero = normalizarFolio(folio)
  if (!numero) return null
  const snap = await db.collection('cotizaciones').where('numero', '==', numero).get()
  if (!snap.docs.length) return null
  const d = snap.docs[0]
  return { ...d.data(), id: d.id }
}

async function cargar(db, folio) {
  const cot = await buscarPorFolio(db, folio)
  if (!cot) return { error: `No se encontró la cotización con folio #${normalizarFolio(folio) || folio}.` }
  const cliente = cot.clienteId ? await leerDoc(db, 'clientes', cot.clienteId) : null
  return { cot, cliente }
}

async function pagosDe(db, cotId) {
  const snap = await db.collection('pagos').where('cotizacionId', '==', cotId).get()
  return snap.docs.map(d => ({ ...d.data(), id: d.id }))
}

async function verCotizacion(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const r = await cargar(db, input.folio)
  if (r.error) return { ok: false, message: r.error }
  const { cot, cliente } = r
  const pagos = await pagosDe(db, cot.id)
  const pagado = pagos.reduce((s, p) => s + (Number(p.monto) || 0), 0)
  return {
    ok: true,
    cotizacion: cot,
    cliente,
    pagos,
    pagado,
    saldoPendiente: Math.max(0, (Number(cot.total) || 0) - pagado),
    estadoEtiqueta: ESTADO_ETIQUETA[cot.estado] || 'Por aceptar',
    faseEtiqueta: faseLabel(cot.fase),
    seguimiento: urlSeguimiento(cot.seguimientoToken),
  }
}

function itemsDesdeInput(lista) {
  const errores = []
  const items = (Array.isArray(lista) ? lista : []).map((it, i) => {
    const descripcion = texto(it && it.descripcion)
    const cantidad = Number(it && it.cantidad)
    const precio = Number(it && it.precio_unitario_neto)
    if (!descripcion) errores.push(`items[${i}].descripcion`)
    if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > 1000) errores.push(`items[${i}].cantidad`)
    if (!Number.isInteger(precio) || precio < 0 || precio > 100000000) errores.push(`items[${i}].precio_unitario_neto`)
    return { descripcion, cantidad, precioUnitario: precio, total: Math.round(cantidad * precio) }
  })
  return { items, errores }
}

async function modificarCotizacion(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const r = await cargar(db, input.folio)
  if (r.error) return { ok: false, message: r.error }
  const cot = r.cot
  const c = input.cambios || {}
  const patch = {}
  const errores = []

  const textos = { descripcion: 'descripcion', proyecto: 'descripcion', plazo_entrega: 'plazoEntrega', forma_pago: 'formaPago', incluye: 'incluye', no_incluye: 'noIncluye' }
  for (const [k, campo] of Object.entries(textos)) if (c[k] !== undefined) patch[campo] = texto(c[k], 1000)
  if (c.tipo_proyecto !== undefined) {
    if (!['publicidad', 'estructuras'].includes(c.tipo_proyecto)) errores.push('tipo_proyecto (publicidad o estructuras)')
    else patch.tipoProyecto = c.tipo_proyecto
  }
  if (c.validez_dias !== undefined) {
    const v = Number(c.validez_dias)
    if (!Number.isInteger(v) || v < 1 || v > 90) errores.push('validez_dias (entero 1 a 90)')
    else { patch.validez = v; patch.fechaVencimiento = addCalendarDays(cot.fecha || new Date().toISOString().slice(0, 10), v) }
  }
  if (c.fecha_inicio !== undefined) patch.fechaInicio = texto(c.fecha_inicio, 20)
  if (c.fecha_entrega !== undefined) patch.fechaEntrega = texto(c.fecha_entrega, 20)
  if (c.cliente_id !== undefined || c.cliente !== undefined) {
    const rc = await resolverCliente(db, { id: c.cliente_id, cliente: c.cliente })
    if (!rc.cliente) return { ok: false, message: rc.error, candidatos: rc.candidatos }
    patch.clienteId = rc.cliente.id
    patch.clienteNombre = rc.cliente.nombre || nombreCompleto(rc.cliente)
  }

  // Ítems: reemplazo total, agregar o quitar por posición (1 = primero).
  let items = Array.isArray(cot.items) ? [...cot.items] : []
  let tocaItems = false
  if (c.items !== undefined) {
    const x = itemsDesdeInput(c.items)
    errores.push(...x.errores)
    if (!x.items.length) errores.push('items (al menos 1)')
    items = x.items; tocaItems = true
  }
  if (Array.isArray(c.quitar_items) && c.quitar_items.length) {
    const quitar = new Set(c.quitar_items.map(n => Number(n) - 1))
    items = items.filter((_, i) => !quitar.has(i)); tocaItems = true
  }
  if (c.agregar_items !== undefined) {
    const x = itemsDesdeInput(c.agregar_items)
    errores.push(...x.errores)
    items = [...items, ...x.items]; tocaItems = true
  }
  if (tocaItems && !items.length) errores.push('la cotización debe quedar con al menos 1 ítem')
  if (errores.length) return { ok: false, message: `Datos inválidos: ${errores.join('; ')}.` }

  const conIva = c.con_iva !== undefined ? c.con_iva === true : cot.conIva !== false
  const descuento = c.descuento_pct !== undefined ? c.descuento_pct : cot.descuento
  const traslado = c.traslado !== undefined ? c.traslado : cot.traslado
  const recalcula = tocaItems || c.con_iva !== undefined || c.descuento_pct !== undefined || c.traslado !== undefined
  if (recalcula) {
    Object.assign(patch, { items, conIva }, calcularTotales(items, conIva, descuento, traslado))
  }
  if (!Object.keys(patch).length) return { ok: false, message: 'No indicaste ningún cambio.' }

  patch.updatedAt = new Date().toISOString()
  await db.collection('cotizaciones').doc(cot.id).set(patch, { merge: true })
  const nueva = { ...cot, ...patch }
  // Si ya estaba aceptada/terminada y cambió el total, re-sincroniza pagos automáticos.
  if (recalcula && ['aceptada', 'terminada'].includes(nueva.estado)) await sincronizarPagos(db, nueva)
  return { ok: true, antes: cot, cotizacion: nueva, recalculado: recalcula }
}

// Igual que updateCotizacionEstado() de la web.
async function cambiarEstado(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const estado = String(input.estado || '').trim()
  if (!ESTADOS.includes(estado)) return { ok: false, message: `Estado inválido. Usa: ${ESTADOS.join(', ')}.` }
  const r = await cargar(db, input.folio)
  if (r.error) return { ok: false, message: r.error }
  const cot = r.cot
  if (estado === 'terminada' && !['aceptada', 'terminada'].includes(cot.estado)) {
    return { ok: false, message: `Solo una cotización aceptada puede marcarse como terminada (la #${cot.numero} está "${ESTADO_ETIQUETA[cot.estado] || cot.estado}"). Primero márcala como aceptada.` }
  }
  const now = new Date().toISOString()
  let faseAlTerminar = {}
  if (estado === 'terminada') {
    const historial = Array.isArray(cot.faseHistorial) ? [...cot.faseHistorial] : []
    historial.push({ fase: 'entregado', at: now })
    faseAlTerminar = { fase: 'entregado', faseHistorial: historial, entregaAt: now, seguimientoToken: cot.seguimientoToken || nuevoToken() }
  }
  const next = {
    ...cot,
    estado,
    ...(estado === 'aceptada' && !cot.acceptedAt ? { acceptedAt: now } : {}),
    ...(estado === 'terminada' ? { completedAt: cot.completedAt || now } : { completedAt: null }),
    ...(estado !== 'rechazada' ? { rechazoAutomaticoAt: null, rechazoMotivo: null } : {}),
    ...(estado === 'rechazada' && input.motivo ? { rechazoMotivo: texto(input.motivo, 300) } : {}),
    ...faseAlTerminar,
    updatedAt: now,
  }
  await db.collection('cotizaciones').doc(cot.id).set(next)
  const plan = await sincronizarPagos(db, next)
  return { ok: true, antes: cot.estado, cotizacion: next, anticipo: plan.anticipo, pago: plan.pago, revertidos: plan.deleteIds }
}

function mensajeFase(cot, cliente, faseId, url) {
  const nombre = (cliente && cliente.nombre) || cot.clienteNombre || ''
  const estado = {
    inicial: 'ya está en marcha — fase inicial 🟡',
    mitad: 'va a mitad de proceso 🟠',
    termino: 'está en su fase final ✅ (en término)',
    entregado: '¡ya está listo y entregado! 🎉',
  }[faseId] || 'tiene una actualización'
  const lineas = [`Hola ${nombre} 👋, tu proyecto #${cot.numero} en Birth Studio ${estado}.`]
  if (url) lineas.push(`Sigue el avance en vivo aquí: ${url}`)
  lineas.push('Cualquier duda, feliz te ayudamos. — Birth Studio')
  return lineas.join('\n')
}

// Igual que actualizarFaseCotizacion() de la web.
async function cambiarFase(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const faseId = String(input.fase || '').trim()
  if (!FASES.some(f => f.id === faseId)) return { ok: false, message: `Fase inválida. Usa: ${FASES.map(f => `${f.id} (${f.label})`).join(', ')}.` }
  const r = await cargar(db, input.folio)
  if (r.error) return { ok: false, message: r.error }
  const { cot, cliente } = r
  if (!['aceptada', 'terminada'].includes(cot.estado)) {
    return { ok: false, message: `La #${cot.numero} está "${ESTADO_ETIQUETA[cot.estado] || cot.estado}". Las fases solo aplican a trabajos aceptados; primero cámbiala a aceptada.` }
  }
  const now = new Date().toISOString()
  const historial = Array.isArray(cot.faseHistorial) ? [...cot.faseHistorial] : []
  const ultima = historial[historial.length - 1]
  if (!ultima || ultima.fase !== faseId) historial.push({ fase: faseId, at: now })
  const token = cot.seguimientoToken || nuevoToken()
  const patch = {
    fase: faseId, faseHistorial: historial, seguimientoToken: token, updatedAt: now,
    ...(faseId === 'entregado' ? { entregaAt: now } : {}),
  }
  await db.collection('cotizaciones').doc(cot.id).set(patch, { merge: true })
  const url = urlSeguimiento(token)
  const mensaje = mensajeFase(cot, cliente, faseId, url)
  return {
    ok: true,
    anterior: cot.fase || null,
    cotizacion: { ...cot, ...patch },
    seguimiento: url,
    avisoWhatsApp: urlWhatsApp(cliente && cliente.telefono, mensaje),
    mensaje,
  }
}

// Igual que deleteCotizaciones(): borra la cotización y sus 2 pagos automáticos.
async function eliminarCotizacion(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const r = await cargar(db, input.folio)
  if (r.error) return { ok: false, message: r.error }
  const cot = r.cot
  const pagos = await pagosDe(db, cot.id)
  const auto = [initialDepositId(cot.id), finalPaymentId(cot.id)]
  const manuales = pagos.filter(p => !auto.includes(p.id))
  if (input.confirmar !== true) {
    return {
      ok: false, code: 'CONFIRM',
      message: `Vas a eliminar la cotización #${cot.numero} de ${cot.clienteNombre || 'cliente'} (${ESTADO_ETIQUETA[cot.estado] || cot.estado}, total ${clp(cot.total)}).` +
        (manuales.length ? ` Tiene ${manuales.length} ingreso(s) manual(es) vinculados que NO se borran.` : '') +
        ' Esta acción no se puede deshacer. Confirma con el usuario y vuelve a llamar con confirmar=true.',
    }
  }
  await db.collection('cotizaciones').doc(cot.id).delete()
  for (const id of auto) await db.collection('pagos').doc(id).delete()
  return { ok: true, cotizacion: cot, ingresosManuales: manuales.length }
}

module.exports = {
  FASES,
  faseLabel,
  calcularTotales,
  buscarPorFolio,
  cargar,
  verCotizacion,
  modificarCotizacion,
  cambiarEstado,
  cambiarFase,
  eliminarCotizacion,
}
