const assert=require('node:assert/strict')
const req=require('module').createRequire(require('path').resolve(__dirname,'../package.json'))
const records=new Map()
let counts={tokens:0,zoho:0},auth=true,fail=false,mail,upload,queue=Promise.resolve()
const ref=id=>({id,get:async()=>({exists:records.has(id),updateTime:1,data:()=>records.get(id)}),update:async x=>records.set(id,{...records.get(id),...x})})
function transaction(){
 const ops=[]
 return {get:r=>r.get(),set:(r,x)=>ops.push(()=>records.set(r.id,x)),update:(r,x)=>ops.push(()=>r.update(x)),create:(r,x)=>{if(records.has(r.id))throw Error('exists');if(x.expiresAt)x.expiresAt={toMillis:()=>Date.now()+10000};ops.push(()=>records.set(r.id,x))},delete:r=>ops.push(()=>records.delete(r.id)),commit:async()=>ops.forEach(f=>f())}
}
const db={collection:c=>({doc:k=>ref(c+'/'+k)}),doc:ref,getAll:(...r)=>Promise.all(r.map(x=>x.get())),batch:transaction,runTransaction:fn=>{
 const work=queue.then(async()=>{let t=transaction(),res=await fn(t);t.commit();return res});queue=work.catch(()=>{});return work}}
const lib=req('./server/mail.cjs')
lib.getAdminDb=()=>db
const verify=lib.authorize
lib.authorize=async r=>auth?'test':verify(r)
req('./server/mail-cleanup.cjs').opportunistic=async()=>{}
const quote=req('./api/quote-mail.js'),web=req('./api/web-mail.js')
let b={id:'fake1',action:'confirm',number:'09991',to:'demo@example.invalid',total:1190,revision:'test',subject:'Demo',body:'Test',pdf:Buffer.from('%PDF-1.3\n/Producer (jsPDF)\n(#09991) Tj\n($1.190) Tj\n/OpenAction [3 0 R /FitH null]\n%%EOF').toString('base64')}
records.set('cotizaciones/fake1',{numero:b.number,total:b.total,updatedAt:b.revision,clienteId:'demo'})
records.set('clientes/demo',{correo:b.to})
const call=async(handler,body)=>{let res={setHeader(){},status(code){this.code=code;return this},json(data){this.data=data}};await handler({headers:{'content-type':'application/json'},socket:{remoteAddress:'demo'},method:'POST',body},res);return [res.code,res.data]}
const code=async(h,body,n)=>{let [s,d]=await call(h,body);assert.equal(s,n,JSON.stringify([s,d,n]))}
global.fetch=async(url,opt)=>{
 let data
 if(url.includes('oauth/v2/token')){counts.tokens++;return {ok:true,json:async()=>({access_token:'mock',expires_in:3600})}}
 if(url.includes('/attachments?')){upload=opt.body;data={storeName:'store',attachmentName:'demo.pdf',attachmentPath:'/demo'}}
 else{mail=JSON.parse(opt.body);counts.zoho++;if(fail)throw Error('ambiguous');data={messageId:'mock'}}
 return {ok:true,json:async()=>({data,status:{code:200}})}
}

