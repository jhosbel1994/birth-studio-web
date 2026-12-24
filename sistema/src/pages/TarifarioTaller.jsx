import { useEffect, useState } from 'react'
import { doc, getDocFromServer, setDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase'
import { GROUPS, SHEET_M2, IVA, rate, sanitizePrices, acrylicRate, calcAcrylic } from '../utils/tarifarioTaller'
import { Calculator, Pencil, Save, X, Printer } from 'lucide-react'

const pesos=n=>n===null||n===undefined?'Por definir':new Intl.NumberFormat('es-CL',{style:'currency',currency:'CLP',maximumFractionDigits:0}).format(Math.round(n))
const numero=(n,d=2)=>new Intl.NumberFormat('es-CL',{maximumFractionDigits:d}).format(n)
const ref=()=>doc(db,'settings','tarifario-taller')
const box='rounded-xl border border-black/10 bg-white p-4 sm:p-6'
const input='w-full min-w-0 rounded-lg border border-black/20 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-600'
const btn='inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold'
const small='text-xs text-on-surface-variant'
function Money({value,onChange,label}) {
  return <input aria-label={label} className={input} type="number" min="0" step="1" value={value??''} placeholder="Por definir" onChange={e=>onChange(e.target.value)} />
}
function Field({label,value,onChange,step='0.01',min='0'}) {
  return <label className="flex flex-col gap-1 text-sm font-medium">{label}<input className={input} type="number" min={min} step={step} value={value} onChange={e=>onChange(e.target.value)}/></label>
}

export default function TarifarioTaller(){
  const [values,setValues]=useState({}),[draft,setDraft]=useState(null),[ready,setReady]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[saving,setSaving]=useState(false),[showIva,setShowIva]=useState(false),[showCosts,setShowCosts]=useState(false)
  const [calc,setCalc]=useState({width:'30',height:'30',quantity:'1',cut:'0',engrave:'0',thickness:'3'})
  const [filter,setFilter]=useState('')
  async function load(){
    setError('');setReady(false)
    try{const s=await getDocFromServer(ref());setValues(sanitizePrices(s.data()?.prices));setReady(true)}
    catch{setError('No se pudo leer el tarifario. Verifica tu conexión o sesión y reintenta.')}
  }
  useEffect(()=>{load()},[])
  const active=draft??values
  const edit=draft!==null
  const set=(key,value)=>setDraft(v=>({...v,[key]:value}))
  async function save(e){
    e.preventDefault();if(saving||!edit||!ready)return
    setSaving(true);setError('');setMessage('')
    try{
      const prices=sanitizePrices(draft)
      await setDoc(ref(),{prices,updatedAt:serverTimestamp()},{merge:true})
      const saved=await getDocFromServer(ref())
      setValues(sanitizePrices(saved.data()?.prices));setDraft(null);setMessage('Tarifario guardado y actualizado.')
    }catch{setError('No se pudo verificar el guardado. Revisa la conexión; no se modificaron las cotizaciones.')}
    finally{setSaving(false)}
  }
  const res=calcAcrylic(calc,active)
  const display=v=>pesos(v===null||v===undefined?null:Math.round(v*(showIva?1+IVA:1)))
  const matches=row=>!filter||row.name.toLocaleLowerCase('es').includes(filter.trim().toLocaleLowerCase('es'))
  return <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-5 font-dm text-on-surface">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-3xl font-bold tracking-tight">Tarifario de taller</h1><p className="mt-1 text-sm text-on-surface-variant">Birth Studio · Lista interna de precios de venta y cálculo por medida.</p></div>
      <div className="flex gap-2 flex-wrap print:hidden">
        {!edit&&<button type="button" onClick={()=>window.print()} className={btn+' border border-black/15 bg-white'}><Printer size={16}/> Imprimir</button>}
        {!edit&&<button type="button" disabled={!ready} onClick={()=>{setMessage('');setDraft({...values});setShowCosts(true)}} className={btn+' bg-primary text-white disabled:opacity-50'}><Pencil size={16}/> Editar tarifas</button>}
      </div>
    </header>
    <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm flex flex-wrap justify-between gap-3">
      <p><strong>Precios netos en CLP (+ IVA 19%).</strong> La instalación se suma cuando está definida. No hay cambios en las cotizaciones ya registradas.</p>
      <label className="inline-flex gap-2 items-center font-medium print:hidden"><input type="checkbox" checked={showIva} onChange={e=>setShowIva(e.target.checked)} /> Ver con IVA</label>
    </div>
    {error&&<div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm">{error} {!ready&&<button onClick={load} className="underline ml-2">Reintentar</button>}</div>}
    {message&&<p role="status" className="rounded-lg bg-green-50 border border-green-200 p-3 text-sm text-green-800">{message}</p>}
    {!ready&&!error&&<p role="status">Cargando tarifario…</p>}
    {ready&&<form onSubmit={save} className="space-y-5">
      <div className="flex flex-wrap gap-3 items-center justify-between print:hidden">
        <label className="flex flex-col gap-1 text-sm font-medium max-w-full">Buscar servicio<input className={input} type="search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Ej. microperforado"/></label>
        {edit&&<span className="text-sm text-primary font-medium">Editando precios netos (pesos sin IVA)</span>}
      </div>
      {GROUPS.map(group=>{
        const rows=group.rows.filter(matches);if(!rows.length)return null
        return <section className={box} key={group.title}><h2 className="font-semibold text-xl mb-3">{group.title}</h2>
          <div className="hidden md:grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] gap-4 text-xs uppercase text-on-surface-variant border-b py-2"><span>Servicio / unidad</span><span>Precio {showIva&&!edit?'con IVA':'neto'}</span><span>{edit?'Adicional instalación / m²':'Con instalación'}</span></div>
          {rows.map(row=>{
            const basic=rate(active[row.key]), extra=rate(active[(row.installKey||row.key)+'Inst'])
            return <div key={row.key} className="grid md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 md:gap-4 py-3 border-b last:border-b-0 items-center">
              <div><strong className="text-sm">{row.name}</strong><p className={small}>{row.unit}{row.note?' · '+row.note:''}</p></div>
              <div>{edit?<Money label={row.name+' precio neto'} value={active[row.key]} onChange={v=>set(row.key,v)}/>:<span className="font-semibold">{display(basic)}{basic!==null?' / '+row.unit:''}</span>}</div>
              <div>{row.install?(edit?(row.installKey?<span className={small}>Igual al vinil blanco</span>:<Money label={row.name+' instalación adicional'} value={active[row.key+'Inst']} onChange={v=>set(row.key+'Inst',v)}/>):<span className="text-sm">{basic===null?'Por cotizar':extra===null?display(basic)+' + instalación a cotizar':display(basic+extra)+' / '+row.unit}</span>):<span className={small}>—</span>}</div>
            </div>
          })}
        </section>
      })}
      <section className={box}><div className="flex flex-wrap justify-between gap-3 items-center mb-2"><h2 className="text-xl font-semibold">Planchas de acrílico transparente</h2><label className="flex gap-2 items-center text-xs print:hidden"><input type="checkbox" checked={showCosts} onChange={e=>setShowCosts(e.target.checked)}/> Mostrar costos internos</label></div>
        <p className="text-sm text-on-surface-variant mb-4">Formato 1.222 × 2.444 mm · {numero(SHEET_M2,6)} m² por plancha. El tiempo de corte y grabado se cobra aparte.</p>
        <div className="grid sm:grid-cols-2 gap-4">{['3','5'].map(t=>{const r=acrylicRate(active,t);return <div key={t} className="rounded-lg border border-black/10 p-4 space-y-3"><h3 className="font-semibold">Acrílico {t} mm</h3><div className="text-sm">Venta por plancha{edit?<Money label={'Acrílico '+t+' mm venta plancha'} value={active['acrilico'+t+'Venta']} onChange={v=>set('acrilico'+t+'Venta',v)}/>:<p className="text-2xl font-bold text-primary">{display(r.sale)}</p>}</div><p className="text-sm">Venta por m²: <strong>{display(r.saleM2)}</strong></p>
          {(showCosts||edit)&&<div className="border-t border-black/10 pt-3 space-y-2 print:hidden"><p className={small}>Uso interno · costo neto por plancha</p>{edit?<Money label={'Acrílico '+t+' mm costo plancha'} value={active['acrilico'+t+'Costo']} onChange={v=>set('acrilico'+t+'Costo',v)}/>:<strong>{pesos(r.cost)}</strong>}<p className="text-sm">Costo/m²: {pesos(r.costM2)}</p><p className="text-sm">Diferencia venta − costo de material: <strong>{pesos(r.gain)}</strong>{r.margin!==null?' · '+numero(r.margin*100,1)+'% margen de material':''}</p><p className={small}>Antes de mano de obra, merma y gastos del taller.</p></div>}
        </div>})}</div>
      </section>
      <section className={box}><div className="flex items-center gap-2 mb-2"><Calculator size={20}/><h2 className="text-xl font-semibold">Calculadora de piezas</h2></div>
        <p className="text-sm text-on-surface-variant mb-4">Ingresa las medidas en cm. Estimación de material proporcional y minutos totales del pedido; no es una cotización final.</p>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          <label className="text-sm flex flex-col gap-1 font-medium">Acrílico<select className={input} value={calc.thickness} onChange={e=>setCalc(v=>({...v,thickness:e.target.value}))}><option value="3">3 mm transparente</option><option value="5">5 mm transparente</option></select></label>
          {[[ 'width','Ancho (cm)'],['height','Alto (cm)'],['quantity','Cantidad'],['cut','Minutos de corte'],['engrave','Minutos de grabado']].map(([k,label])=><Field key={k} label={label} value={calc[k]} step={k==='quantity'?'1':'0.01'} min={k==='quantity'?'1':'0'} onChange={v=>setCalc(s=>({...s,[k]:v}))}/>)}
        </div>
        {res?.error?<p role="alert" className="mt-4 text-sm text-primary">{res.error}</p>:res?<div className="mt-4 bg-gray-50 border rounded-lg p-4 space-y-1.5 text-sm">{!res.laserFits&&<p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900 font-semibold">La pieza supera la cama láser nominal de 130 × 90 cm, incluso girada. Revisa otro método de corte o fabricación antes de cotizar.</p>}{res.needsYieldReview&&<p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">Revisa la distribución y los retazos disponibles. Por superficie se necesitan al menos {res.minimumSheets} {res.minimumSheets===1?'plancha':'planchas'}; el corte real puede requerir más.</p>}<p>Superficie total: {numero(res.area,5)} m²</p><p>Material: {pesos(res.material)} · Corte: {pesos(res.cutTotal)} · Grabado: {pesos(res.engravingTotal)}</p><p>Neto: <strong>{pesos(res.net)}</strong></p><p>IVA: {pesos(res.iva)}</p><p className="text-xl font-bold">Total: {pesos(res.total)}</p></div>:<p className="mt-4 text-sm">Completa las medidas y tiempos válidos.</p>}
        <p className="mt-3 text-xs text-on-surface-variant">Estimación por superficie rectangular. No incluye merma, mano de obra adicional, armado, transporte, mínimos ni instalación. Comprueba el área útil del láser y las separaciones entre piezas; si se compran planchas completas, revisa el costo de compra y el aprovechamiento antes de cotizar.</p>
      </section>
      {edit&&<div className="flex flex-wrap justify-end items-center gap-3 sticky bottom-16 lg:bottom-0 bg-white border rounded-xl p-3 shadow-sm print:hidden"><button type="button" disabled={saving} onClick={()=>{setDraft(null);setError('')}} className={btn+' border'}><X size={16}/> Cancelar</button><button type="submit" disabled={saving} className={btn+' bg-primary text-white disabled:opacity-60'}><Save size={16}/>{saving?'Guardando…':'Guardar tarifario'}</button></div>}
    </form>}
  </div>
}
