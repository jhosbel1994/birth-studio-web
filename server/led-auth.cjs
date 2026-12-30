const projectId='birth-studio-cotizador'
let keys
async function verify(token){
 // Use native ESM for jose. The serverless CommonJS Firebase Admin dependency
 // chain cannot require its ESM-only jose dependency in this deployment.
 const {jwtVerify,createRemoteJWKSet}=await import('jose')
 keys??=createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))
 const {payload}=await jwtVerify(token,keys,{
  algorithms:['RS256'],issuer:'https://securetoken.google.com/'+projectId,audience:projectId,
  requiredClaims:['exp','iat','auth_time','sub']
 })
 const now=Date.now()/1000
 if(typeof payload.sub!=='string'||!payload.sub||payload.sub.length>128||
    !Number.isFinite(payload.iat)||payload.iat>now||payload.auth_time>now||payload.aud!==projectId)
    throw Object.assign(new Error('Invalid session'),{code:'auth/invalid-id-token'})
 return {...payload,uid:payload.sub}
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
  return /^(ERR_JWT_|ERR_JWS_|ERR_JOSE_ALG_NOT_ALLOWED|ERR_JWKS_NO_MATCHING_KEY)/.test(e.code)||['auth/id-token-expired','auth/argument-error','auth/invalid-id-token','auth/id-token-revoked'].includes(e.code)?401:503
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