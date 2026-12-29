'use strict'
const {from,check,email,hash,endpoint,limit,doc,getAdminDb}=require('../server/mail.cjs')
const fields=['Nombre','WhatsApp','Correo del cliente','Tipo de proyecto','Alcance del proyecto','empresa','comuna','cantidad','medidas','instalacion','Fecha preferida','Hora preferida','Comentarios']
function validate(file){
 const h=file.subarray(0,256).toString('latin1')
 if(h.startsWith('\xff\xd8\xff')&&file.subarray(-2).toString('hex')==='ffd9')return 'jpg'
 if(h.startsWith('\x89PNG\r\n\x1a\n')&&h.slice(12,16)==='IHDR'&&file.length>=45)return 'png'
 if(/^GIF8[79]a/.test(h)&&file.length>20)return 'gif'
 if(/^RIFF....WEBP/s.test(h))return 'webp'
 if(/^....ftyp(heic|heix|mif1|avif)/s.test(h))return h.includes('avif')?'avif':'heic'
 if(h.startsWith('%PDF-')&&file.subarray(-256).includes('%%EOF')&&!/\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction)\b/.test(file.toString('latin1')))return 'pdf'
 if(file.length<=5000000){
  const svg=file.toString('utf8').trim()
  if(/^<svg\s/i.test(svg)&&/<\/svg>$/i.test(svg)&&!/[&\\]|<[^a-zA-Z/]|(?:href|url|style|on[a-z]+\s*=|script|foreignObject|animate|image|iframe|object|embed|use|audio|video|set|data:)/i.test(svg))return 'svg'
 }
 check(false,422,'file')
}
module.exports=endpoint(async(req,b)=>{
 const host=process.env.ZOHO_WEB_HOST,pass=process.env.ZOHO_WEB_APP_PASSWORD
 const ready=!!pass&&['smtppro.zoho.com','smtp.zoho.com'].includes(host)
 if(b.action==='status')return {ready}
 check(ready,503)
 check(typeof b.id==='string'&&typeof (b.file??'')==='string')
 check(!b.website&&['stage','submit'].includes(b.action)&&/^[a-f0-9-]{36}$/.test(b.id))
 const ip=req.headers['x-vercel-forwarded-for']||req.socket.remoteAddress
 const db=getAdminDb()
 await limit(db,'web:'+ip,16)
 await limit(db,'web:total',200)
 const key=hash(ip+':'+b.id)
 const ref=doc(db,'web-'+key)
 const parts=[0,1,2].map(i=>doc(db,'part-'+key+i))
 const bytes=Buffer.from(b.file||'','base64')
 check(bytes.length<=3000000&&bytes.toString('base64')===(b.file||''),413)
 // Vercel limits request bodies to 4.5 MB. Only stage the excess, never the contact form.
 if(b.action==='stage'){
  check(bytes.length===2100000)
  const batch=db.batch()
  parts.forEach((part,i)=>batch.create(part,{bytes:bytes.subarray(i*700000,(i+1)*700000),expiresAt:new Date(Date.now()+600000)}))
  await batch.commit()
  return {staged:true}
 }
 check(b.fields&&Object.keys(b.fields).every(k=>fields.includes(k)))
 const f=b.fields,replyTo=f['Correo del cliente']
 check(typeof f.Nombre==='string'&&typeof f['Tipo de proyecto']==='string'&&typeof f.WhatsApp==='string'&&f.comuna?.trim()&&f.Comentarios?.trim())
 check(email(replyTo)&&f.Nombre?.trim()&&/^[+0-9() .-]{6,32}$/.test(f.WhatsApp)&&f['Tipo de proyecto']?.trim())
 for(const [k,v] of Object.entries(f))check(typeof v==='string'&&v.length<=(k==='Comentarios'?4000:300)&&!(k==='Comentarios'?/[\0]/:/[\x00-\x1f\x7f]/).test(v))
 const old=(await ref.get()).data()
 if(old?.sent)return {success:true}
 check(!old,409)
 let file=bytes
 if(b.staged){
  const chunks=await db.getAll(...parts)
  check(chunks.every(c=>c.exists&&c.data().expiresAt.toMillis()>Date.now()),410)
  file=Buffer.concat([...chunks.map(c=>c.data().bytes),bytes])
 }
 check(file.length<=5000000,413)
 const phone=f.WhatsApp.replace(/\D/g,'')
 check(phone.length>=8&&phone.length<=15)
 const wa=phone.startsWith('56')?phone:(phone.length===8?'569':'56')+phone
 const attachments=file.length?[{filename:'Solicitud.'+validate(file),content:file,contentType:'application/octet-stream'}]:[]
 const smtp=require('nodemailer').createTransport({host,port:465,secure:true,auth:{user:from,pass},connectionTimeout:8000,socketTimeout:18000,disableFileAccess:true,disableUrlAccess:true})
 const batch=db.batch()
 batch.create(ref,{createdAt:new Date(),expiresAt:new Date(Date.now()+86400000)})
 if(b.staged)parts.forEach(p=>batch.delete(p))
 await batch.commit()
 const info=await smtp.sendMail({from:{name:'Birth Studio Publicidad',address:from},to:from,replyTo,
  subject:'Nueva solicitud web — '+f.Nombre+' ('+f['Tipo de proyecto']+')',
  text:fields.filter(k=>f[k]).map(k=>k+': '+f[k]).join('\n')+'\nWhatsApp: https://wa.me/'+wa,attachments})
 check(info.accepted?.includes(from),502)
 await ref.update({sent:true})
 return {success:true}
})
