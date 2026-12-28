const http=require('http');
const route=require('./routes'),openStore=require('./models/store'),accountService=require('./services/account'),{cors,limiter}=require('./middleware/security'),{fail,HttpError}=require('./utils/respond');
module.exports=cfg=>{
 const supabase=require('./services/supabase')(cfg),limit=limiter();
 return http.createServer(async(req,res)=>{try{
  cors(cfg,req,res);if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
  await route({req,res,url:new URL(req.url,'http://x'),cfg,supabase,limit});
 }catch(e){if(e instanceof HttpError)return fail(res,e.status,e.message,e.data);console.error('Request failed:',e.name);if(!res.headersSent)fail(res,500,'Something went wrong.')}});
};
