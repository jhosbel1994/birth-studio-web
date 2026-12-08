// Gestión de clientes para el MCP: buscar (agenda de contactos), crear,
// modificar y eliminar. Usa la MISMA colección 'clientes' y los MISMOS campos
// que la web (nombre, apellido, empresa, rut, direccion, correo, telefono, notas).

const crypto = require('node:crypto')
const { getAdminDb } = require('../cotizaciones/firebase-repository.cjs')
const { texto, leerColeccion, leerDoc, normalizeSearch, normalizeRut, urlWhatsApp } = require('./util.cjs')

const CAMPOS = ['nombre', 'apellido', 'empresa', 'rut', 'direccion', 'correo', 'telefono', 'notas']
const LIMITES = { nombre: 120, apellido: 120, empresa: 160, rut: 20, direccion: 240, correo: 160, telefono: 40, notas: 1000 }

function nombreCompleto(c) {
  return [c.nombre, c.apellido].filter(Boolean).join(' ').trim() || c.empresa || '(sin nombre)'
}

function soloDigitos(v) {
  return String(v || '').replace(/\D/g, '')
}

// Coincidencia flexible: nombre, apellido, empresa, correo, RUT o teléfono.
function coincide(c, q) {
  const t = normalizeSearch(q)
  if (!t) return true
  const base = normalizeSearch(`${c.nombre || ''} ${c.apellido || ''} ${c.empresa || ''} ${c.correo || c.email || ''} ${c.direccion || ''}`)
  if (base.includes(t)) return true
  const dig = soloDigitos(q)
  if (dig.length >= 4 && soloDigitos(c.telefono).includes(dig)) return true
  const rut = normalizeRut(q)
  if (rut.length >= 6 && normalizeRut(c.rut).includes(rut)) return true
  return false
}

function validar(datos, parcial) {
  const errores = []
  const limpio = {}
  for (const campo of CAMPOS) {
    if (datos[campo] === undefined) continue
    const v = texto(datos[campo], 2000)
    if (v.length > LIMITES[campo]) errores.push(`${campo} (máximo ${LIMITES[campo]} caracteres)`)
    limpio[campo] = campo === 'correo' ? v.toLowerCase() : v
  }
  if (limpio.correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpio.correo)) errores.push('correo (formato inválido)')
  if (!parcial && !limpio.nombre && !limpio.empresa) errores.push('nombre o empresa (al menos uno)')
  return { errores, limpio }
}

// Resuelve UN cliente por id o por texto. Devuelve { cliente } o { error, candidatos }.
async function resolverCliente(db, { id, cliente } = {}) {
  if (id) {
    const c = await leerDoc(db, 'clientes', id)
    return c ? { cliente: c } : { error: `No existe un cliente con id ${id}.` }
  }
  const q = texto(cliente)
  if (!q) return { error: 'Indica el id o el nombre/empresa/teléfono del cliente.' }
  const todos = await leerColeccion(db, 'clientes')
  const t = normalizeSearch(q)
  const exactos = todos.filter(c =>
    normalizeSearch(nombreCompleto(c)) === t || normalizeSearch(c.nombre) === t || normalizeSearch(c.empresa) === t)
  const candidatos = exactos.length ? exactos : todos.filter(c => coincide(c, q))
  if (candidatos.length === 1) return { cliente: candidatos[0] }
  if (!candidatos.length) return { error: `No encontré clientes que coincidan con "${q}".` }
  return { error: `Hay ${candidatos.length} clientes que coinciden con "${q}". Indica cuál por su id.`, candidatos }
}

async function buscarClientes(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const limite = Math.min(Math.max(parseInt(input.limite, 10) || 20, 1), 100)
  const [clientes, cotizaciones] = await Promise.all([
    leerColeccion(db, 'clientes'),
    input.incluir_cotizaciones === false ? Promise.resolve([]) : leerColeccion(db, 'cotizaciones'),
  ])
  const porCliente = new Map()
  for (const cot of cotizaciones) {
    if (!cot.clienteId) continue
    if (!porCliente.has(cot.clienteId)) porCliente.set(cot.clienteId, [])
    porCliente.get(cot.clienteId).push(cot)
  }
  let filas = clientes.filter(c => coincide(c, input.busqueda))
  if (input.id) filas = clientes.filter(c => c.id === input.id)
  filas.sort((a, b) => nombreCompleto(a).localeCompare(nombreCompleto(b), 'es-CL'))
  const total = filas.length
  const items = filas.slice(0, limite).map(c => {
    const cots = (porCliente.get(c.id) || [])
      .sort((a, b) => String(b.numero || '').localeCompare(String(a.numero || '')))
    return {
      id: c.id,
      nombre: nombreCompleto(c),
      empresa: c.empresa || '',
      rut: c.rut || '',
      correo: c.correo || c.email || '',
      telefono: c.telefono || '',
      direccion: c.direccion || c.ciudad || '',
      notas: c.notas || '',
      whatsapp: c.telefono ? urlWhatsApp(c.telefono) : '',
      cotizaciones: cots.map(x => ({ folio: `#${x.numero}`, estado: x.estado || 'por_aceptar', total: Number(x.total) || 0 })),
    }
  })
  return { ok: true, total, truncado: total > limite, items }
}

