// Utilidades compartidas por los módulos de gestión del MCP.

const { normalizeSearch, normalizeRut } = require('../cotizaciones/domain.cjs')

const SEGUIMIENTO_BASE = process.env.SEGUIMIENTO_BASE_URL || 'https://www.bspublicidad.cl'

function clp(n) {
  return '$' + (Number(n) || 0).toLocaleString('es-CL')
}

function texto(value, max = 500) {
  return String(value == null ? '' : value).trim().replace(/\s+/g, ' ').slice(0, max)
}

function esFecha(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))
}

// Dígitos del teléfono en formato WhatsApp (Chile por defecto, igual que la web).
function telefonoWhatsApp(telefono) {
  const tel = String(telefono || '').replace(/\D/g, '')
  if (!tel) return ''
  return tel.startsWith('56') ? tel : `56${tel}`
}

function urlWhatsApp(telefono, mensaje) {
  const tel = telefonoWhatsApp(telefono)
  const q = mensaje ? `?text=${encodeURIComponent(mensaje)}` : ''
  return tel ? `https://wa.me/${tel}${q}` : `https://wa.me/${q}`
}

function urlSeguimiento(token) {
  return token ? `${SEGUIMIENTO_BASE}/api/seguimiento?t=${encodeURIComponent(token)}` : ''
}

function nuevoToken() {
  return require('node:crypto').randomUUID().replace(/-/g, '')
}

async function leerColeccion(db, nombre) {
  const snap = await db.collection(nombre).get()
  return snap.docs.map(doc => ({ ...doc.data(), id: doc.id }))
}

async function leerDoc(db, coleccion, id) {
  if (!id) return null
  const snap = await db.collection(coleccion).doc(String(id)).get()
  return snap.exists ? { ...snap.data(), id: snap.id || String(id) } : null
}

module.exports = {
  SEGUIMIENTO_BASE,
  clp,
  texto,
  esFecha,
  telefonoWhatsApp,
  urlWhatsApp,
  urlSeguimiento,
  nuevoToken,
  leerColeccion,
  leerDoc,
  normalizeSearch,
  normalizeRut,
}
