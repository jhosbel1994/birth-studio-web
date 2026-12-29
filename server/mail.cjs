'use strict'
const {createHash} = require('node:crypto')
const {getAdminDb,privateKeyFromEnv}=require('./cotizaciones/firebase-repository.cjs')
const from='ventas@bspublicidad.cl'
const hash=v=>createHash('sha256').update(v).digest('hex')
const email=v=>typeof v==='string'&&v.length<=254&&/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(v)
function check(ok,status=400,error='invalid'){if(!ok)throw Object.assign(new Error(error),{status,error})}
function endpoint(action){
 return async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  try{
   check(req.method==='POST',405)
   check(/^application\/json(?:;|$)/i.test(req.headers['content-type']||''),415)
   check(req.body&&typeof req.body==='object'&&!Array.isArray(req.body))
   check(JSON.stringify(req.body).length<4250000,413)
   return res.status(200).json(await action(req,req.body))
  }catch(e){
   const own=e?.error&&e.error===e.message&&Number.isInteger(e.status)
   return res.status(own?e.status:503).json({error:own?e.error:'unavailable'})
  }
 }
}
function doc(db,id){return db.doc('mailServer/v1/birthMailOperations/'+id)}
async function limit(db,key,max){
 const hour=Math.floor(Date.now()/3600000)
 const ref=doc(db,'rate-'+hash(key+':'+hour))
 await db.runTransaction(async tx=>{
  const count=(await tx.get(ref)).data()?.count||0
  check(count<max,429,'limit')
  tx.set(ref,{count:count+1,expiresAt:new Date((hour+2)*3600000)})
 })
}
async function authorize(req){
 const token=/^Bearer ([\w.-]+)$/.exec(req.headers.authorization||'')?.[1]
 check(token,401,'session')
 const {getApps,initializeApp,cert}=require('firebase-admin/app')
 const {getAuth}=require('firebase-admin/auth')
 const app=getApps().find(a=>a.name==='mail')||initializeApp({credential:cert({
  projectId:process.env.FIREBASE_PROJECT_ID,clientEmail:process.env.FIREBASE_CLIENT_EMAIL,privateKey:privateKeyFromEnv()
 })},'mail')
 const user=await getAuth(app).verifyIdToken(token,true).catch(()=>null)
 check(user?.email_verified&&user.firebase?.sign_in_provider==='google.com'&&
 ['jhosbelevilla@gmail.com','bstudio.designe@gmail.com'].includes(user.email),403,'session')
 return user.uid
}
module.exports={from,check,email,hash,endpoint,limit,doc,authorize,getAdminDb}
