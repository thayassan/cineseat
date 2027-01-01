const loadEnv=require('./config/env');
let cfg;try{cfg=loadEnv()}catch(e){console.error(e.message);process.exit(1)}
require('./services/films').start(cfg.tmdbKey);
const admin=require('./services/supabase')(cfg).admin;
require('./services/tickets').start(admin);
require('./services/plan-mail').start(admin,cfg.origins[0]);
require('./app')(cfg).listen(cfg.port,()=>console.log('API on port '+cfg.port));
