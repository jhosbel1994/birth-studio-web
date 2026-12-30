const test=require('node:test'),assert=require('node:assert/strict')
const {access}=require('../server/led-auth.cjs')
const handle=require('../api/led-preview.js')
const req={method:'GET',headers:{authorization:'Bearer demo'}}
const valid={uid:'demo',email:'demo@example.invalid',email_verified:true,auth_time:100,firebase:{sign_in_provider:'google.com'}}
const record={localId:valid.uid,email:valid.email,emailVerified:true,validSince:'99'}
process.env.BIRTH_LED_FIREBASE_WEB='mock'
test('Birth session uses verified ID, live account and same Firestore permission as login',async()=>{
 async function run(claims=valid,account=record,status=200){
 return access(req,async()=>claims,async(url,opts)=>{
 if(url.startsWith('https://identitytoolkit.googleapis.com/')){
 assert.equal(JSON.parse(opts.body).idToken,'demo')
 return {ok:true,json:async()=>({users:[account]})}
 }
 assert.match(url,/documents\/settings\/app\?mask.fieldPaths=ledSessionCheck$/)
 assert.equal(opts.headers.Authorization,'Bearer demo')
 return {status}
 })}
 assert.equal(await run(),200)
 assert.equal(await run(valid,record,403),403)
 assert.equal(await run(valid,record,500),503)
 assert.equal(await run(valid,{...record,disabled:true}),403)
 assert.equal(await run(valid,{...record,localId:'other'}),403)
 assert.equal(await run(valid,{...record,validSince:'101'}),401)
 assert.equal(await run({...valid,email_verified:false}),403)
 assert.equal(await run({...valid,firebase:{sign_in_provider:'anonymous'}}),403)
 assert.equal(await access({headers:{}}),401)
 assert.equal(await access(req,async()=>{throw {code:'auth/id-token-expired'}}),401)
})
test('LED endpoint protects package on production, preview and unrelated branches',async()=>{
 const env=process.env
 const get=async(method='GET')=>{
 let result={}
 await handle({method,headers:{}},{setHeader(k,v){result[k]=v},status(code){result.code=code;return this},end(){},json(d){result.data=d}})
 assert.equal(result['Cache-Control'],'private, no-store')
 assert.equal(result.data,undefined)
 return result.code
 }
 env.VERCEL_ENV='production'
 env.VERCEL_GIT_COMMIT_REF='main'
 assert.equal(await get(),401)
 assert.equal(await get('POST'),404)
 env.VERCEL_ENV='preview'
 assert.equal(await get(),404)
 env.VERCEL_GIT_COMMIT_REF='feature/led-refuerzo'
 assert.equal(await get(),401)
})
test('real verification module loads from CommonJS and denies a malformed token',async()=>{assert.equal(await access(req),401)})