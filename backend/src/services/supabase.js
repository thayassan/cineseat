const {createClient}=require('@supabase/supabase-js');
const stub=()=>({auth:{getUser:async()=>({data:{user:null},error:new Error('Supabase is not configured.')}),signInWithOtp:async()=>({data:null,error:new Error('Supabase is not configured.')}),verifyOtp:async()=>({data:null,error:new Error('Supabase is not configured.')})},from:()=>({select(){return this},eq(){return this},limit(){return this},maybeSingle:async()=>({data:null,error:null}),single:async()=>({data:null,error:null})}),rpc:async()=>({data:null,error:new Error('Supabase is not configured.')})});
module.exports=cfg=>{if(!cfg.supabaseUrl||!cfg.supabaseAnonKey)return{auth:stub(),admin:stub(),db:stub(),client:()=>stub()};return{
 auth:createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{auth:{persistSession:false,autoRefreshToken:false}}),
 admin:createClient(cfg.supabaseUrl,cfg.supabaseServiceRoleKey||cfg.supabaseAnonKey,{auth:{persistSession:false,autoRefreshToken:false}}),
 db:createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{auth:{persistSession:false,autoRefreshToken:false}}),
 client(token){return createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{global:{headers:{Authorization:'Bearer '+token}},auth:{persistSession:false,autoRefreshToken:false}})}
};};
