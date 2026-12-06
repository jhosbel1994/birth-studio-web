import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CATEGORIAS_COSTEO_LETRAS } from '../../data/costeoLetras'
import { getCosteoLetrasPrecios, saveCosteoLetrasPrecios, getParametrosCosteoLetras, saveParametrosCosteoLetras } from '../../utils/storage'
import { clp } from '../../utils/formatters'
import { parseSvgPiezas, escalarPiezas } from '../../utils/nestingLetras'
import { proporcionImagen } from '../../utils/pngArea'
import { PLANCHA, BANCADA, num, suma, costoJornadas, estimarCompra, consumoLed, evaluarPresupuesto, medidaEnCm } from '../../utils/costeoTaller'
import MesaCanvas from './MesaCanvas'
import PrepararCotizacionLetrero from './PrepararCotizacionLetrero'
import { leerBorradorCosteo, guardarBorradorCosteo } from '../../utils/borradorCosteo'

const extra = [
  { id: 'pvc_3', nombre: 'PVC espumado 3 mm', unidad: 'plancha' },
  { id: 'pvc_20', nombre: 'PVC espumado 20 mm', unidad: 'plancha' },
  { id: 'acm_3', nombre: 'ACM 3 mm', unidad: 'plancha' },
  { id: 'acero', nombre: 'Acero dulce', unidad: 'plancha' },
]
const materiales = [...CATEGORIAS_COSTEO_LETRAS[0].items.filter(i => i.unidad === 'plancha' && i.id !== 'canto_acr_2mm'), ...extra]
const corte = (id) => id.startsWith('acr_') ? 'Láser CO₂' : id === 'acero' ? 'Corte externo para acero' : 'Router o corte externo'
const instalacionIds = new Set(['flete_letras','flete_traslado','andamio','gasolina'])
const otros = CATEGORIAS_COSTEO_LETRAS.filter(c => ['insumos','servicios'].includes(c.id))
  .map(c => ({ ...c, items: c.items.filter(i => !instalacionIds.has(i.id)) }))
const sec = 'studio-surface p-4 md:p-5 space-y-4'
const input = 'block w-full rounded-lg border border-outline-variant/45 bg-white p-2 text-sm text-on-surface'
const grid = 'grid gap-3 grid-cols-2 lg:grid-cols-3'
const etiqueta = 'block text-xs font-semibold text-on-surface-variant'
const boton = 'rounded-lg border border-outline-variant/45 bg-white px-3 py-2 text-sm font-semibold hover:border-primary disabled:opacity-40'
const importante = 'w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40'
const nuevoMaterial = id => ({ id, pancho: PLANCHA.ancho, palto: PLANCHA.alto, mancho: BANCADA.ancho, malto: BANCADA.alto, compra: '', stock: '', consumo: '' })
const defaultsLuz = { frente: 'acr_opal_3mm', canto: 'acr_3mm', fondo: 'trov_10mm_real' }
const defaultsPlano = { frente: 'trov_10mm_real', canto: '', fondo: '' }
const dimsDefault = { ancho: '', alto: '', unidad: 'm', profundidad: 70, canto: '', separacion: 10, margen: 3 }
const ledDefault = { tipo: 'calugas', recuento: '', tramos: '', separacion: '', watts: '', voltaje: '', fuente: '', cargaPct: 80, pack: 200, cables: '', otros: '' }
const fabDefault = { diasPropios: '', diasEmpleado: '', luz: '', agua: '', maquina: '', gasolina: '', indirectos: '' }
const insDefault = { diasPropios: '', diasEmpleado: '', traslado: '', equipos: '', fijacion: '', otros: '', precio: '' }
const blankPiece = () => ({ id: crypto.randomUUID(), ancho: '', alto: '', cantidad: 1 })

function Campo({ label, value, onChange, step = 'any', min = 0, placeholder, max }) {
  return <label className={etiqueta}>{label}<input className={input} type="number" value={value ?? ''} onChange={e => onChange(e.target.value)} {...{step,min,max,placeholder}} /></label>
}
function DimensionCampo({ label, value, onChange, readOnly = false, placeholder }) {
  return <label className={etiqueta}>{label}<input className={input} type="text" inputMode="decimal" lang="es-CL"
    value={value ?? ''} onChange={e=>onChange(e.target.value)} {...{ readOnly, placeholder }} /></label>
}

