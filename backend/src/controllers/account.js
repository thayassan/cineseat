const {ok,fail}=require('../utils/respond'),{readJson}=require('../middleware/security'),{tokenOf}=require('../middleware/auth');
const cookie=(cfg,v,age)=>`sid=${v||''}; HttpOnly; Path=/; Max-Age=${age}; SameSite=${cfg.sameSite}${cfg.prod?'; Secure':''}`;
const email=v=>String(v||'').trim().toLowerCase();
module.exports=async({req,res,cfg,supabase},action)=>{const body=req.method==='GET'?{}:await readJson(req),token=tokenOf(req),client=token?supabase.client(token):null;
 if(action==='code'){const e=email(body.email);if(!/^\S+@\S+\.\S+$/.test(e))return fail(res,400,'Enter a valid email.');const {error}=await supabase.auth.auth.signInWithOtp({email:e,options:{shouldCreateUser:true}});if(error)return fail(res,400,error.message);return ok(res,{sent:true})}
 if(action==='verify'){const e=email(body.email),code=String(body.code||''),{data,error}=await supabase.auth.auth.verifyOtp({email:e,token:code,type:'email'});if(error)return fail(res,400,error.message);res.setHeader('Set-Cookie',cookie(cfg,data.session.access_token,604800));return ok(res,{ok:true})}
 if(!client)return fail(res,401,'Please sign in.',{signedOut:true});const {data:{user},error:ue}=await client.auth.getUser();if(ue||!user)return fail(res,401,'Please sign in.',{signedOut:true});
 if(action==='update'){const {error}=await client.from('profiles').upsert({id:user.id,name:String(body.name||'').slice(0,60),mobile:String(body.mobile||'').slice(0,15)});if(error)return fail(res,400,error.message);return ok(res,{saved:true})}
 if(action==='logout'||action==='delete'){res.setHeader('Set-Cookie',cookie(cfg,'',0));return ok(res,{signedOut:true})}
 const [{data:p},{data:bs}]=await Promise.all([client.from('profiles').select('name,mobile').eq('id',user.id).maybeSingle(),client.from('bookings').select('code,email,total,created_at,show_id,booking_seats(seat_id)').eq('user_id',user.id).order('created_at',{ascending:false})]);
 return ok(res,{email:user.email,name:p?.name||'',mobile:p?.mobile||'',bookings:(bs||[]).map(b=>({code:b.code,email:b.email,total:b.total,date:b.created_at.slice(0,10),time:b.show_id,seats:(b.booking_seats||[]).map(s=>s.seat_id)}))});};
