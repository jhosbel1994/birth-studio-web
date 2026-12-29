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

function factory23(M,o,Qr,_t,hH,b6,vW,xW){
 return function BirthDraft23(){
 const [state,set]=M.useState(null)
 const [local,setLocal]=M.useState('')
 M.useEffect(()=>{
 let active=true
 const user=Qr.currentUser
 const alive=id=>active&&Qr.currentUser?.uid===id
 hH({config:{"version":"v23-32568f465549","sha256":"32568f465549e1e7867c8fe874728a613a8cc2783b73b46d2ff61202179cb45b"},usuario:user,obtener:async(v,u)=>{
 const r=await fetch('/api/billing-preview',{headers:{Authorization:'Bearer '+await u.getIdToken()},cache:'no-store'})
 if(!r.ok)throw Error()
 const data=await r.json()
 if(!data.gzip&&!local&&data.local===true){if(active)set({local:true});throw Error('local')}
 return data.gzip||local
 },hash:b6,descomprimir:vW,importar:xW,activo:alive}).then(mod=>{if(active)set(mod)}).catch(e=>{if(active&&e.message!=='local')set({})})
 return ()=>{active=false}
 },[local])
 if(state?.local)return o.jsxs('label',{children:['Revisión privada · selecciona Birth-v23.gz de tu Biblioteca. Se verifica en este dispositivo sin subirlo.',o.jsx('input',{type:'file',accept:'.gz',onChange:async e=>{
 const file=e.target.files[0]
 if(!file)return
 if(file.size!==7693)return set({})
 set(null)
 setLocal(btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer()))))
 }})]})
 return state?.Vista?o.jsxs(M.Fragment,{children:[o.jsx('style',{children:state.css}),o.jsx(state.Vista,{PDF:_t})]}):o.jsx('p',{children:state?'Vista privada no disponible. Revisa la sesión del equipo.':'Cargando…'})
 }
}
export const BirthDraft23=factory23(React,jsx,auth,jsPDF,prepararRuntime,hash,descomprimir,importar)
