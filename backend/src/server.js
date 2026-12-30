const loadEnv=require('./config/env');
let cfg;try{cfg=loadEnv()}catch(e){console.error(e.message);process.exit(1)}
require('./services/films').start(cfg.tmdbKey);
require('./services/tickets').start(require('./services/supabase')(cfg).admin);
require('./app')(cfg).listen(cfg.port,()=>console.log('API on port '+cfg.port));
