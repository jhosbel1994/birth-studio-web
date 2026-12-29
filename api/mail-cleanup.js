'use strict'
const {timingSafeEqual}=require('node:crypto')
const {getAdminDb}=require('../server/mail.cjs')
const {sweep}=require('../server/mail-cleanup.cjs')
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 if(req.method!=='GET')return res.status(405).end()
 const secret=process.env.CRON_SECRET
 const provided=Buffer.from(req.headers.authorization||'')
 const expected=Buffer.from('Bearer '+secret)
 if(!secret||secret.length<32||provided.length!==expected.length||!timingSafeEqual(provided,expected))
  return res.status(401).end()
 try{return res.status(200).json({removed:await sweep(getAdminDb(),true)})}
 catch{return res.status(503).json({error:'cleanup_failed'})}
}
