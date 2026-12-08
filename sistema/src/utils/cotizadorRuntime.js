const maxBase64=1_000_000
const versionPattern=/^v[0-9]{1,5}-[a-f0-9]{12}$/
const digestPattern=/^[a-f0-9]{64}$/

export async function prepararRuntime({config,usuario,obtener,hash,descomprimir,importar,activo}){
  if(!usuario?.uid||usuario.isAnonymous||!usuario.emailVerified)
    throw new Error('Sesión de equipo requerida.')
  if(!versionPattern.test(config?.version??'')||!digestPattern.test(config?.sha256??''))
    throw new Error('Publicación protegida no configurada.')
  const codificado=await obtener(config.version,usuario)
  if(!activo(usuario.uid))throw new Error('La sesión cambió.')
  if(typeof codificado!=='string'||codificado.length>maxBase64||!/^[A-Za-z0-9+/]+={0,2}$/.test(codificado))
    throw new Error('Archivo privado inválido.')
  const bytes=Uint8Array.from(atob(codificado),c=>c.charCodeAt(0))
  if(await hash(bytes)!==config.sha256)throw new Error('No coincide la huella de la versión.')
  const p=await descomprimir(bytes)
  if(!activo(usuario.uid))throw new Error('La sesión cambió.')
  if(typeof p?.js!=='string'||typeof p?.css!=='string'||p.js.length>3_000_000||p.css.length>180_000)
    throw new Error('Contenido privado inválido.')
  const modulo=await importar(p.js)
  if(!activo(usuario.uid))throw new Error('La sesión cambió.')
  if(typeof modulo?.default!=='function')throw new Error('La vista no está disponible.')
  return {Vista:modulo.default,css:p.css}
}

export async function leerCotizadorPrivado({projectId,version,token,fetcher=fetch}){
  const url='https://firestore.googleapis.com/v1/projects/'+encodeURIComponent(projectId)+
    '/databases/(default)/documents/cotizadorRuntime/'+encodeURIComponent(version)
  const res=await fetcher(url,{method:'GET',headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'omit',redirect:'error'})
  if(!res.ok)throw new Error('No hay acceso a esta versión protegida.')
  const payload=await res.json()
  return payload?.fields?.gzip?.bytesValue ?? payload?.fields?.gzip?.stringValue
}

export async function registrarCotizadorPrivado({projectId,config,usuario,archivo,hash,activo,fetcher=fetch}){
  if(!usuario?.uid||usuario.isAnonymous||!usuario.emailVerified||!activo(usuario.uid))
    throw new Error('Se requiere una sesión autorizada.')
  if(!versionPattern.test(config?.version??'')||!digestPattern.test(config?.sha256??''))
    throw new Error('Versión no configurada.')
  if(!archivo||archivo.size<32||archivo.size>700_000)
    throw new Error('Selecciona el archivo .gz de esta versión.')
  const bytes=new Uint8Array(await archivo.arrayBuffer())
  if(await hash(bytes)!==config.sha256)throw new Error('El archivo no pertenece a esta versión.')
  const token=await usuario.getIdToken()
  if(!activo(usuario.uid))throw new Error('La sesión cambió.')
  const gzip=btoa(Array.from(bytes,c=>String.fromCharCode(c)).join(''))
  const url='https://firestore.googleapis.com/v1/projects/'+encodeURIComponent(projectId)+
    '/databases/(default)/documents/cotizadorRuntime?documentId='+encodeURIComponent(config.version)
  const res=await fetcher(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({fields:{gzip:{bytesValue:gzip},sha256:{stringValue:config.sha256}}}),
    cache:'no-store',credentials:'omit',redirect:'error'})
  if(res.status===409)throw new Error('Esta versión ya está guardada. Recarga para abrirla.')
  if(!res.ok)throw new Error('Firebase no autorizó la carga. No se reemplazó ninguna versión.')
}
