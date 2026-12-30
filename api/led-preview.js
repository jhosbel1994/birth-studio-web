const {access}=require('../server/led-auth.cjs')
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store')
 const {VERCEL_ENV:env,VERCEL_GIT_COMMIT_REF:branch}=process.env
 const production=env==='production'&&branch==='main'
 const preview=env==='preview'&&branch==='feature/led-cm'
 if(req.method!=='GET'||!(production||preview))return res.status(404).end()
 const status=await access(req).catch(()=>503)
 if(status!==200)return res.status(status).end()
 try{
  const data=require('../server/led-package.cjs').unpack(process.env.BIRTH_LED_V24,process.env.BIRTH_LED_V25,'af2236374cc1095ec628112978cfac2d7d301016b963d4c65628cf1fe9df98b5')
  return res.status(200).json({payload:data.toString('base64')})
 }catch{return res.status(503).end()}
}
