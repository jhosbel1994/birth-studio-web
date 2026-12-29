'use strict'
const {from,check,email,hash,endpoint,limit,doc,authorize,getAdminDb}=require('../server/mail.cjs')
const configured=()=>['ZOHO_CLIENT_ID','ZOHO_CLIENT_SECRET','ZOHO_REFRESH_TOKEN'].every(k=>process.env[k])&&/^\d{5,25}$/.test(process.env.ZOHO_ACCOUNT_ID||'')
async function prepare(bytes,number){
 const {ZOHO_CLIENT_ID:client_id,ZOHO_CLIENT_SECRET:client_secret,ZOHO_REFRESH_TOKEN:refresh_token,ZOHO_ACCOUNT_ID:id}=process.env
 async function post(url,body,headers){
  const r=await fetch(url,{method:'POST',body,headers,redirect:'error',signal:AbortSignal.timeout(12000)})
  check(r.ok,502,'provider')
  const json=await r.json()
  check(!json.error&&(!json.status||Number(json.status.code)===200),502,'provider')
  return json
 }
 const token=await post('https://accounts.zoho.com/oauth/v2/token',new URLSearchParams({client_id,client_secret,refresh_token,grant_type:'refresh_token'}))
 check(token.access_token,502,'oauth')
 const Authorization='Zoho-oauthtoken '+token.access_token
 const url='https://mail.zoho.com/api/accounts/'+id+'/messages'
 const {data}=await post(url+'/attachments?isInline=false&fileName=Cotizacion_'+number+'.pdf',bytes,{Authorization,'Content-Type':'application/octet-stream'})
 const {storeName,attachmentName,attachmentPath}=Array.isArray(data)?data[0]:data
 check(storeName&&attachmentPath&&attachmentName,502,'upload')
 return async({to,subject,body})=>{
  const result=await post(url,JSON.stringify({fromAddress:from,toAddress:to,subject,content:body,mailFormat:'plaintext',attachments:[{storeName,attachmentName,attachmentPath}]}),{Authorization,'Content-Type':'application/json'})
  check(result.data?.messageId,502,'unknown')
  return String(result.data.messageId)
 }
}
module.exports=endpoint(async(req,b)=>{
 const uid=await authorize(req)
 if(b.action==='status')return {ready:configured()}
 check(configured(),503,'configuration')
 const {id,number,to,subject,body,pdf}=b
 check(b.action==='confirm'&&/^[A-Za-z0-9_-]{1,128}$/.test(id)&&typeof id==='string'&&/^\d{1,12}$/.test(number)&&typeof number==='string')
 check(email(to)&&typeof subject==='string'&&subject.trim()&&subject.length<=160&&!/[\x00-\x1f\x7f]/.test(subject))
 check(typeof body==='string'&&body.trim()&&body.length<=6000&&!/[\x00-\x08\x0b-\x1f]/.test(body))
 check(typeof pdf==='string'&&pdf.length<=4000000,413)
 const bytes=Buffer.from(pdf,'base64'),raw=bytes.toString('latin1')
 check(bytes.toString('base64')===pdf&&raw.startsWith('%PDF-1.')&&raw.trimEnd().endsWith('%%EOF')&&raw.includes('(#'+number+') Tj')&&raw.includes('($'+Math.round(b.total).toLocaleString('es-CL')+') Tj')&&raw.includes('/Producer (jsPDF')&&!/\/(?:JavaScript|JS|Launch|EmbeddedFile|OpenAction)\b/.test(raw.replace(/\/OpenAction \[3 0 R \/FitH null\]/g,'')),422,'pdf')
 check(Number.isFinite(b.total))
 check(b.revision===null||typeof b.revision==='string'&&b.revision.length<=80)
 const db=getAdminDb(),quote=db.collection('cotizaciones').doc(id)
 const op=doc(db,hash(JSON.stringify([id,number,to.toLowerCase(),b.revision])))
 const state=async tx=>{
  const last=(await tx.get(op)).data()
  if(last?.sent){check(last.history,409,'history');return true}
  check(!last,409,'unknown')
  const q=(await tx.get(quote)).data()
  check(q&&String(q.numero)===number&&(q.updatedAt??null)===b.revision&&q.total===b.total,409,'stale')
  if(q.clienteId){
   check(typeof q.clienteId==='string'&&!q.clienteId.includes('/'),409,'stale')
   const c=(await tx.get(db.collection('clientes').doc(q.clienteId))).data()
   check(c,409,'stale')
   check(!c.correo?.trim()||c.correo.trim().toLowerCase()===to.toLowerCase(),409,'recipient')
  }
  return false
 }
 if(await db.runTransaction(state))return {success:true,replay:true}
 await limit(db,'quote:'+uid,30)
 const send=await prepare(bytes,number)
 if(await db.runTransaction(async tx=>{
  if(await state(tx))return true
  tx.create(op,{id,number,uid,createdAt:new Date(),pdfHash:hash(bytes)})
  return false
 }))return {success:true,replay:true}
 try{
  const messageId=await send(b)
  const now=new Date().toISOString()
  await db.runTransaction(async tx=>{
   const q=(await tx.get(quote)).data()
   const unchanged=q&&(q.updatedAt??null)===b.revision
   tx.update(op,{sent:true,messageId,at:now,history:!!unchanged})
   if(unchanged)tx.update(quote,{enviadaAt:now,updatedAt:now,rechazoAutomaticoAt:null,rechazoMotivo:null})
   else return false
   return true
  }).then(ok=>check(ok,409,'history'))
 }catch(e){check(false,409,e.error==='history'?'history':'unknown')}
 return {success:true}
})
