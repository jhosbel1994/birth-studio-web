import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import {leerCotizadorPrivado,prepararRuntime,registrarCotizadorPrivado} from './cotizadorRuntime.js'

const bytes=gzipSync(JSON.stringify({js:'export default function Cotizador(){}',css:'.cotizador{color:#222}'}))
const hash=x=>createHash('sha256').update(x).digest('hex')
const equipo={uid:'equipo-1',emailVerified:true,isAnonymous:false}
const config={version:'v12-123456abcdef',sha256:hash(bytes)}
const deps={config,usuario:equipo,obtener:async()=>bytes.toString('base64'),hash,
 descomprimir:x=>JSON.parse(gunzipSync(x)),importar:async js=>import('data:text/javascript;base64,'+Buffer.from(js).toString('base64')),
 activo:uid=>uid===equipo.uid}
test('sesión del equipo y huella correcta cargan solo la versión fijada',async()=>{
 const r=await prepararRuntime(deps)
 assert.equal(r.Vista.name,'Cotizador')
 assert.match(r.css,/cotizador/)
})
test('sin sesión o sin correo verificado ni siquiera se pide el archivo',async()=>{
 for(const usuario of [null,{...equipo,emailVerified:false},{...equipo,isAnonymous:true}]){
   await assert.rejects(prepararRuntime({...deps,usuario,obtener:()=>assert.fail('no debe descargar')}),/Sesión/)
 }
})
test('no ejecuta código si la huella no coincide o se cerró la sesión',async()=>{
 for(const op of [{config:{...config,sha256:'a'.repeat(64)}},{activo:()=>false}]){
   await assert.rejects(prepararRuntime({...deps,...op,importar:()=>assert.fail('no debe ejecutar')}),/huella|sesión/)
 }
})
test('no confunde la ausencia de configuración con publicación vigente',async()=>{
 await assert.rejects(prepararRuntime({...deps,config:null,obtener:()=>assert.fail('no debe descargar')}),/no configurada/)
})
test('lectura autenticada sin caché, redirecciones ni enlace público',async()=>{
 const x=await leerCotizadorPrivado({projectId:'prueba',version:config.version,token:'token-prueba',fetcher:async(url,opts)=>{
   assert.match(url,/^https:\/\/firestore\.googleapis\.com\/v1\/projects\/prueba\/databases\/\(default\)\/documents\/cotizadorRuntime\/v12-123456abcdef$/)
   assert.equal(opts.headers.Authorization,'Bearer token-prueba')
   assert.equal(opts.cache,'no-store')
   assert.equal(opts.redirect,'error')
   return {ok:true,json:async()=>({fields:{gzip:{bytesValue:'dGVzdA=='}}})}
 }})
 assert.equal(x,'dGVzdA==')
 await assert.rejects(leerCotizadorPrivado({projectId:'prueba',version:config.version,token:'',fetcher:async()=>({ok:false})}),/No hay acceso/)
})
test('acepta base64 guardado como string por la consola Firestore',async()=>{
 const x=await leerCotizadorPrivado({projectId:'prueba',version:config.version,token:'token-prueba',fetcher:async()=>({
  ok:true,json:async()=>({fields:{gzip:{stringValue:'dGVzdA=='}}})
 })})
 assert.equal(x,'dGVzdA==')
})

test('carga solo la versión con huella conocida usando creación autenticada',async()=>{
 const params={projectId:'prueba',config,usuario:{...equipo,getIdToken:async()=>'token-prueba'},
   archivo:new Blob([bytes]),hash,activo:()=>true}
 let writes=0
 await registrarCotizadorPrivado({...params,fetcher:async(url,opts)=>{
   writes++
   assert.match(url,/cotizadorRuntime\?documentId=v12-123456abcdef$/)
   assert.equal(opts.method,'POST')
   assert.equal(opts.headers.Authorization,'Bearer token-prueba')
   assert.equal(JSON.parse(opts.body).fields.gzip.bytesValue,bytes.toString('base64'))
   return {ok:true,status:200}
 }})
 await assert.rejects(registrarCotizadorPrivado({...params,config:{...config,sha256:'a'.repeat(64)},fetcher:()=>assert.fail()}),/no pertenece/)
 await assert.rejects(registrarCotizadorPrivado({...params,activo:()=>false,fetcher:()=>assert.fail()}),/sesión/)
 assert.equal(writes,1)
})
