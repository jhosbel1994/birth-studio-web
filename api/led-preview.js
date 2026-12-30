const {access}=require('../server/led-auth.cjs')
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store')
 const {VERCEL_ENV:env,VERCEL_GIT_COMMIT_REF:branch}=process.env
 const production=env==='production'&&branch==='main'
 const preview=env==='preview'&&branch==='feature/led-optica'
 if(req.method!=='GET'||!(production||preview))return res.status(404).end()
 const status=await access(req).catch(()=>503)
 if(status!==200)return res.status(status).end()
 try{
  const data=require('../server/led-package.cjs').unpack(process.env.BIRTH_LED_V24,process.env.BIRTH_LED_V25,'48f8425435d4536eda1d8b26d2adde1aad08c14e59ce270980b30327aead4d84')
  return res.status(200).json({payload:data.toString('base64')})
 }catch{return res.status(503).end()}
}
