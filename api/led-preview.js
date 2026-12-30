const {authorize}=require('../server/mail.cjs')
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store')
 if(req.method!=='GET'||process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feature/birth-led-lab')return res.status(404).end()
 try{await authorize(req)}catch{return res.status(403).end()}
 const gzip=process.env.BIRTH_LED_PREVIEW
 if(!gzip)return res.status(503).end()
 return res.status(200).json({gzip})
}