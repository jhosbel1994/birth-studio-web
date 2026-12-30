const {access}=require('../server/led-auth.cjs')
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store')
 const {VERCEL_ENV:env,VERCEL_GIT_COMMIT_REF:branch}=process.env
 const production=env==='production'&&branch==='main'
 const preview=env==='preview'&&branch==='feature/led-banda'
 if(req.method!=='GET'||!(production||preview))return res.status(404).end()
 const status=await access(req).catch(()=>503)
 if(status!==200)return res.status(status).end()
 try{
  const data=require('../server/led-package.cjs').unpack(process.env.BIRTH_LED_V24,process.env.BIRTH_LED_V25,'1bf690d31de22c827ffbc16ab08f047e00e4fd7b9908873e947dd7f5882d666c')
  return res.status(200).json({payload:data.toString('base64')})
 }catch{return res.status(503).end()}
}