require('node:test')('Zoho mail with synthetic credentials, Firestore and transports',async()=>{
 auth=false;await code(quote,b,401);auth=true
 delete process.env.ZOHO_REFRESH_TOKEN
 assert.equal((await call(quote,{action:'status'}))[1].ready,false)
 Object.assign(process.env,{ZOHO_CLIENT_ID:'mock',ZOHO_CLIENT_SECRET:'mock',ZOHO_REFRESH_TOKEN:'mock',ZOHO_ACCOUNT_ID:'123456789'})
 await code(quote,{...b,to:'fake@example.invalid'},409)
 await code(quote,{...b,subject:'A\r\nB'},400)
 await code(quote,{...b,number:'1234'},422)
 await code(quote,{...b,pdf:'a'.repeat(4000010)},413)
 await code(quote,{...b,revision:'old'},409)
 await code(quote,{...b,pdf:'QQ=='},422)
 const responses=await Promise.all([call(quote,b),call(quote,b)]);assert.ok(responses.some(r=>r[0]===200)&&responses.every(r=>[200,409].includes(r[0])))
 assert.equal(counts.zoho,1)
 const {quoteEmail}=req('./server/quote-email.cjs')
 assert.equal(mail.mailFormat,'html')
 assert.equal(mail.content,quoteEmail(b.number,b.body))
 const unsafe=quoteEmail(b.number,'<script>alert(1)</script>\nA & B')
 assert.ok(!unsafe.includes('<script>')&&unsafe.includes('&lt;script&gt;')&&unsafe.includes('<br>A &amp; B'))
 for(const value of ['Cotizacion_09991.pdf','https://wa.me/56977247545','mailto:ventas@bspublicidad.cl','Jhosbel Villarreal','78.534.949-0','assets/birth-correo.png'])assert.ok(mail.content.includes(value))
 assert.equal(mail.fromAddress,lib.from);assert.equal(mail.toAddress,b.to);assert.equal(mail.attachments.length,1)
 assert.equal(upload.toString('base64'),b.pdf)
 const at=records.get('cotizaciones/fake1').enviadaAt;assert.ok(at)
 await code(quote,b,200);assert.equal(counts.zoho,1)
 fail=true;b={...b,revision:at}
 await code(quote,b,409);await code(quote,b,409);assert.equal(counts.zoho,2);assert.equal(records.get('cotizaciones/fake1').enviadaAt,at)
 console.log('PASS quote: authentication, stale, recipient, header, PDF, size, bytes, duplicate, history, ambiguous')
 assert.equal(counts.tokens,1);fail=false
 let form={id:crypto.randomUUID(),action:'submit',fields:{Nombre:'Demo',WhatsApp:'+56911112222','Correo del cliente':b.to,'Tipo de proyecto':'Aviso',comuna:'Talca',Comentarios:'<img src=x> & demo'}}
 await code(web,{...form,fields:{...form.fields,to:'other@example.invalid'}},400)
 await code(web,{...form,file:'QQ=='},422)
 await code(web,{...form,website:'spam'},400)
 await code(web,{...form,fields:{...form.fields,['Correo del cliente']:'x%0d%0a@example.invalid'}},400)
 await code(web,{...form,to:'other@example.invalid'},200)
 assert.equal(mail.toAddress,lib.from);assert.equal(mail.fromAddress,lib.from);assert.equal(mail.mailFormat,'html')
 assert.ok(mail.content.includes('mailto:'+b.to)&&mail.content.includes('Responder al cliente')&&mail.content.includes('&lt;img src=x&gt;')&&!mail.content.includes('<img')&&!mail.attachments)
 await code(web,form,200);assert.equal(counts.zoho,3)
 let file=Buffer.alloc(5000000);file.write('ffd8ff','hex');file.write('ffd9',4999998,'hex')
 form.id=crypto.randomUUID()
 await code(web,{id:form.id,action:'stage',file:file.subarray(0,2100000).toString('base64')},200)
 await code(web,{id:form.id,action:'stage',file:file.subarray(0,2100000).toString('base64')},200)
 const chunks=[...records].filter(([k])=>k.startsWith('mailServer/v1/birthMailOperations/part-'))
 assert.equal(chunks.length,3)
 assert.ok(chunks.every(([,v])=>v.expiresAt.toMillis()>Date.now()))
 await code(web,{...form,staged:true,file:file.subarray(2100000).toString('base64')},200)
 assert.ok(upload.equals(file));assert.equal(counts.zoho,4);assert.equal(counts.tokens,1)
 form.id=crypto.randomUUID()
 await code(web,{id:form.id,action:'stage',file:file.subarray(0,2100000).toString('base64')},200)
 await code(web,{...form,staged:true,file:Buffer.alloc(2900001).toString('base64')},413)
 assert.equal([...records.keys()].filter(k=>k.startsWith('mailServer/v1/birthMailOperations/part-')).length,0)
 for(let i=0;i<6;i++)await call(web,form)
 await code(web,form,429)
 const prefix='mailServer/v1/birthMailOperations/'
 const ops=[...records].filter(([key])=>key.startsWith('mailServer/'))
 assert.ok(ops.some(([,v])=>v.messageId)&&ops.some(([,v])=>v.sent)&&ops.some(([,v])=>v.count))
 for(const [key,v] of ops){
  assert.ok(key.startsWith(prefix))
  assert.equal('expiresAt' in v,key.startsWith(prefix+'rate-'))
 }
 const realNow=Date.now
 try{
  Date.now=()=>realNow()+3600001
  const {prepare}=req('./server/zoho.cjs')
  await Promise.all([prepare(),prepare(),prepare()])
  assert.equal(counts.tokens,2)
 }finally{Date.now=realNow}
 console.log('PASS public: forced recipient, mailto, spam, dedup, 5MB, exact attachment, rate')
})
