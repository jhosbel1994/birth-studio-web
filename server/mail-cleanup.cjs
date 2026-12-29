'use strict'
const path='mailServer/v1/birthMailOperations'
const temporary=/^(?:part-[a-f0-9]{64}[012]|rate-[a-f0-9]{64})$/

// Fetch only expiration metadata. A concurrent rewrite invalidates the batch.
async function sweep(db,scheduled=false){
 const cutoff=new Date()
 const size=scheduled?100:6
 const pages=scheduled?30:1
 let removed=0
 for(let n=0;n<pages;n++){
  const {docs}=await db.collection(path).where('expiresAt','<=',cutoff)
   .orderBy('expiresAt').select('expiresAt').limit(size).get()
  const batch=db.batch()
  let count=0
  for(const row of docs){
   const expires=row.get('expiresAt')?.toMillis?.()
   if(!temporary.test(row.id)||row.ref.path!==path+'/'+row.id||!row.updateTime||
      !Number.isFinite(expires)||expires>cutoff.getTime())continue
   batch.delete(row.ref,{lastUpdateTime:row.updateTime})
   count++
  }
  if(!count)break
  await batch.commit()
  removed+=count
  if(docs.length<size)break
 }
 return removed
}
let next=0
async function opportunistic(db){
 if(Date.now()<next)return
 next=Date.now()+60000
 try{await sweep(db)}catch{console.warn('Mail cleanup deferred')}
}
module.exports={sweep,opportunistic}
