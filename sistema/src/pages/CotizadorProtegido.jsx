import {jsPDF} from 'jspdf'
import * as React from 'react'
import * as jsx from 'react/jsx-runtime'
import { useLocation, useNavigate } from 'react-router-dom'
import { onAuthStateChanged } from 'firebase/auth'
import { collection, doc, getDoc, getDocs, setDoc, deleteDoc, query, orderBy, where, runTransaction, writeBatch, onSnapshot } from 'firebase/firestore'
import { ref, uploadBytes, getBlob, deleteObject } from 'firebase/storage'
import { auth, db, storage } from '../firebase'
import { prepararRuntime, leerCotizadorPrivado, registrarCotizadorPrivado } from '../utils/cotizadorRuntime'
import config from '../utils/cotizadorRelease'
import CotizadorActual from './Cotizador'

const key=Symbol.for('birth.cotizador.bridge.v1')
const bridge={
  react:React,'react/jsx-runtime':jsx,'react-router-dom':{useLocation,useNavigate},
  'firebase/firestore':{collection,doc,getDoc,getDocs,setDoc,deleteDoc,query,orderBy,where,runTransaction,writeBatch,onSnapshot},
  'firebase/storage':{ref,uploadBytes,getBlob,deleteObject},'birth-firebase':{auth,db,storage}
}
let ultimaImportacion=Promise.resolve()
function importar(js){
  const tarea=ultimaImportacion.then(async()=>{
    const url=URL.createObjectURL(new Blob([js],{type:'text/javascript'}))
    Object.defineProperty(globalThis,key,{value:bridge,configurable:true,enumerable:false})
    try{return await import(/* @vite-ignore */ url)}
    finally { delete globalThis[key]; URL.revokeObjectURL(url) }
  })
  ultimaImportacion=tarea.catch(()=>{})
  return tarea
}

const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')
const descomprimir=async bytes=>await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
function ActivarVersion({usuario}){
  const [archivo,setArchivo]=React.useState(null)
  const [status,setStatus]=React.useState('')
  const [ocupado,setOcupado]=React.useState(false)
  async function publicar(evento){
    evento.preventDefault()
    if(ocupado||!archivo)return
    setOcupado(true)
    setStatus('Subiendo el archivo privado…')
    try{
      await registrarCotizadorPrivado({projectId:auth.app.options.projectId,config,usuario,archivo,hash,
        activo:uid=>auth.currentUser?.uid===uid})
      if(auth.currentUser?.uid===usuario.uid)window.location.reload()
    }catch(error){
      setStatus(error instanceof Error?error.message:'No se pudo guardar esta versión.')
      setOcupado(false)
    }
  }
  return <form onSubmit={publicar} className="mx-auto my-5 max-w-xl space-y-3 rounded-lg border p-4">
    <h2 className="font-semibold">Activar versión interna del cotizador</h2>
    <label className="block text-sm">Paquete de la versión (.gz)
      <input type="file" accept=".gz,application/gzip" className="block max-w-full py-2"
        disabled={ocupado} onChange={e=>setArchivo(e.target.files?.[0]??null)}/>
    </label>
    <button type="submit" disabled={ocupado||!archivo} className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50">Activar esta versión</button>
    {status&&<p role="status" className="text-sm">{status}</p>}
  </form>
}
function CotizadorConSesion(){
  const [estado,setEstado]=React.useState({status:'cargando'})
  React.useEffect(()=>{
    let revision=0, vivo=true, estilo=null
    const off=onAuthStateChanged(auth,usuario=>{
      const id=++revision
      if(estilo){estilo.remove();estilo=null}
      if(!usuario){setEstado({status:'sin-sesion'});return}
      setEstado({status:'cargando'})
      const activo=uid=>vivo&&id===revision&&auth.currentUser?.uid===uid
      prepararRuntime({config,usuario,obtener:async(version,user)=>leerCotizadorPrivado({
        projectId:auth.app.options.projectId,version,token:await user.getIdToken()
      }),hash,descomprimir,importar,activo})
        .then(({Vista,css})=>{
          if(!activo(usuario.uid))return
          estilo=document.createElement('style')
          estilo.textContent=css
          estilo.dataset.birthCotizador='privado'
          document.head.appendChild(estilo)
          setEstado({status:'listo',Vista})
        }).catch(()=>{
          if(activo(usuario.uid))setEstado({status:'anterior',usuario})
        })
    })
    return()=>{vivo=false;off();estilo?.remove()}
  },[])
  if(estado.status==='listo')return <estado.Vista/>
  if(estado.status==='anterior'){
    const activar=new URLSearchParams(window.location.search).get('activar')===config.version
    if(activar&&estado.usuario?.emailVerified&&!estado.usuario.isAnonymous)return <ActivarVersion usuario={estado.usuario}/>
    return <CotizadorActual/>
  }
  if(estado.status==='sin-sesion')return <p role="status" className="p-4">Inicia sesión para usar el cotizador.</p>
  return <p role="status" className="p-4 text-sm">Abriendo el cotizador…</p>
}
export default function CotizadorProtegido(){return config?<CotizadorConSesion/>:<CotizadorActual/>}

