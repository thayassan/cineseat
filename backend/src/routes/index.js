const booking=require('../controllers/booking'),account=require('../controllers/account'),films=require('../services/films'),{ok,HttpError}=require('../utils/respond');
const admin=require('../controllers/admin');
module.exports=async ctx=>{const{req,res,url,cfg,limit}=ctx,route=req.method+' '+url.pathname;
 limit(cfg,req,'all',300,60000);
 if(route==='GET /api/health')return ok(res,{status:'ok'});
 if(route==='GET /api/films')return ok(res,{films:films.list()});
 if(route==='GET /api/taken')return booking.taken(ctx);
 if(route==='POST /api/book'){limit(cfg,req,'book',20,600000);return booking.book(ctx)}
 if(url.pathname.startsWith('/api/admin/'))return admin(ctx);
 const a=/^POST \/api\/account\/(code|verify|me|update|logout|delete)$/.exec(route);
 if(a){if(a[1]==='code'||a[1]==='verify')limit(cfg,req,'auth',15,600000);return account(ctx,a[1])}
 throw new HttpError(404,'Not found.')};
