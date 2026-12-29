'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {sweep,opportunistic}=require('../server/mail-cleanup.cjs')
const handler=require('../api/mail-cleanup.js')
const base='mailServer/v1/birthMailOperations'
const key='a'.repeat(64)
function mock(rows){
 const deleted=[]
 let size
 const db={
  collection(path){assert.equal(path,base);return this},
  where(field,op,cut){assert.equal(field,'expiresAt');assert.equal(op,'<=');assert.ok(cut instanceof Date);return this},
  orderBy(field){assert.equal(field,'expiresAt');return this},
  select(field){assert.equal(field,'expiresAt');return this},
  limit(n){size=n;return this},
  get(){return {docs:rows.splice(0,size)}},
  batch(){return {delete(ref,cond){assert.equal(cond.lastUpdateTime,42);deleted.push(ref.path)},async commit(){}}}
 }
 return {db,deleted}
}
const row=(id,ms,path=base)=>({id,ref:{path:path+'/'+id},updateTime:42,get:()=>ms==null?undefined:{toMillis:()=>ms}})
test('Only expired fragments and counters at the exact server path',async()=>{
 const {db,deleted}=mock([row('part-'+key+'0',1),row('rate-'+key,1),row('rate-'+key,Date.now()+3600000),row('part-'+key+'1',null),row(key,1),row('web-'+key,1),row('rate-'+key,1,'clients/other'),row('part-'+key+'3',1)])
 assert.equal(await sweep(db,true),2)
 assert.deepEqual(deleted,[base+'/part-'+key+'0',base+'/rate-'+key])
})
test('Sweeps are bounded and opportunistic calls throttled',async()=>{
 const rows=Array.from({length:3100},(_,i)=>row('rate-'+i.toString(16).padStart(64,'0'),1))
 const {db,deleted}=mock(rows)
 await opportunistic(db);await opportunistic(db)
 assert.equal(deleted.length,6)
 assert.equal(await sweep(db,true),3000)
})
test('Cron fails closed before database access',async()=>{
 const res={setHeader(){},status(n){this.code=n;return this},end(){}}
 delete process.env.CRON_SECRET
 await handler({method:'GET',headers:{authorization:'Bearer undefined'}},res);assert.equal(res.code,401)
 process.env.CRON_SECRET='z'.repeat(48)
 await handler({method:'GET',headers:{authorization:'Bearer '+'a'.repeat(48)}},res);assert.equal(res.code,401)
 await handler({method:'POST',headers:{}},res);assert.equal(res.code,405)
})