export async function revisarCorreo(cot,cliente,pdf){
  const usuario=auth.currentUser
  const {Vista}=await prepararRuntime({config:{"version":"v22-2de9000e4b81","sha256":"2de9000e4b81c9927f1e6ccc1355b9b1630cb7f4c760b3b25ebe05c1ecdf3396"},usuario,
    obtener:async(version,user)=>leerCotizadorPrivado({projectId:auth.app.options.projectId,version,token:await user.getIdToken()}),
    hash,descomprimir,importar,activo:uid=>auth.currentUser?.uid===uid})
  return Vista(cot,cliente,pdf,usuario)
}

function factoryLED(M,o,Qr,_t,hH,b6,vW,xW){
 return function BirthLED(){

 const [state,set]=M.useState(null),[attempt,retry]=M.useState(0)
 M.useEffect(()=>{
 let active=true,revision=0
 const off=Qr.onAuthStateChanged(user=>{
 const current=++revision
 set(null)
 if(!user){set({status:401});return}
 const alive=id=>active&&revision===current&&Qr.currentUser?.uid===id
 let status=502
 hH({config:{"version":"v27-48f8425435d4","sha256":"48f8425435d4536eda1d8b26d2adde1aad08c14e59ce270980b30327aead4d84"},usuario:user,obtener:async(v,u)=>{

 for(const refresh of [false,true]){
 status=503
 const token=await u.getIdToken(refresh)
 if(!alive(u.uid))throw Error()
 const r=await fetch('/api/led-preview',{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(24000)})
 if(r.ok){status=502;return (await r.json()).payload}
 status=r.status
 if(![401,403].includes(status))break
 }
 throw Error()
 },hash:b6,descomprimir:bytes=>JSON.parse(new TextDecoder().decode(bytes)),importar:xW,activo:alive}).then(mod=>{if(alive(user.uid))set(mod)}).catch(e=>{
 if(alive(user.uid))set({status:e.code?.startsWith('auth/')&&e.code!=='auth/network-request-failed'?401:status})
 })
 },()=>{if(active)set({status:503})})
 return ()=>{active=false;off()}
 },[attempt])
 if(state?.Vista)return o.jsxs(M.Fragment,{children:[o.jsx('p',{role:'note',style:{background:'#fff2f3',padding:'10px 14px',color:'#92192b',fontSize:13,borderRadius:10,margin:'10px 12px'},children:'LED Lab · Versión de prueba. Estimaciones eléctricas preliminares. Calibración física pendiente. Verifica fichas y montaje con un instalador autorizado.'}),o.jsx('style',{children:state.css}),o.jsx(state.Vista,{PDF:_t})]})
 if(!state)return o.jsx('p',{children:'Comprobando sesión de Birth…'})
 const message=state.status===401?'Sesión vencida. Inicia sesión de nuevo en Birth.':state.status===403?'La cuenta actual no tiene autorización de equipo. Comprueba qué cuenta de Google elegiste.':state.status===502?'No se pudo verificar el paquete de LED Lab.':'Servicio de LED Lab temporalmente no disponible.'
 return o.jsxs('section',{style:{padding:24},children:[
 o.jsx('p',{role:'alert',children:message+' ('+state.status+')'}),
 o.jsx('button',{style:{padding:12},onClick:()=>retry(n=>n+1),children:'Reintentar'}),
 [401,403].includes(state.status)&&o.jsx('button',{style:{padding:12},onClick:async()=>{
 if(!confirm('¿Cerrar la sesión de Birth e iniciar de nuevo? Guarda antes cualquier cambio pendiente.'))return
 await Qr.signOut()
 sessionStorage.removeItem('BIRTH_LOGGED_IN')
 location.reload()
 },children:'Volver al inicio de sesión'})]})
 }
}
export const BirthLED=factoryLED(React,jsx,auth,jsPDF,prepararRuntime,hash,descomprimir,importar)
