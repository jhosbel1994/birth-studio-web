import { nestearPiezas } from './nestingLetras.js'

export const PLANCHA = { ancho: 1222, alto: 2444 }
export const BANCADA = { ancho: 1300, alto: 900 }
export const num = (value) => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0
export const suma = (vals) => vals.reduce((a, b) => a + num(b), 0)

export function precioSobreCosto(costo, porcentaje) {
  const costoCLP = Math.ceil(num(costo))
  const precio = Math.ceil(costoCLP * (100 + num(porcentaje)) / 100)
  const ganancia = precio - costoCLP
  return { precio, ganancia, margen: precio ? 100 * ganancia / precio : 0 }
}

export function costoJornadas(datos, tarifa) {
  return num(datos.diasPropios) * num(datos.tarifaPropia ?? tarifa)
    + num(datos.diasEmpleado) * num(datos.tarifaEmpleado ?? tarifa)
}

export function estimarCompra(piezas, plancha, bancada, separacion, cortePrevio) {
  if (!piezas.length) return null
  const margen = num(cortePrevio)
  const sep = num(separacion)
  const a = num(plancha.ancho)
  const b = num(plancha.alto)
  const x = num(bancada.ancho)
  const y = num(bancada.alto)
  if (Math.min(a, b, x, y) <= margen * 2) return null
  const formatos = []
  // Paños de ancho o largo uniforme, precortados en tiras rectas.
  // Se prueban ambas orientaciones y tres repartos; no es un óptimo por contorno.
  for (const [ladoFijo, ladoPartido] of [[a,b],[b,a]]) {
    for (const [mesaFija, mesaPartida] of [[x,y],[y,x]]) {
      if (ladoFijo > mesaFija) continue
      const nMin = Math.ceil(ladoPartido / mesaPartida)
      for (let n = nMin; n <= Math.min(nMin + 2, 20); n++) {
        const alto = Math.min(mesaPartida, Math.floor((ladoPartido - (n - 1) * margen) / n))
        if (alto <= margen * 2) continue
        const { mesas, piezasGigantes } = nestearPiezas(piezas, ladoFijo - margen * 2, alto - margen * 2, sep)
        formatos.push({ mesas, piezasGigantes, paneles: mesas.length, planchas: Math.ceil(mesas.length / n), porPlancha: n, ancho: ladoFijo, alto, usableAncho: ladoFijo - margen * 2, usableAlto: alto - margen * 2 })
      }
    }
  }
  formatos.sort((p,q) => p.piezasGigantes.length - q.piezasGigantes.length || p.planchas - q.planchas || p.paneles * p.alto * p.ancho - q.paneles * q.alto * q.ancho)
  return formatos[0] ?? null
}

export function consumoLed({ tipo, tramos, separacion, watts, capacidadFuente, cargaPct, pack, recuento }) {
  const recorridos = tramos.filter(n => n > 0)
  const distancia = num(separacion)
  const cantidad = num(recuento)
  if (tipo === 'calugas' && cantidad > 0 && !Number.isSafeInteger(cantidad)) return null
  if (!cantidad && (!recorridos.length || (tipo === 'calugas' && !distancia))) return null
  const totalMetros = suma(recorridos)
  const unidades = cantidad || (tipo === 'calugas' ? recorridos.reduce((n, m) => n + Math.ceil(m * 100 / distancia), 0) : totalMetros)
  const consumo = num(watts) > 0 ? unidades * num(watts) : null
  const disponible = num(capacidadFuente) * Math.min(100,num(cargaPct)) / 100
  return { ...(cantidad ? { recuento:true } : {}), unidades, consumo, fuentes: consumo && disponible ? Math.ceil(consumo / disponible) : null, paquetes: num(pack) ? Math.ceil(unidades / num(pack)) : null }
}

export function descripcionComercialLetrero(tipo, anchoCm, altoCm) {
  const base = tipo === 'luz' ? 'Letrero corpóreo con caja de luz' : 'Letrero corpóreo sin caja de luz'
  if (!num(anchoCm) || !num(altoCm)) return base
  const metros = cm => (num(cm)/100).toLocaleString('es-CL', { maximumFractionDigits: 3 })
  return `${base} · ${metros(anchoCm)} × ${metros(altoCm)} m`
}

export function crearLineasCosteo(tipo, precio, instalacion, descripcion) {
  return [
    { descripcion: descripcion?.trim() || descripcionComercialLetrero(tipo), cantidad: 1, precioUnitario: precio, total: precio },
    ...(instalacion > 0 ? [{ descripcion: 'Instalación de letrero', cantidad: 1, precioUnitario: instalacion, total: instalacion }] : []),
  ]
}

export function evaluarPresupuesto({ precioM2, area, costo, porcentaje, costoFijo = 0 }) {
  const precioReferencia = Math.round(num(area) * num(precioM2))
  const costoMaximo = Math.floor(precioReferencia * 100 / (100 + num(porcentaje)))
  const diferencial = costoMaximo - Math.ceil(num(costo))
  const ventaMinima = precioSobreCosto(costo, porcentaje).precio
  const precioSugerido = Math.max(precioReferencia, ventaMinima)
  const costoReal = Math.ceil(num(costo))
  return { precioReferencia, costoMaximo, diferencial, ventaMinima, precioSugerido,
    saldoMaterial: costoMaximo - Math.ceil(num(costoFijo)),
    gananciaSugerida: precioSugerido - costoReal,
    recargoReferencia: costoReal ? 100 * (precioReferencia - costoReal) / costoReal : null }
}

export function medidaEnCm(texto, unidad) {
  const raw = String(texto ?? '').trim()
  if (!/^(?:\d+(?:[,.]\d*)?|[,.]\d+)$/.test(raw)) return 0
  return num(raw.replace(',','.')) * (unidad === 'm' ? 100 : 1)
}
