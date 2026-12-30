const projectId='birth-studio-cotizador'
const {initializeApp,getApps}=require('firebase-admin/app')
const {getAuth}=require('firebase-admin/auth')
function verify(token){
 const app=getApps().find(app=>app.name==='led-session')||initializeApp({projectId},'led-session')
 return getAuth(app).verifyIdToken(token)
}
// The same settings read as Birth login, using the caller's Firebase ID token.
// The field mask excludes the PIN. No administrative Firestore credentials.
async function access(req,check=verify,request=fetch){
 const token=/^Bearer ([\w.-]{1,8192})$/.exec(req.headers.authorization||'')?.[1]
 if(!token)return 401
 const key=process.env.BIRTH_LED_FIREBASE_WEB
 if(!key)return 503
 let claims
 try{claims=await check(token)}catch(e){
  return ['auth/id-token-expired','auth/argument-error','auth/invalid-id-token','auth/id-token-revoked'].includes(e.code)?401:503
 }
 if(!claims.uid||!claims.email_verified||claims.firebase?.sign_in_provider!=='google.com')return 403
 // Account lookup checks disabled/revoked sessions without requiring IAM user administration.
 const lookup=await request('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(key),{
  method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token}),signal:AbortSignal.timeout(8000)})
 if(!lookup.ok){
  const reason=(await lookup.json()).error?.message
  return ['INVALID_ID_TOKEN','TOKEN_EXPIRED','USER_DISABLED','USER_NOT_FOUND'].includes(reason)?401:503
 }
 const user=(await lookup.json()).users?.[0]
 if(!user||user.localId!==claims.uid||user.disabled||!user.emailVerified||user.email!==claims.email)return 403
 if(!Number.isFinite(+user.validSince)||!Number.isFinite(claims.auth_time)||claims.auth_time<+user.validSince)return 401
 const acl=await request('https://firestore.googleapis.com/v1/projects/'+projectId+'/databases/(default)/documents/settings/app?mask.fieldPaths=ledSessionCheck',{
  redirect:'error',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(8000)})
 await acl.body?.cancel()
 return acl.status===200?200:[401,403].includes(acl.status)?acl.status:503
}
module.exports={access}