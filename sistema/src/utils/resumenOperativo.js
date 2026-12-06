const amount = value => Number(value) || 0
const esBirth = value => value.ambito !== 'personal'

export function resumenOperativo(cotizaciones, pagos, gastos, fechaLocal) {
  const mes = fechaLocal.slice(0, 7)
  const pagoPorCotizacion = new Map()
  let ingresos = 0
  for (const p of pagos.filter(esBirth)) {
    if (p.fecha?.startsWith(mes)) ingresos += amount(p.monto)
    if (p.cotizacionId) pagoPorCotizacion.set(p.cotizacionId, (pagoPorCotizacion.get(p.cotizacionId) || 0) + amount(p.monto))
  }
  const egresos = gastos.filter(g => esBirth(g) && g.fecha?.startsWith(mes)).reduce((s, g) => s + amount(g.monto), 0)
  const enCurso = cotizaciones.filter(c => c.estado === 'aceptada')
  const terminadas = cotizaciones.filter(c => c.estado === 'terminada')
  const porCobrar = [...enCurso, ...terminadas]
    .map(c => ({ cotizacion: c, saldo: Math.max(0, amount(c.total) - (pagoPorCotizacion.get(c.id) || 0)) }))
    .filter(c => c.saldo > 0)
    .sort((a, b) => b.saldo - a.saldo)
  const entregas = enCurso.filter(c => /^\d{4}-\d{2}-\d{2}/.test(c.fechaEntrega))
    .sort((a, b) => a.fechaEntrega.localeCompare(b.fechaEntrega))
  return {
    porAceptar: cotizaciones.filter(c => c.estado === 'por_aceptar').length,
    enCurso: enCurso.length, terminadas: terminadas.length,
    porCobrar, saldo: porCobrar.reduce((s, c) => s + c.saldo, 0), entregas, ingresos, egresos,
  }
}
