const test=require('node:test')
const assert=require('node:assert/strict')
const mail=require.resolve('../server/mail.cjs')
let valid=false
require.cache[mail]={exports:{authorize:async()=>{if(!valid)throw Error()}}}
const handle=require('../api/led-preview.js')
test('LED Lab only serves the protected module to authorized team sessions',async()=>{
 const env=process.env
 const get=async(method='GET')=>{
  let result={}
  await handle({method},{setHeader(k,v){result[k]=v},status(code){result.code=code;return this},end(){},json(d){result.data=d}})
  assert.equal(result['Cache-Control'],'private, no-store')
  return result
 }
 env.VERCEL_ENV='production'
 env.VERCEL_GIT_COMMIT_REF='feature/birth-led-lab'
 assert.equal((await get()).code,404)
 env.VERCEL_ENV='preview'
 assert.equal((await get()).code,403)
 valid=true
 delete env.BIRTH_LED_PREVIEW
 assert.equal((await get()).code,503)
 env.BIRTH_LED_PREVIEW='mock'
 assert.equal((await get()).data.gzip,'mock')
 assert.equal((await get('POST')).code,404)
 env.VERCEL_GIT_COMMIT_REF='main'
 assert.equal((await get()).code,404)
 env.VERCEL_ENV='production'
 valid=false
 assert.equal((await get()).code,403)
 valid=true
 assert.equal((await get()).code,503)
 env.BIRTH_LED_V24='prod-mock'
 assert.equal((await get()).data.gzip,'prod-mock')
 assert.equal((await get('POST')).code,404)
})
