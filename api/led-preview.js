const {authorize}=require('../server/mail.cjs')
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store')
 const {VERCEL_ENV:env,VERCEL_GIT_COMMIT_REF:branch}=process.env
 const production=env==='production'&&branch==='main'
 const preview=env==='preview'&&branch==='feature/birth-led-lab'
 if(req.method!=='GET'||!(production||preview))return res.status(404).end()
 try{await authorize(req)}catch{return res.status(403).end()}
 const gzip=production?process.env.BIRTH_LED_V24:process.env.BIRTH_LED_PREVIEW
 if(!gzip)return res.status(503).end()
 return res.status(200).json({gzip})
}