async function crearCliente(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const { errores, limpio } = validar(input, false)
  if (errores.length) return { ok: false, message: `Datos inválidos: ${errores.join('; ')}.` }

  // Antiduplicado: mismo RUT, mismo correo o mismo nombre+empresa.
  const todos = await leerColeccion(db, 'clientes')
  const dup = todos.find(c =>
    (limpio.rut && normalizeRut(c.rut) && normalizeRut(c.rut) === normalizeRut(limpio.rut))
    || (limpio.correo && String(c.correo || '').toLowerCase() === limpio.correo)
    || (normalizeSearch(nombreCompleto(c)) === normalizeSearch(nombreCompleto(limpio))
      && normalizeSearch(c.empresa) === normalizeSearch(limpio.empresa)))
  if (dup && input.permitir_duplicado !== true) {
    return { ok: false, code: 'DUPLICATE', message: `Ya existe un cliente parecido: ${nombreCompleto(dup)} (id ${dup.id}). Usa modificar_cliente o pasa permitir_duplicado=true.` }
  }

  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const data = { ...Object.fromEntries(CAMPOS.map(c => [c, ''])), ...limpio, id, origen: 'mcp', createdAt: now, updatedAt: now }
  await db.collection('clientes').doc(id).set(data)
  return { ok: true, cliente: data }
}

async function modificarCliente(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const r = await resolverCliente(db, { id: input.id, cliente: input.cliente })
  if (!r.cliente) return { ok: false, message: r.error, candidatos: r.candidatos }
  const { errores, limpio } = validar(input.cambios || {}, true)
  if (errores.length) return { ok: false, message: `Datos inválidos: ${errores.join('; ')}.` }
  if (!Object.keys(limpio).length) return { ok: false, message: 'No indicaste ningún cambio.' }
  const patch = { ...limpio, updatedAt: new Date().toISOString() }
  await db.collection('clientes').doc(r.cliente.id).set(patch, { merge: true })

  // Mantiene el nombre visible en sus cotizaciones (clienteNombre) al día.
  if (limpio.nombre !== undefined || limpio.apellido !== undefined) {
    const nuevo = { ...r.cliente, ...limpio }
    const snap = await db.collection('cotizaciones').where('clienteId', '==', r.cliente.id).get()
    for (const d of snap.docs) {
      await db.collection('cotizaciones').doc(d.id).set({ clienteNombre: nuevo.nombre || nombreCompleto(nuevo) }, { merge: true })
    }
  }
  return { ok: true, antes: r.cliente, cliente: { ...r.cliente, ...patch } }
}

async function eliminarCliente(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const r = await resolverCliente(db, { id: input.id, cliente: input.cliente })
  if (!r.cliente) return { ok: false, message: r.error, candidatos: r.candidatos }
  const snap = await db.collection('cotizaciones').where('clienteId', '==', r.cliente.id).get()
  const nCot = snap.docs.length
  if (input.confirmar !== true) {
    return {
      ok: false, code: 'CONFIRM',
      message: `Vas a eliminar al cliente ${nombreCompleto(r.cliente)} (id ${r.cliente.id})` +
        (nCot ? `, que tiene ${nCot} cotización(es); estas NO se borran pero quedarán sin ficha de cliente` : '') +
        '. Confirma con el usuario y vuelve a llamar con confirmar=true.',
    }
  }
  await db.collection('clientes').doc(r.cliente.id).delete()
  return { ok: true, cliente: r.cliente, cotizacionesHuerfanas: nCot }
}

module.exports = {
  buscarClientes,
  crearCliente,
  modificarCliente,
  eliminarCliente,
  resolverCliente,
  nombreCompleto,
  CAMPOS,
}
