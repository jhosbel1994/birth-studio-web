import { useEffect, useRef, useState } from 'react'
import { clp } from '../../utils/formatters'
import { opcionCliente } from '../../utils/clienteIdentidad'
import { getClientes } from '../../utils/storage'
import { crearLineasCosteo, descripcionComercialLetrero } from '../../utils/costeoTaller'

const campo = 'mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900'
const boton = 'rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold hover:border-slate-700'
const titulo = 'text-xs font-semibold text-slate-700'

export default function PrepararCotizacionLetrero({ tipo, ancho, alto, precio, piso, instalacion, onClose, onContinuar }) {
  const dialog = useRef(null)
  const [descripcion, setDescripcion] = useState(() => descripcionComercialLetrero(tipo, ancho, alto))
  const [venta, setVenta] = useState(String(precio))
  const [agregarInstalacion, setAgregarInstalacion] = useState(false)
  const [modo, setModo] = useState('manual')
  const [nombre, setNombre] = useState('')
  const [empresa, setEmpresa] = useState('')
  const [clientes, setClientes] = useState(null)
  const [seleccion, setSeleccion] = useState('')
  const [error, setError] = useState(false)
  const [aceptaPiso, setAceptaPiso] = useState(false)

  useEffect(() => {
    const elemento = dialog.current
    if (!elemento.open) elemento.showModal()
    return () => { if (elemento.open) elemento.close() }
  }, [])

  useEffect(() => {
    if (modo !== 'existente' || clientes !== null) return
    let montado = true
    getClientes().then(rows => { if (montado) setClientes(rows) })
      .catch(() => { if (montado) setError(true) })
    return () => { montado = false }
  }, [modo, clientes])

  const existente = modo === 'existente' ? clientes?.find(c => c.id === seleccion) : null
  const cliente = modo === 'existente'
    ? existente && { id: existente.id, nombre: [existente.nombre, existente.apellido].filter(Boolean).join(' '), empresa: existente.empresa || '' }
    : nombre.trim() || empresa.trim() ? { nombre: nombre.trim(), empresa: empresa.trim() } : null
  const monto = Number(venta)
  const menor = monto > 0 && monto < piso
  const valido = Boolean(cliente && descripcion.trim() && Number.isSafeInteger(monto) && monto > 0 && monto <= 1000000000 && (!menor || aceptaPiso))
  const continuar = (e) => {
    e.preventDefault()
    if (!valido) return
    onContinuar({
      cliente,
      lineasCosteo: crearLineasCosteo(tipo, monto, agregarInstalacion ? instalacion : 0, descripcion),
      revisarDesdeCosteo: true,
      operacionCosteo: crypto.randomUUID(),
    })
  }

  return <dialog ref={dialog} aria-labelledby="preparar-letrero-titulo"
    className="m-auto w-[min(92vw,640px)] max-h-[90dvh] rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/45"
    onCancel={e => { e.preventDefault(); onClose() }}>
    <form onSubmit={continuar}>
      <header className="border-b border-slate-200 px-4 py-4 sm:px-6">
        <h2 id="preparar-letrero-titulo" className="text-xl font-semibold">Preparar cotización del letrero</h2>
        <p className="mt-1 text-sm text-slate-600">Revisa lo que verá el cliente. El desglose de fabricación queda en Costeo de letras.</p>
      </header>
      <div className="space-y-4 px-4 py-4 sm:px-6">
        <fieldset>
          <legend className="font-semibold">1. ¿Para quién es?</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={boton} aria-pressed={modo==='manual'} onClick={()=>setModo('manual')}>Escribir cliente</button>
            <button type="button" className={boton} aria-pressed={modo==='existente'} onClick={()=>{setError(false);setModo('existente')}}>Elegir registrado</button>
          </div>
          {modo==='manual' ? <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className={titulo}>Empresa o razón social<input className={campo} maxLength={140} value={empresa} onChange={e=>setEmpresa(e.target.value)} /></label>
            <label className={titulo}>Nombre o contacto<input className={campo} maxLength={120} value={nombre} onChange={e=>setNombre(e.target.value)} /></label>
          </div> : <label className={titulo+' mt-2 block'}>Cliente registrado<select className={campo} value={seleccion} onChange={e=>setSeleccion(e.target.value)}>
            <option value="">{error?'No se pudo cargar':clientes===null?'Cargando…':'Selecciona un cliente'}</option>
            {clientes?.map(c=> <option key={c.id} value={c.id}>{opcionCliente(c)}</option>)}
          </select></label>}
          {modo==='manual' && <p className="mt-2 text-xs text-slate-600">Con el nombre o la empresa basta. Esto no agrega un registro a tu base de clientes.</p>}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="font-semibold">2. Línea que verá el cliente</legend>
          <label className={titulo+' block'}>Descripción comercial<textarea className={campo} required maxLength={240} rows={2} value={descripcion} onChange={e=>setDescripcion(e.target.value)} /></label>
          <label className={titulo+' block'}>Precio de venta antes de IVA ($)<input className={campo} type="number" min="1" max="1000000000" step="1" required value={venta} onChange={e=>{setVenta(e.target.value);setAceptaPiso(false)}} /></label>
          {menor && <label className="flex items-start gap-2 rounded-md bg-amber-50 p-2 text-sm text-amber-900"><input type="checkbox" checked={aceptaPiso} onChange={e=>setAceptaPiso(e.target.checked)} /> Este precio queda por debajo de mi ganancia objetivo. Quiero continuar con este monto.</label>}
          {instalacion>0 && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={agregarInstalacion} onChange={e=>setAgregarInstalacion(e.target.checked)} /> Agregar instalación en otra línea ({clp(instalacion)} + IVA)</label>}
          <div className="rounded-md bg-slate-50 p-3 text-sm">
            <p className="break-words">{descripcion.trim() || 'Escribe una descripción'}</p>
            <p className="mt-1 font-semibold">{monto>0 ? clp(monto)+' + IVA' : 'Precio pendiente'}</p>
          </div>
        </fieldset>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-4 py-4 sm:px-6">
        <button type="button" className={boton} onClick={onClose}>Volver al costeo</button>
        <button type="submit" disabled={!valido} className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Revisar cotización</button>
        <p className="w-full text-right text-xs text-slate-600">Todavía no se guarda, no usa folio y no se envía.</p>
      </footer>
    </form>
  </dialog>
}
