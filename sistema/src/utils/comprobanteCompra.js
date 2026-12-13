export const AVISO_COMPROBANTE = 'Documento no tributario. Este comprobante no es válido como boleta ni factura en ninguna instancia y no las reemplaza.'
export const NOTA_COMPROBANTE = 'El monto corresponde al neto cotizado. Este documento no acredita un pago.'

function monto(valor) {
  if (typeof valor !== 'number' && !(typeof valor === 'string' && /^\d+$/.test(valor.trim()))) return null
  const numero = Number(valor)
  return Number.isSafeInteger(numero) && numero >= 0 ? numero : null
}

export function netoComprobante(cotizacion) {
  const { total, iva, subtotal, traslado, conIva } = cotizacion
  const t = monto(total), i = monto(iva), s = monto(subtotal), tr = monto(traslado ?? 0)
  // Los totales guardados incluyen el traslado. No recalcular partidas ni IVA.
  if (t !== null && i !== null) return t >= i ? t - i : null
  if (t !== null && iva == null && conIva === false) return t
  if ((total != null && t === null) || (iva != null && i === null)) return null
  const base = s === null || tr === null ? null : s + tr
  return Number.isSafeInteger(base) ? base : null
}
