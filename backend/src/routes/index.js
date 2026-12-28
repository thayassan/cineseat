const booking=require('../controllers/booking'),account=require('../controllers/account'),films=require('../services/films'),{ok,HttpError}=require('../utils/respond');
const admin=require('../controllers/admin');
module.exports=async ctx=>{const{req,res,url,cfg,limit}=ctx,route=req.method+' '+url.pathname;
 limit(cfg,req,'all',300,60000);
 if(route==='GET /api/health')return ok(res,{status:'ok'});
 if(route==='GET /api/films'){const {data,error}=await ctx.supabase.db.from('films').select('*').eq('hidden',false).eq('active',true);return ok(res,{films:error||!data?.length&&!cfg.prod?films.list():data||[]})}
 if(route==='GET /api/catalog'){const org=cfg.organizationId;let fq=ctx.supabase.db.from('films').select('*').eq('hidden',false).eq('active',true),hq=ctx.supabase.db.from('halls').select('id,name,rows,prices,cinema_name').eq('active',true),sq=ctx.supabase.db.from('shows').select('id,film_id,hall_id,show_date,time_label').eq('active',true).eq('cancelled',false);if(org){fq=fq.eq('organization_id',org);hq=hq.eq('organization_id',org);sq=sq.eq('organization_id',org)}const [{data:fs,error:fe},{data:hs,error:he},{data:ss,error:se}]=await Promise.all([fq,hq,sq]);const dbFilms=fs||[],hasImages=dbFilms.some(f=>f.poster||f.image);return ok(res,{films:fe||!hasImages&&!cfg.prod?films.list():dbFilms,halls:hs||[],shows:ss||[],error:fe||he||se? 'Catalogue is temporarily unavailable.':null})}
 if(route==='GET /api/taken')return booking.taken(ctx);
 if(route==='POST /api/book'){limit(cfg,req,'book',20,600000);return booking.book(ctx)}
 if(url.pathname.startsWith('/api/admin/'))return admin(ctx);
 const a=/^POST \/api\/account\/(code|verify|me|update|logout|delete)$/.exec(route);
 if(a){if(a[1]==='code'||a[1]==='verify')limit(cfg,req,'auth',15,600000);return account(ctx,a[1])}
 throw new HttpError(404,'Not found.')};
