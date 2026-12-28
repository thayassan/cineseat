const {createClient}=require('@supabase/supabase-js');
module.exports=cfg=>({
 auth:createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{auth:{persistSession:false,autoRefreshToken:false}}),
 admin:createClient(cfg.supabaseUrl,cfg.supabaseServiceRoleKey||cfg.supabaseAnonKey,{auth:{persistSession:false,autoRefreshToken:false}}),
 db:createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{auth:{persistSession:false,autoRefreshToken:false}}),
 client(token){return createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{global:{headers:{Authorization:'Bearer '+token}},auth:{persistSession:false,autoRefreshToken:false}})}
});
