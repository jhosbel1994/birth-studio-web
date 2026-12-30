const {gunzipSync,brotliDecompressSync}=require('node:zlib')
const {createHash}=require('node:crypto')
// Reuse the existing private release to stay below the deployment environment limit.
// Both inputs remain server-only. Verify the reconstructed bytes before delivery.
function unpack(base,delta,expected){
 const old=gunzipSync(Buffer.from(base,'base64'),{maxOutputLength:150000})
 const parts=JSON.parse(brotliDecompressSync(Buffer.from(delta,'base64'),{maxOutputLength:200000}))
 const data=Buffer.concat(parts.map(item=>typeof item==='string'?Buffer.from(item,'base64'):old.subarray(item[0],item[0]+item[1])))
 if(createHash('sha256').update(data).digest('hex')!==expected)throw new Error('LED package mismatch')
 return data
}
module.exports={unpack}
