export const AVISO_COMPROBANTE = 'Documento no tributario. Este comprobante no es válido como boleta ni factura y no las reemplaza.'

export function pagoParaComprobante(cotizacionId, pago) {
  if (!cotizacionId || !pago?.id || pago.cotizacionId !== cotizacionId) return null
  const valor = pago.monto
  if (typeof valor !== 'number' && !(typeof valor === 'string' && /^\d+$/.test(valor.trim()))) return null
  const monto = Number(valor)
  const fecha = typeof pago.fecha === 'string' ? pago.fecha.slice(0, 10) : ''
  if (!Number.isSafeInteger(monto) || monto <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null
  const fechaUtc = new Date(fecha + 'T00:00:00Z')
  if (!Number.isFinite(fechaUtc.getTime()) || fechaUtc.toISOString().slice(0, 10) !== fecha) return null
  const tipo = { anticipo: 'Anticipo', saldo: 'Saldo', parcial: 'Abono', abono: 'Abono' }[pago.tipo] || 'Pago'
  return {
    id: pago.id, monto, fecha, fechaVisible: fecha.split('-').reverse().join('-'), tipo,
    automatico: pago.automatico === true || ['cotizacion_aceptada', 'trabajo_terminado'].includes(pago.origen),
  }
}
