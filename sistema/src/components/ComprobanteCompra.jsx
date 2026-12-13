import { useEffect, useRef, useState } from 'react'
import { Download, X } from 'lucide-react'
import { clp } from '../utils/formatters'
import { opcionCliente } from '../utils/clienteIdentidad'
import { AVISO_COMPROBANTE, pagoParaComprobante } from '../utils/comprobanteCompra'
import { generarComprobanteCompraPDF } from '../utils/pdf'
import { cargarPagosCotizacion } from '../utils/storage'

export default function ComprobanteCompra({ cotizacion, cliente, onClose, onFinanzas }) {
  const dialogo = useRef(null)
  const [error, setError] = useState('')
  const [descargando, setDescargando] = useState(false)
  const [pagos, setPagos] = useState(null)
  const [errorCarga, setErrorCarga] = useState(false)
  const [seleccion, setSeleccion] = useState('')
  const [confirmado, setConfirmado] = useState(false)
  const opciones = (pagos || []).map(p => pagoParaComprobante(cotizacion.id, p)).filter(Boolean)
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.id.localeCompare(b.id))
  const pago = opciones.find(p => p.id === seleccion) || (opciones.length === 1 ? opciones[0] : null)
  const nombre = opcionCliente(null, cotizacion)
  const destinatario = nombre === '—' ? opcionCliente(cliente, cotizacion) : nombre
  useEffect(() => {
    const elemento = dialogo.current
    elemento.showModal()
    return () => elemento.close()
  }, [])

  useEffect(() => {
    let activo = true
    cargarPagosCotizacion(cotizacion.id)
      .then(items => { if (activo) setPagos(items) })
      .catch(() => { if (activo) setErrorCarga(true) })
    return () => { activo = false }
  }, [cotizacion.id])

  async function descargar() {
    if (!pago || (pago.automatico && !confirmado) || descargando) return
    setDescargando(true)
    setError('')
    try {
      const actual = (await cargarPagosCotizacion(cotizacion.id)).find(p => p.id === pago.id)
      const vigente = pagoParaComprobante(cotizacion.id, actual)
      if (!vigente || vigente.monto !== pago.monto || vigente.fecha !== pago.fecha || vigente.tipo !== pago.tipo || vigente.automatico !== pago.automatico) {
        setConfirmado(false)
        setError('El pago cambió. Cierra y abre el comprobante para revisar el registro actualizado.')
        return
      }
      await generarComprobanteCompraPDF(cotizacion, destinatario, actual, { confirmarAutomatico: confirmado })
    } catch {
      setError('No se pudo generar el PDF. Intenta de nuevo.')
    } finally {
      setDescargando(false)
    }
  }

  return (
    <dialog
      ref={dialogo}
      aria-labelledby="comprobante-compra-titulo"
      aria-describedby="comprobante-compra-aviso"
      onCancel={event => { event.preventDefault(); onClose() }}
      className="fixed inset-0 m-auto w-[calc(100%_-_24px)] max-w-md max-h-[85dvh] overflow-y-auto rounded-2xl bg-white text-on-surface shadow-2xl backdrop:bg-black/60 p-0"
    >
      <div className="flex items-start justify-between gap-3 border-b border-gray-200 p-4 sm:px-6">
        <div className="min-w-0">
          <p className="break-words text-xs font-dm text-on-surface-variant">Cotización #{cotizacion.numero}</p>
          <h2 id="comprobante-compra-titulo" className="font-barlow text-2xl font-bold">Comprobante de compra</h2>
        </div>
        <button type="button" aria-label="Cerrar comprobante" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded hover:bg-gray-100"><X size={19} /></button>
      </div>
      <div className="space-y-4 p-4 sm:p-6">
        <div id="comprobante-compra-aviso" className="space-y-1.5 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">{AVISO_COMPROBANTE}</p>
        </div>
        <dl className="space-y-3 font-dm">
          <div>
            <dt className="text-xs text-on-surface-variant">Cliente</dt>
            <dd className="break-words text-sm">{destinatario}</dd>
          </div>
        </dl>
        {errorCarga ? <p role="alert" className="text-sm text-red-700">No pude consultar los pagos. Revisa tu conexión y vuelve a abrir el comprobante.</p> : pagos === null ? (
          <p role="status" className="text-sm">Consultando pagos…</p>
        ) : opciones.length === 0 ? (
          <p className="text-sm">No hay pagos registrados para esta cotización. Si el cliente ya pagó, regístralo en <button type="button" onClick={onFinanzas} className="font-semibold underline">Finanzas</button>.</p>
        ) : (
          <>
            {opciones.length > 1 && <label className="block text-sm font-dm">
              Pago que quieres acreditar
              <select value={seleccion} onChange={e => { setSeleccion(e.target.value); setConfirmado(false); setError('') }}
                className="mt-1 min-h-11 w-full rounded-md border border-gray-300 bg-white px-2">
                <option value="">Selecciona un pago</option>
                {opciones.map(p => <option key={p.id} value={p.id}>{p.fechaVisible} · {p.tipo} · {clp(p.monto)}{p.automatico ? ' · Automático' : ''}</option>)}
              </select>
            </label>}
            {pago && <div className="rounded-md border border-gray-200 bg-gray-50 p-3">
              <p className="text-sm text-on-surface-variant">Monto recibido</p>
              <p className="break-words font-barlow text-2xl font-bold">{clp(pago.monto)}</p>
              <p className="text-sm">{pago.tipo} · {pago.fechaVisible}</p>
            </div>}
            {pago?.automatico && <label className="flex cursor-pointer items-start gap-2 rounded-md border border-gray-300 p-3 text-sm">
              <input type="checkbox" checked={confirmado} onChange={e => setConfirmado(e.target.checked)} className="mt-1 shrink-0" />
              <span>Este registro se generó automáticamente. Confirmo que recibí el monto indicado en esa fecha.</span>
            </label>}
          </>
        )}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button type="button" disabled={descargando || !pago || (pago.automatico && !confirmado)} onClick={descargar}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-on-surface p-2 text-sm font-semibold text-white disabled:opacity-50">
          <Download size={16} /> {descargando ? 'Generando PDF…' : 'Descargar comprobante PDF'}
        </button>
      </div>
    </dialog>
  )
}
