'use strict'
const {check,from}=require('./mail.cjs')
const configured=()=>['ZOHO_CLIENT_ID','ZOHO_CLIENT_SECRET','ZOHO_REFRESH_TOKEN'].every(k=>process.env[k])&&/^\d{5,25}$/.test(process.env.ZOHO_ACCOUNT_ID||'')
let current,refresh
async function post(url,body,headers){
 const res=await fetch(url,{method:'POST',body,headers,redirect:'error',signal:AbortSignal.timeout(12000)})
 if(res.status===401&&current&&headers?.Authorization==='Zoho-oauthtoken '+current.token)current=null
 check(res.ok,502,'provider')
 const json=await res.json()
 check(!json.error&&(!json.status||Number(json.status.code)===200),502,'provider')
 return json
}
async function access(){
 if(current&&current.until>Date.now())return current.token
 if(!refresh){
  const {ZOHO_CLIENT_ID:client_id,ZOHO_CLIENT_SECRET:client_secret,ZOHO_REFRESH_TOKEN:refresh_token}=process.env
  const params=new URLSearchParams({client_id,client_secret,refresh_token,grant_type:'refresh_token'})
  const start=Date.now()
  refresh=post('https://accounts.zoho.com/oauth/v2/token',params).then(t=>{
   check(t.access_token,502,'oauth')
   const seconds=Math.min(3600,Number(t.expires_in??300))
   current={token:t.access_token,until:start+1000*Math.max(0,seconds-90)}
   return current.token
  }).finally(()=>{refresh=null})
 }
 return refresh
}
async function prepare(bytes,filename){
 check(configured(),503,'configuration')
 const Authorization='Zoho-oauthtoken '+await access()
 const url='https://mail.zoho.com/api/accounts/'+process.env.ZOHO_ACCOUNT_ID+'/messages'
 const attachments=[]
 if(bytes?.length){
  check(bytes.length<=5000000&&/^[a-zA-Z0-9_]+\.[a-z0-9]+$/.test(filename),413)
  const {data}=await post(url+'/attachments?isInline=false&fileName='+encodeURIComponent(filename),bytes,{Authorization,'Content-Type':'application/octet-stream'})
  const {storeName,attachmentName,attachmentPath}=Array.isArray(data)?data[0]:data
  check(storeName&&attachmentName&&attachmentPath,502,'upload')
  attachments.push({storeName,attachmentName,attachmentPath})
 }
 return async({to,subject,body},mailFormat='plaintext')=>{
  const msg={fromAddress:from,toAddress:to,subject,content:body,mailFormat}
  if(attachments.length)msg.attachments=attachments
  const result=await post(url,JSON.stringify(msg),{Authorization,'Content-Type':'application/json'})
  check(result.data?.messageId,502,'unknown')
  return String(result.data.messageId)
 }
}
module.exports={configured,prepare}
