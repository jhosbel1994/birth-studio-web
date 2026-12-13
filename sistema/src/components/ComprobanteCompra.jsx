import { useEffect, useRef, useState } from 'react'
import { Download, X } from 'lucide-react'
import { clp } from '../utils/formatters'
import { opcionCliente } from '../utils/clienteIdentidad'
import { AVISO_COMPROBANTE, NOTA_COMPROBANTE, netoComprobante } from '../utils/comprobanteCompra'
import { generarComprobanteCompraPDF } from '../utils/pdf'

export default function ComprobanteCompra({ cotizacion, cliente, onClose }) {
  const dialogo = useRef(null)
  const [error, setError] = useState('')
  const [descargando, setDescargando] = useState(false)
  const neto = netoComprobante(cotizacion)
  const nombre = opcionCliente(null, cotizacion)
  const destinatario = nombre === '—' ? opcionCliente(cliente, cotizacion) : nombre
  useEffect(() => {
    const elemento = dialogo.current
    elemento.showModal()
    return () => elemento.close()
  }, [])

  async function descargar() {
    setDescargando(true)
    setError('')
    try {
      await generarComprobanteCompraPDF(cotizacion, destinatario)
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
          <p>{NOTA_COMPROBANTE}</p>
        </div>
        <dl className="space-y-3 font-dm">
          <div>
            <dt className="text-xs text-on-surface-variant">Cliente</dt>
            <dd className="break-words text-sm">{destinatario}</dd>
          </div>
          <div className="rounded-md border border-gray-200 bg-gray-50 p-3">
            <dt className="text-sm text-on-surface-variant">Monto neto de la cotización</dt>
            <dd className="break-words font-barlow text-2xl font-bold">{neto === null ? 'No disponible' : clp(neto)}</dd>
          </div>
        </dl>
        {neto === null && <p className="text-sm text-red-700">Revisa los importes de esta cotización antes de descargar el comprobante.</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button type="button" disabled={descargando || neto === null} onClick={descargar}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-on-surface p-2 text-sm font-semibold text-white disabled:opacity-50">
          <Download size={16} /> {descargando ? 'Generando PDF…' : 'Descargar comprobante PDF'}
        </button>
      </div>
    </dialog>
  )
}