function Select({ label, value, onChange, children }) {
  return <label className={etiqueta}>{label}<select className={input} aria-label={label} value={value} onChange={e => onChange(e.target.value)}>{children}</select></label>
}
function Vinculo({label, value}) {
  return <div className="flex flex-wrap justify-between gap-x-3 py-1 text-sm"><span>{label}</span><span className="font-semibold tabular-nums">{value}</span></div>
}
function etapa(n, titulo) {
  return <h2 className="text-lg font-semibold">{n}. {titulo}</h2>
}
function Aviso({ children }) {
  return <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{children}</p>
}
function pasoCampos(config, datos, setDatos) {
  return config.map(([id, label, min, step]) => <Campo key={id} label={label} value={datos[id]} min={min} step={step} onChange={value => setDatos(s => ({ ...s, [id]: value }))} />)
}
function subtotalItem(item, estado, precios) {
  return estado?.activo ? Math.ceil(num(estado.cantidad)*num(precios[item.id] ?? item.precio)) : 0
}
function FilaCosto({ item, estado, precio, onToggle, onCantidad, onPrecio }) {
  const subtotal = subtotalItem(item, estado, { [item.id]: precio })

  return (
    <div className={`grid gap-2 border-b border-white/50 px-3 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_82px_118px_105px] sm:items-center ${estado?.activo ? 'bg-white/35' : ''}`}>
      <label className="flex min-w-0 cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          checked={Boolean(estado?.activo)}
          onChange={(event) => onToggle(event.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
        />
        <span className="min-w-0">
          <span className="block text-sm font-medium leading-tight text-on-surface">{item.nombre}</span>
          <span className="mt-0.5 block text-[11px] text-on-surface-variant">
            {item.unidad}{item.nota ? ` · ${item.nota}` : ''}
          </span>
        </span>
      </label>

      <label className="flex items-center gap-1 sm:block">
        <span className="w-20 text-[10px] uppercase text-on-surface-variant sm:hidden">Cantidad</span>
        <input
          type="number"
          min="0"
          step="0.01"
          value={estado?.cantidad ?? ''}
          onChange={(event) => onCantidad(event.target.value)}
          disabled={!estado?.activo}
          placeholder="0"
          aria-label={`Cantidad de ${item.nombre}`}
          className="h-9 w-full rounded-lg border border-white/70 bg-white/70 px-2 text-center text-sm tabular-nums focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-45"
        />
      </label>

      <label className="flex items-center gap-1 rounded-lg border border-white/70 bg-white/70 px-2">
        <span className="text-xs text-on-surface-variant">$</span>
        <input
          type="number"
          min="0"
          step="1"
          value={precio ?? ''}
          onChange={(event) => onPrecio(event.target.value)}
          aria-label={`Precio de ${item.nombre}`}
          className="h-9 min-w-0 flex-1 bg-transparent text-right text-sm tabular-nums focus:outline-none"
        />
      </label>

      <div className="flex items-center justify-between sm:block sm:text-right">
        <span className="text-[10px] uppercase text-on-surface-variant sm:hidden">Subtotal</span>
        <span className={`font-barlow text-base font-bold tabular-nums ${subtotal > 0 ? 'text-on-surface' : 'text-on-surface-variant/50'}`}>
          {subtotal > 0 ? clp(subtotal) : '—'}
        </span>
      </div>
    </div>
  )
}

function CategoriaCostos({ categoria, estados, precios, onToggle, onCantidad, onPrecio }) {
  const subtotal = categoria.items.reduce(
    (suma, item) => suma + subtotalItem(item, estados[item.id], precios),
    0,
  )

  return (
    <section className="studio-surface overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-white/50 bg-white/45 px-4 py-3">
        <div>
          <h2 className="font-barlow text-base font-bold uppercase tracking-wide text-on-surface">{categoria.nombre}</h2>
          <p className="text-[11px] text-on-surface-variant">Selecciona lo que utilizarás y ajusta cantidad o precio.</p>
        </div>
        <span className="shrink-0 font-barlow text-lg font-bold tabular-nums text-on-surface">{clp(subtotal)}</span>
      </div>
      <div>
        {categoria.items.map((item) => (
          <FilaCosto
            key={item.id}
            item={item}
            estado={estados[item.id]}
            precio={precios[item.id] ?? item.precio}
            onToggle={(activo) => onToggle(item, activo)}
            onCantidad={(cantidad) => onCantidad(item.id, cantidad)}
            onPrecio={(precio) => onPrecio(item.id, precio)}
          />
        ))}
      </div>
    </section>
  )
}

const nuevoBorrador = () => ({
  tipo:'luz', modo:'desglose', costosDirectos:{luz:'',plano:''}, dims:dimsDefault,
  recetas:{luz:defaultsLuz,plano:defaultsPlano}, manual:[blankPiece()], vector:null, archivo:'', aspecto:0,
  configPorTipo:{luz:{},plano:{}}, led:ledDefault, fabPorTipo:{luz:fabDefault,plano:fabDefault},
  ins:insDefault, incluyeIns:false, porcentaje:60, ajustesPrecio:{}, estadosPorTipo:{luz:{},plano:{}},
  verificacionTaller:{luz:{planchas:false,iluminacion:false},plano:{planchas:false,iluminacion:false}},
})

export default function CosteoLetrasPanel() {
  const navigate = useNavigate()
  const [borrador, setBorrador] = useState(()=>({...nuevoBorrador(), ...leerBorradorCosteo()}))
  const [borradorDisponible, setBorradorDisponible] = useState(true)
  const setCampo = campo => value => setBorrador(s=>({...s,[campo]:typeof value==='function'?value(s[campo]):value}))
  const { tipo, modo, costosDirectos, dims, recetas, manual, vector, archivo, aspecto, configPorTipo,
    led, fabPorTipo, ins, incluyeIns, porcentaje, ajustesPrecio, estadosPorTipo, verificacionTaller } = borrador
  const setTipo=setCampo('tipo'), setModo=setCampo('modo'), setCostosDirectos=setCampo('costosDirectos'),
    setDims = value => { invalidarMedidas(); setCampo('dims')(value) }, setRecetas=setCampo('recetas'), setManual=setCampo('manual'), setVector=setCampo('vector'),
    setArchivo=setCampo('archivo'), setAspecto=setCampo('aspecto'), setConfigPorTipo=setCampo('configPorTipo'),
    setLed=setCampo('led'), setFabPorTipo=setCampo('fabPorTipo'), setIns=setCampo('ins'),
    setIncluyeIns=setCampo('incluyeIns'), setPorcentaje=setCampo('porcentaje'), setEstadosPorTipo=setCampo('estadosPorTipo')
  const costoDirecto = costosDirectos[tipo]
  const receta = recetas[tipo]
  const configMaterial = configPorTipo[tipo], fab = fabPorTipo[tipo], estados = estadosPorTipo[tipo]
  const setConfigMaterial = update => setConfigPorTipo(s=>({...s,[tipo]:update(s[tipo])}))
  const setFab = update => setFabPorTipo(s=>({...s,[tipo]:update(s[tipo])}))
  const setEstados = update => setEstadosPorTipo(s=>({...s,[tipo]:update(s[tipo])}))
  const verificacion = verificacionTaller[tipo]
  const setVerificacion = (id,confirmada) => setCampo('verificacionTaller')(s=>({...s,[tipo]:{...s[tipo],[id]:confirmada}}))
  const invalidarMedidas = () => setCampo('verificacionTaller')({luz:{planchas:false,iluminacion:false},plano:{planchas:false,iluminacion:false}})
  const [errorArchivo, setErrorArchivo] = useState('')
  const [revisado, setRevisado] = useState(false)
  const [preparando, setPreparando] = useState(false)
  const [preciosCatalogo, setPreciosCatalogo] = useState({})
  const [parametros, setParametros] = useState({})
  const [edicionParametros, setEdicionParametros] = useState({})
  const [estadoParametros, setEstadoParametros] = useState('cargando')
  const configurado = { ...parametros, ...edicionParametros }
  const referencias = { luz:configurado.luz, plano:configurado.plano }
  useEffect(()=>{
    let vigente = true
    getParametrosCosteoLetras().then(datos=>{ if(vigente) {setParametros(datos);setEstadoParametros('listo')} })
      .catch(()=>{ if(vigente) setEstadoParametros('error') })
    return ()=>{vigente=false}
  },[])
  const guardarParametros = async () => {
    if (estadoParametros==='cargando' || estadoParametros==='guardando') return
    const cambios = Object.fromEntries(Object.entries(edicionParametros).map(([k,v])=>[k,num(v)]))
    if (!Object.keys(cambios).length) return
    setEstadoParametros('guardando')
    try { await saveParametrosCosteoLetras(cambios);setParametros(s=>({...s,...cambios}));setEdicionParametros({});setEstadoParametros('guardado') }
    catch { setEstadoParametros('error') }
  }
  const precios = { ...preciosCatalogo, ...ajustesPrecio }
  const [estado, setEstado] = useState('cargando')
  const fileVersion = useRef(0)
  const setPrecio = (id,valor) => setCampo('ajustesPrecio')(s=>({...s,[id]:valor}))
  useEffect(()=>{
    setBorradorDisponible(guardarBorradorCosteo(borrador))
  },[borrador])
  const nuevoCosteo = () => {
    if (!window.confirm('¿Empezar otro costeo? Se reemplazará el borrador de esta pestaña. No se borrarán cotizaciones.')) return
    ++fileVersion.current
    setBorrador(nuevoBorrador()); setRevisado(false); setErrorArchivo('')
  }
  const cambiarModo = v => { setModo(v); setRevisado(false) }
  useEffect(() => {
    let actual = true
    getCosteoLetrasPrecios().then(x => { if (actual) { setPreciosCatalogo(x); setEstado('listo') } })
      .catch(() => { if (actual) setEstado('error-carga') })
    return () => { actual = false }
  }, [])
  const save = async () => {
    if (estado === 'cargando' || estado === 'error-carga' || estado === 'guardando') return
    setEstado('guardando')
    try {
      const modificados=Object.fromEntries(Object.entries(ajustesPrecio).filter(([,v])=>v!==undefined&&v!=='').map(([id,v])=>[id,num(v)]))
      if (Object.keys(modificados).length) await saveCosteoLetrasPrecios(modificados)
      setPreciosCatalogo(s=>({...s,...modificados})); setEstado('guardado')
    }
    catch { setEstado('error-guardado') }
  }
  const cambiarTipo = v => {
    setTipo(v); setRevisado(false)
  }
  const usarArchivo = async (file) => {
    const token = ++fileVersion.current
    invalidarMedidas()
    setErrorArchivo(''); setVector(null); setAspecto(0); setArchivo('')
    if (!file) return
    if (file.size > 2_000_000) { setErrorArchivo('Usa un archivo de hasta 2 MB.'); return }
    try {
      if (/\.svg$/i.test(file.name)) {
        const info = parseSvgPiezas(await file.text())
        if (token !== fileVersion.current) return
        setVector(info)
        if (info.bboxUnion.width) setAspecto(info.bboxUnion.height / info.bboxUnion.width)
      } else {
        const info = await proporcionImagen(file)
        if (token !== fileVersion.current) return
        setAspecto(info.aspecto)
      }
      setArchivo(file.name)
    } catch (e) { if (token === fileVersion.current) setErrorArchivo(e.message || 'No se pudo leer el archivo.') }
  }
  const unidad = dims.unidad ?? 'cm'
  const anchoCm = medidaEnCm(dims.ancho, unidad)
  const altoCm = aspecto && anchoCm ? anchoCm * aspecto : medidaEnCm(dims.alto, unidad)
  const enUnidad = (cm, u) => cm ? (u==='m' ? cm/100 : cm).toLocaleString('es-CL',{maximumFractionDigits:6,useGrouping:false}) : ''
  const altoMostrado = aspecto ? enUnidad(altoCm, unidad) : dims.alto
  const cambiarUnidad = siguiente => setDims(s=>({...s,unidad:siguiente,
    ancho:enUnidad(anchoCm,siguiente),alto:enUnidad(medidaEnCm(s.alto,unidad),siguiente)}))
  const medidasValidas = anchoCm>0 && altoCm>0 && anchoCm<=10000 && altoCm<=10000
  const area = medidasValidas ? anchoCm * altoCm / 10000 : 0
  const areaTexto = area ? area.toLocaleString('es-CL',{maximumFractionDigits:8})+' m²' : '—'
  const piezas = useMemo(() => {
    if (vector && anchoCm && anchoCm<=10000) return escalarPiezas(vector.piezas, anchoCm*10 / vector.bboxUnion.width)
    if (vector) return []
    return manual.flatMap(p => num(p.ancho) && num(p.alto) ? Array.from({ length: Math.min(200,Math.floor(num(p.cantidad))) }, (_,i) => ({
      id: p.id + i, wMm: num(p.ancho)*10, hMm: num(p.alto)*10, perimetroMm: 20 * (num(p.ancho)+num(p.alto)),
    })) : [])
  }, [vector, anchoCm, manual])
  const metrosCanto = num(dims.canto) || piezas.reduce((s,p) => s + p.perimetroMm, 0)/1000
  const grupos = useMemo(() => {
    const roles = Object.entries(receta).filter(([rol,id]) => id && (tipo === 'luz' || rol === 'frente'))
    const mapa = new Map()
    for (const [rol,id] of roles) {
      const grupo = mapa.get(id) || { roles: [], piezas: [] }
      grupo.roles.push(rol)
      if (rol === 'canto') {
        // Las caras/fondos se acomodan por pieza. Los cantos pueden requerir uniones:
        // aquí se empacan tiras manejables; el taller confirma uniones antes de fabricar.
        if (metrosCanto && num(dims.profundidad)) {
          let falta = Math.ceil(metrosCanto * 1000)
          for (let i=0; falta > 0 && i<400; i++) {
            const tramo = Math.min(600,falta); falta -= tramo
            grupo.piezas.push({ id: 'canto-'+i, wMm: tramo, hMm: num(dims.profundidad) })
          }
          grupo.cantoTruncado = falta > 0
        }
      } else grupo.piezas.push(...piezas.map(p => ({...p,id:rol+p.id})))
      mapa.set(id, grupo)
    }
    return [...mapa].map(([id,grupo]) => {
      const c = configMaterial[id] ?? nuevoMaterial(id)
      const plan = estimarCompra(grupo.piezas, { ancho:c.pancho, alto:c.palto }, { ancho:c.mancho, alto:c.malto }, dims.separacion, dims.margen)
      const completa = plan && !plan.piezasGigantes.length && !grupo.cantoTruncado
      const compra = c.compra !== '' ? Math.ceil(num(c.compra)) : completa ? Math.max(0,plan.planchas-Math.floor(num(c.stock))) : null
      const consumo = c.consumo !== '' ? num(c.consumo) : completa ? plan.planchas : null
      return { ...grupo, c, plan, compra, consumo, id }
    })
  }, [receta, tipo, metrosCanto, dims.profundidad, dims.separacion, dims.margen, piezas, configMaterial])
  const camposLed = led.tramos.split(/[;+\n]/).map(v => num(v.trim().replace(',','.')))
  const luces = tipo === 'luz' ? consumoLed({ ...led, tramos: camposLed, capacidadFuente:led.fuente }) : null
  const ledId = led.tipo === 'calugas' ? 'calugas_led_real' : 'cinta_led_2835'
  const faltanInsumos = otros.flatMap(c=>c.items).some(i=> estados[i.id]?.activo && num(estados[i.id]?.cantidad) > 0 && !num(precios[i.id]))
  const costoLuces = luces ? Math.ceil(luces.unidades * num(precios[ledId]) / Math.max(1,num(led.pack))) + num(luces.fuentes) * num(precios.fuente_led) + Math.ceil(num(led.cables) * num(precios.cable_electrico_rollo) / 100) + num(led.otros) : 0
  const faltan = grupos.some(g => g.compra == null || g.consumo == null || (g.consumo > 0 && !num(precios[g.id])))
  const luzPendiente = tipo === 'luz' && ((led.tipo==='calugas' && !num(led.recuento) && num(led.separacion)<7) || !luces?.fuentes || !luces?.paquetes || !num(led.voltaje) || !num(precios[ledId]) || !num(precios.fuente_led) || (num(led.cables)>0 && !num(precios.cable_electrico_rollo)))
  const costoMaterial = grupos.reduce((s,g) => s + Math.ceil(num(g.consumo) * num(precios[g.id])), 0)
  const compraMaterial = grupos.reduce((s,g) => s + num(g.compra) * num(precios[g.id]), 0)
  const costoInsumos = otros.flatMap(c => c.items).reduce((s,i) => s + subtotalItem(i,estados[i.id],precios),0)
  const costoTaller = costoJornadas(fab,configurado.jornadaFab) + suma([fab.luz,fab.agua,fab.maquina,fab.gasolina,fab.indirectos])
  const costoFab = modo === 'directo' ? num(costoDirecto) : costoMaterial + costoLuces + costoInsumos + costoTaller
  const costoIns = costoJornadas(ins,configurado.jornadaIns) + suma([ins.traslado,ins.equipos,ins.fijacion,ins.otros])
  const porcentajeAplicado = Math.max(60, num(porcentaje))
  const objetivos = Object.fromEntries(['luz','plano'].map(t => [
    t, evaluarPresupuesto({ precioM2:referencias[t], area, costo:t===tipo?costoFab:0, porcentaje:porcentajeAplicado, costoFijo:costoTaller }),
  ]))
  const objetivo = objetivos[tipo]
  const faltaJornal = ['Propios','Empleado'].some((p,i)=> num(fab['dias'+p])>0 && !num(fab[i===0?'tarifaPropia':'tarifaEmpleado'] ?? configurado.jornadaFab))
  const abrirCotizador = estadoComercial => {
    guardarBorradorCosteo(borrador)
    navigate('/cotizador', { state: estadoComercial })
  }
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_325px]">
      <div className="space-y-4 min-w-0" onChange={()=>setRevisado(false)}>
        <section className={sec}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            {etapa(1,'Define el letrero')}
            <button type="button" className={boton} onClick={nuevoCosteo}>Empezar otro costeo</button>
          </div>
          <p className="text-xs text-on-surface-variant" role="status">{borradorDisponible?'Borrador interno guardado en esta pestaña, con y sin luz.':'No se pudo guardar el borrador en esta pestaña.'}</p>
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Referencias y jornales privados</summary>
            <div className={grid+' mt-2'}>{pasoCampos([
              ['luz','Referencia con iluminación ($/m²)'],['plano','Referencia sin iluminación ($/m²)'],
              ['jornadaFab','Fabricación por persona/día ($)'],['jornadaIns','Instalación por persona/día ($)'],
            ],configurado,setEdicionParametros)}</div>
            <button type="button" className={boton+' mt-2'} disabled={!Object.keys(edicionParametros).length || estadoParametros==='cargando' || estadoParametros==='guardando'} onClick={guardarParametros}>Guardar parámetros privados</button>
            {estadoParametros==='guardado' && <p className="mt-2 text-xs" role="status">Parámetros privados guardados.</p>}
            {estadoParametros==='error' && <Aviso>No se pudieron cargar o guardar los parámetros privados.</Aviso>}
          </details>
          <div className={grid}>
            <Select label="Fabricación" value={tipo} onChange={cambiarTipo}><option value="luz">Con iluminación</option><option value="plano">Sin iluminación · plano</option></Select>
            <Select label="Cómo ingresar el costo" value={modo} onChange={cambiarModo}><option value="desglose">Calcular por insumos</option><option value="directo">Ingresar costo completo</option></Select>
            <Select label="Unidad de medidas" value={unidad} onChange={cambiarUnidad}>
              <option value="m">Metros (m)</option><option value="cm">Centímetros (cm)</option>
            </Select>
            <DimensionCampo label={`Ancho total (${unidad})`} value={dims.ancho} placeholder={unidad==='m'?'Ej. 4':'Ej. 400'} onChange={ancho => setDims(s => ({...s,ancho}))} />
            <DimensionCampo label={aspecto ? `Alto según archivo (${unidad})` : `Alto total (${unidad})`} value={altoMostrado} placeholder={unidad==='m'?'Ej. 1,5':'Ej. 150'} readOnly={Boolean(aspecto)} onChange={alto => setDims(s=>({...s,alto}))} />
            <div className="self-end rounded-md bg-slate-50 px-3 py-2 text-sm"><span>Área del letrero: </span><output aria-live="polite" className="font-bold">{areaTexto}</output></div>
          </div>
          {!medidasValidas && <p className="text-xs text-slate-600">Completa ambas medidas con números positivos, hasta 100 m. Puedes escribir coma o punto decimal.</p>}
          {modo === 'directo'
            ? <><Campo label="Costo completo de fabricación ($)" value={costoDirecto} onChange={c=>setCostosDirectos(s=>({...s,[tipo]:c}))} step="1" /><p className="text-xs text-on-surface-variant">Incluye materiales, tus jornadas, sueldo del empleado y gastos del taller. No incluye instalación.</p></>
            : <>
              <div className={grid}>
                {(tipo === 'luz' ? ['frente','canto','fondo'] : ['frente']).map(rol => <Select key={rol} label={{frente:'Material del frente',canto:'Material del canto',fondo:'Material del fondo'}[rol]} value={receta[rol]} onChange={id => { setVerificacion('planchas',false); setRecetas(s=>({...s,[tipo]:{...s[tipo],[rol]:id}})) }}>
                  {rol === 'fondo' && <option value="">Sin fondo / costo incluido aparte</option>}
                  {materiales.filter(i => rol === 'canto' ? ['pvc_3','acm_3','acero','acr_3mm','acr_negro_2mm'].includes(i.id) : true).map(i=><option key={i.id} value={i.id}>{i.nombre}</option>)}
                </Select>)}
              </div>
              {tipo === 'luz' && <div className={grid}>{pasoCampos([['profundidad','Profundidad del canto (mm)'],['canto','Metros de canto (opcional, reemplaza el estimado)']],dims,setDims)}</div>}
              <details className="rounded-lg border border-outline-variant/30 p-3">
                <summary className="cursor-pointer text-sm font-semibold">Usar un SVG o imagen de referencia (opcional)</summary>
                <label className={etiqueta+' mt-2'}>SVG a curvas para piezas; PNG/WebP solo para proporción<input type="file" accept=".svg,image/png,image/webp" className={input} onChange={e => usarArchivo(e.target.files?.[0])} /></label>
                {archivo && <button className={boton+' mt-2'} type="button" onClick={() => usarArchivo(null)}>Quitar {archivo}</button>}
                {errorArchivo && <Aviso>{errorArchivo}</Aviso>}
              </details>
              {!vector && <div className="space-y-2" onChange={invalidarMedidas}>
                <p className="text-sm font-semibold">Piezas para cortar <span className="font-normal text-on-surface-variant">· medidas aproximadas</span></p>
                {manual.map(p => <div key={p.id} className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
                  {['ancho','alto','cantidad'].map((k,i)=><Campo key={k} label={['Ancho pieza (cm)','Alto pieza (cm)','Cantidad'][i]} value={p[k]} step={i===2?'1':'any'} min={i===2?1:0} max={i===2?200:undefined} onChange={v=>setManual(xs=>xs.map(x=>x.id===p.id?{...x,[k]:v}:x))}/>)}
                  <button className={boton} disabled={manual.length===1} onClick={()=>{invalidarMedidas();setManual(xs=>xs.filter(x=>x.id!==p.id))}}>Quitar</button>
                </div>)}
                <button className={boton} disabled={manual.length>=10} onClick={()=>setManual(xs=>[...xs,blankPiece()])}>Añadir otro tamaño</button>
              </div>}
              {vector && <p className="text-sm text-on-surface-variant">{piezas.length} piezas a escala. Confirma que el SVG tenga un trazado por pieza y no incluya la caja de referencia.</p>}
            </>}
        </section>
        {modo === 'desglose' && <section className={sec}>
          {etapa(2,'Materiales, luces y taller')}
          <p className="text-xs text-slate-600">Los costos de compra se cargan desde tu catálogo privado. Si alguno está vacío, ingrésalo antes de usar el desglose.</p>
          <p className="text-sm text-on-surface-variant">La compra son planchas enteras. El consumo es lo que se cobra a este trabajo. Por defecto carga la plancha completa usada; descuenta un retal solo si puedes volver a ocuparlo. Usa costos netos donde el IVA sea recuperable.</p>
          <div className={grid} onChange={()=>setVerificacion('planchas',false)}>{pasoCampos([['separacion','Separación entre piezas (mm)'],['margen','Margen de paño / corte previo (mm)']],dims,setDims)}</div>
          {tipo === 'luz' && <Vinculo label={num(dims.canto)?'Canto ingresado':'Canto estimado (perímetro SVG o rectangular)'} value={metrosCanto ? metrosCanto.toFixed(2)+' m' : '—'} />}
          {grupos.map(({id,roles,c,plan,compra,consumo,cantoTruncado}) => {
            const mat = materiales.find(m=>m.id===id)
            const set = (k,v) => { setVerificacion('planchas',false); setConfigMaterial(s=>({...s,[id]:{...(s[id]??nuevoMaterial(id)),[k]:v}})) }
            return <div key={id} className="space-y-3 rounded-lg border border-outline-variant/40 p-3">
              <p className="font-semibold text-sm">{mat.nombre} <span className="text-xs font-normal text-on-surface-variant">· {roles.join(' + ')} · {corte(id)}</span></p>
              <div className={grid}>
                <Campo label="Costo por plancha ($)" value={precios[id]} onChange={v=>setPrecio(id,v)} step="1"/>
                <Campo label="Planchas enteras disponibles" value={c.stock} onChange={v=>set('stock',v)} step="1"/>
                <Campo label="Planchas a comprar (ajuste)" value={c.compra} onChange={v=>set('compra',v)} placeholder={compra ?? 'Sin estimar'} step="1"/>
                <Campo label="Planchas cargadas al trabajo (ajuste)" value={c.consumo} onChange={v=>set('consumo',v)} placeholder={consumo ?? 'Sin estimar'}/>
              </div>
              <Vinculo label="Comprar · cargo al trabajo" value={compra==null || consumo==null?'Pendiente':compra+' · '+consumo+' planchas'} />
              {plan && !plan.piezasGigantes.length && <Vinculo label="Paños enteros que sobran del formato" value={plan.planchas*plan.porPlancha-plan.paneles} />}
              {!plan && <Aviso>No hay distribución calculada. Agrega medidas de piezas o ingresa compra y consumo.</Aviso>}
              {(plan?.piezasGigantes.length > 0 || cantoTruncado) && <Aviso>{plan?.piezasGigantes.length || 0} piezas no caben en el formato elegido. Evalúa empalme o corte externo e ingresa compra y consumo manualmente.</Aviso>}
              {plan && <details><summary className="cursor-pointer text-sm font-semibold">{plan.paneles} paños usados · {plan.ancho} × {plan.alto} mm · hasta {plan.porPlancha} paños por plancha</summary>
                <p className="text-xs text-on-surface-variant py-2">Acomodo por rectángulos, solo orientativo. Las tiras de canto se estiman en tramos de hasta 60 cm; revisa uniones, curvas, sobrantes y orientación antes del corte.</p>
                <div className="grid sm:grid-cols-2 gap-3">{plan.mesas.slice(0,4).map((m,i)=><MesaCanvas key={i} mesa={m} mesaAncho={plan.usableAncho} mesaAlto={plan.usableAlto} indice={i}/>)}</div>
              </details>}
              <details><summary className="cursor-pointer text-xs font-semibold">Formato de compra y área útil de corte</summary><div className={grid+' mt-2'}>
                {[['pancho','Plancha ancho (mm)'],['palto','Plancha largo (mm)'],['mancho','Equipo ancho (mm)'],['malto','Equipo fondo (mm)']].map(([k,label])=><Campo key={k} label={label} value={c[k]} onChange={v=>set(k,v)} />)}
              </div><p className="mt-2 text-xs text-on-surface-variant">{id.startsWith('acr_') ? 'Valores iniciales de tu bancada.' : 'Ajusta a las medidas que admite el router o proveedor. No asignes PVC al láser CO₂.'}</p></details>
            </div>
          })}
          <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={verificacion.planchas}
            disabled={grupos.some(g=>g.compra==null || g.consumo==null)}
            onChange={e=>setVerificacion('planchas',e.target.checked)}/>
            {verificacion.planchas ? 'Planchas verificadas en taller' : 'Planchas estimadas. Marca solo si comprobaste corte, compra y retales en taller.'}
          </label>
          {tipo === 'luz' && <div className="space-y-3 rounded-lg border border-outline-variant/40 p-3" onChange={e=>{if(e.target.type!=='checkbox')setVerificacion('iluminacion',false)}}>
            <h3 className="font-semibold">{verificacion.iluminacion?'Iluminación verificada en taller':'Iluminación estimada'}</h3>
            <div className={grid}>
              <Select label="Tipo de LED" value={led.tipo} onChange={tipo=>setLed(s=>({...s,tipo,recuento:'',watts:'',pack:tipo==='calugas'?200:'',separacion:''}))}><option value="calugas">Caluga de 7 cm</option><option value="cinta">Cinta LED</option></Select>
              {led.tipo==='calugas' && pasoCampos([['separacion','Distancia centro a centro (cm)',7]],led,setLed)}
              {pasoCampos([['watts',led.tipo==='calugas'?'W por caluga (ficha)':'W por metro (ficha)'],['voltaje','Voltaje (V)'],['fuente','Potencia nominal por fuente (W)'],['cargaPct','Carga admitida por fuente (%)'],['pack',led.tipo==='calugas'?'Calugas por paquete':'Metros por rollo'],['cables','Cable (m)'],['otros','Conectores y otros ($)']],led,setLed)}
              <Campo label={led.tipo==='calugas'?'Calugas contadas en taller (opcional)':'Metros medidos en taller (opcional)'} value={led.recuento} step={led.tipo==='calugas'?'1':'any'} onChange={recuento=>setLed(s=>({...s,recuento}))}/>
              <Campo label={led.tipo==='calugas'?'Precio por paquete ($)':'Precio por rollo ($)'} value={precios[ledId]} onChange={v=>setPrecio(ledId,v)}/>
              <Campo label="Precio por fuente ($)" value={precios.fuente_led} onChange={v=>setPrecio('fuente_led',v)}/>
              <Campo label="Precio del rollo de cable de 100 m ($)" value={precios.cable_electrico_rollo} onChange={v=>setPrecio('cable_electrico_rollo',v)}/>
            </div>
            <label className={etiqueta}>Recorridos de LED por tramo, en metros (ej. 1,25 + 0,8 + 0,4)<input className={input} value={led.tramos} onChange={e=>setLed(s=>({...s,tramos:e.target.value}))}/></label>
            <p className="text-xs text-on-surface-variant">Mide por dentro de las letras según el ancho del trazo y la profundidad. El largo de la caluga no define su separación; si la cinta dice 14 W, confirma que sean por metro. La potencia calculada orienta la compra, no el cableado.</p>
            {!num(led.recuento) && num(led.separacion)>0 && led.tipo==='calugas' && num(led.separacion)<7 && <Aviso>Una caluga de 7 cm no cabe con esa separación. Revisa el modelo.</Aviso>}
            {luces && <><Vinculo label={luces.recuento?'Cantidad contada o medida':'Cantidad estimada'} value={led.tipo==='calugas'?luces.unidades+' calugas':luces.unidades.toFixed(2)+' m de cinta'} /><Vinculo label="Consumidos · compra entera" value={clp(costoLuces)+' · '+(luces.paquetes??'—')+' paquetes/rollos'} /><Vinculo label="Potencia y fuentes estimadas" value={luces.consumo==null?'Falta ficha':luces.consumo.toFixed(1)+' W · '+(luces.fuentes??'—')+' fuentes'} /></>}
            {luzPendiente && <Aviso>Iluminación incompleta. El resumen es preliminar hasta confirmar recorrido, ficha, unidad de compra y precios.</Aviso>}
            <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={verificacion.iluminacion}
              disabled={luzPendiente} onChange={e=>setVerificacion('iluminacion',e.target.checked)}/>
              Validé el recuento y la configuración de luces en taller.
            </label>
          </div>}
          <div className="space-y-2">
            <h3 className="font-semibold">Mano de obra y gastos de fabricación</h3>
            <p className="text-xs text-on-surface-variant">Puedes editar la tarifa de cada persona o usar el jornal de fabricación configurado. Incluye solo el gasto atribuible al trabajo para no duplicarlo.</p>
            <div className={grid}>{pasoCampos([['diasPropios','Tus días de fabricación'],['diasEmpleado','Días del empleado'],['tarifaPropia','Tu costo por día ($)'],['tarifaEmpleado','Costo diario del empleado ($)'],['luz','Electricidad ($)'],['agua','Agua ($)'],['maquina','Desgaste de máquina ($)'],['gasolina','Gasolina de fabricación ($)'],['indirectos','Otros gastos o impuestos no recuperables ($)']],{tarifaPropia:configurado.jornadaFab,tarifaEmpleado:configurado.jornadaFab,...fab},setFab)}</div>
          </div>
          <details>
            <summary className="cursor-pointer py-2 text-sm font-semibold">Cortes, fijaciones e insumos adicionales</summary>
            <div className="space-y-3">{otros.map(c=><CategoriaCostos key={c.id} categoria={c} estados={estados} precios={precios}
              onToggle={(i,activo)=>setEstados(s=>({...s,[i.id]:{activo,cantidad:s[i.id]?.cantidad??i.cantidadSugerida??1}}))}
              onCantidad={(id,cantidad)=>setEstados(s=>({...s,[id]:{...s[id],cantidad}}))} onPrecio={setPrecio} />)}</div>
          </details>
          <button className={boton} disabled={['guardando','cargando','error-carga'].includes(estado)} onClick={save}>{estado==='guardando'?'Guardando…':'Guardar precios base en catálogo'}</button>
          {estado==='guardado' && <p role="status" className="text-xs">Precios base guardados.</p>}
          {estado.startsWith('error') && <Aviso>{estado==='error-carga'?'No se pudo cargar el catálogo. Estos precios pueden no estar actualizados.':'No se pudieron guardar los precios base.'}</Aviso>}
        </section>}
        <section className={sec}>
          {etapa(3,'Evalúa la instalación aparte')}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={incluyeIns} onChange={e=>setIncluyeIns(e.target.checked)}/> El cliente necesita instalación</label>
          {incluyeIns && <>
            <p className="text-xs text-on-surface-variant">Puedes editar la tarifa de cada persona o usar el jornal de instalación configurado. Evalúa la fachada, la altura, el acceso y si necesitas andamio o elevador. Este costo nunca entra en fabricación.</p>
            <div className={grid}>{pasoCampos([['diasPropios','Tus días de instalación'],['diasEmpleado','Días del empleado'],['tarifaPropia','Tu costo por día ($)'],['tarifaEmpleado','Costo diario del empleado ($)'],['traslado','Traslado y gasolina ($)'],['equipos','Andamio / elevador ($)'],['fijacion','Fijación y materiales ($)'],['otros','Otros costos en terreno ($)']],{tarifaPropia:configurado.jornadaIns,tarifaEmpleado:configurado.jornadaIns,...ins},setIns)}</div>
            <Vinculo label="Costo de instalación" value={clp(costoIns)} />
            <Campo label="Precio de instalación evaluado, antes de IVA ($)" value={ins.precio} onChange={precio=>setIns(s=>({...s,precio}))} step="1"/>
            {!num(ins.precio) && <Aviso>Al pasar al cotizador solo se incluirá el letrero; la instalación aún no tiene precio.</Aviso>}
            {num(ins.precio)>0 && num(ins.precio)<costoIns && <Aviso>La instalación está por debajo de su costo estimado.</Aviso>}
          </>}
        </section>
      </div>
      <aside className="studio-surface space-y-3 p-4 md:p-5 xl:sticky xl:top-4">
        <h2 className="text-lg font-semibold">Cuánto cobrar</h2>
        {modo==='desglose' && <>
          <Vinculo label="Material a cargar" value={clp(costoMaterial)} />
          <Vinculo label="Compra de planchas" value={clp(compraMaterial)} />
          <Vinculo label="Luces e insumos" value={clp(costoLuces+costoInsumos)} />
          <Vinculo label="Taller y mano de obra" value={clp(costoTaller)} />
        </>}
        <Vinculo label="Costo de fabricación" value={clp(costoFab)} />
        <div className="rounded-lg border border-outline-variant/40 p-3">
          <Campo label="Ganancia objetivo sobre tu costo (%)" min={60} value={porcentaje} onChange={setPorcentaje}/>
          <div className="mt-2 flex flex-wrap gap-2">{[60,80,100].map(n=><button key={n} type="button" className={boton} aria-pressed={Number(porcentaje)===n} onClick={()=>setPorcentaje(n)}>{n}%</button>)}</div>
          <p className="mt-2 text-sm">Precio recomendado, sin instalación</p>
          <p className="text-xl font-bold text-primary">{costoFab>0 ? clp(objetivo.precioSugerido)+' + IVA' : 'Completa el costo'}</p>
          {costoFab>0 && <>{objetivo.ventaMinima !== objetivo.precioSugerido && <Vinculo label="Mínimo para tu ganancia objetivo" value={clp(objetivo.ventaMinima)+' + IVA'} />}
            <Vinculo label="Ganancia a precio recomendado" value={clp(objetivo.gananciaSugerida)} /></>}
          {porcentaje!=='' && num(porcentaje)<60 && <Aviso>El precio sugerido respeta el mínimo de 60% sobre costo.</Aviso>}
        </div>
        {area>0 && <div className="space-y-2 rounded-lg border border-outline-variant/40 p-3">
          <h3 className="font-semibold text-sm">Referencia para {areaTexto} sin instalación</h3>
          {['luz','plano'].map(t=><div key={t} className={t===tipo?'rounded-md bg-slate-50 px-2 py-1':'px-2 py-1'}>
            <Vinculo label={t==='luz'?'Con iluminación':'Sin iluminación'} value={num(referencias[t])?clp(objetivos[t].precioReferencia)+' + IVA':'Sin configurar'}/>
            <p className="text-xs text-on-surface-variant">{num(referencias[t]) ? `${clp(referencias[t])}/m² · costo máximo ${clp(objetivos[t].costoMaximo)}` : 'Define el valor en Referencias y jornales privados.'}</p>
          </div>)}
          {modo==='desglose' && num(referencias[tipo])>0 && <p className="text-xs text-on-surface-variant">{objetivo.saldoMaterial<0?'Las jornadas y gastos del taller ya superan el costo máximo.':`Para materiales, luces e insumos quedan ${clp(objetivo.saldoMaterial)} después de jornadas y gastos del taller.`}</p>}
          {costoFab>0 && num(referencias[tipo])>0 && objetivo.diferencial<0 && <Aviso>El costo supera el máximo en {clp(-objetivo.diferencial)}. A la referencia obtendrías {objetivo.recargoReferencia.toFixed(1)}% sobre costo. Para mantener el objetivo, revisa el despiece, cambia materiales compatibles o aumenta el precio. El sistema no reduce costos por su cuenta.</Aviso>}
          {costoFab>0 && num(referencias[tipo])>0 && objetivo.diferencial>=0 && <p className="text-xs text-on-surface-variant">El costo ingresado cabe en la referencia de esta versión. Monto disponible antes del tope de costo: {clp(objetivo.diferencial)}.</p>}
          <p className="text-xs text-on-surface-variant">La otra versión tiene su propio costo: cambia el tipo para costearla, no le restes la diferencia comercial al costo de la iluminada.</p>
        </div>}
        {incluyeIns && <Vinculo label="Instalación (línea aparte)" value={num(ins.precio)?clp(num(ins.precio))+' + IVA':'Por evaluar'} />}
        {modo==='desglose' && (!verificacion.planchas || (tipo==='luz' && !verificacion.iluminacion)) && <p className="text-xs text-slate-600">El costeo todavía incluye estimaciones sin confirmar en taller.</p>}
        {modo==='desglose' && (faltan || luzPendiente || faltaJornal || faltanInsumos) && <Aviso>Hay partidas pendientes. Completa el desglose o usa el modo de costo completo si ya verificaste el valor.</Aviso>}
        <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={revisado} onChange={e=>setRevisado(e.target.checked)} /> Revisé cantidades, costos e impuestos de compra.</label>
        <button className={importante} disabled={!revisado || !medidasValidas || !costoFab || !Number.isSafeInteger(objetivo.precioSugerido) || objetivo.precioSugerido>1000000000 || porcentaje==='' || (modo==='desglose' && (faltan || luzPendiente || faltaJornal || faltanInsumos))} onClick={()=>setPreparando(true)}>Preparar cotización</button>
        <p className="text-xs text-on-surface-variant">Primero eliges el cliente y editas la línea comercial. El costeo no se comparte.</p>
      </aside>
      {preparando && <PrepararCotizacionLetrero tipo={tipo} ancho={anchoCm} alto={altoCm}
        precio={objetivo.precioSugerido} piso={objetivo.ventaMinima} instalacion={incluyeIns ? Math.ceil(num(ins.precio)) : 0}
        onClose={()=>setPreparando(false)} onContinuar={abrirCotizador} />}
    </div>
  )
}
