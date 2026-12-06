const CLAVE = 'birth:costeo-letras:borrador'
const VERSION = 1

export function leerBorradorCosteo(storage) {
  try {
    const data = JSON.parse((storage ?? globalThis.sessionStorage).getItem(CLAVE))
    return data?.version === VERSION && data.borrador && typeof data.borrador === 'object'
      && !Array.isArray(data.borrador) ? data.borrador : null
  } catch { return null }
}

export function guardarBorradorCosteo(borrador, storage) {
  try {
    (storage ?? globalThis.sessionStorage).setItem(CLAVE, JSON.stringify({version:VERSION,borrador}))
    return true
  } catch { return false }
}

export function borrarBorradorCosteo(storage) {
  try { (storage ?? globalThis.sessionStorage).removeItem(CLAVE) } catch { /* storage no disponible */ }
}
