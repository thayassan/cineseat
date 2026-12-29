const test=require('node:test'),assert=require('node:assert'),app=require('../src/app'),loadEnv=require('../src/config/env');
const {checkinError}=require('../src/utils/checkin');
const {canViewTicket}=require('../src/controllers/ticket');
const cfg=loadEnv({...process.env,NODE_ENV:'test'});
test('API boundary: health, CORS, auth and admin protection',async t=>{
 const server=app(cfg).listen(0);t.after(()=>server.close());
 const base='http://localhost:'+server.address().port,origin='http://localhost:5173';
 const call=async(path,body,headers={})=>{const r=await fetch(base+path,body?{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)}:{headers:{Origin:origin,...headers}});return{status:r.status,cors:r.headers.get('access-control-allow-origin'),json:await r.json()}};
 assert.equal((await call('/api/health')).json.data.status,'ok');
 assert.equal((await call('/api/health',null,{Origin:'https://evil.example'})).cors,null);
 assert.equal((await call('/api/book',{film:'king',show:'1830',adult:1,child:0,seats:['B1'],email:'a@b.lk'})).status,401);
 assert.equal((await call('/api/admin/access')).status,401);
});
test('production settings are validated',()=>{
 assert.throws(()=>loadEnv({NODE_ENV:'production'}));
 assert.throws(()=>loadEnv({NODE_ENV:'production',FRONTEND_ORIGINS:'*'}));
 assert.throws(()=>loadEnv({TMDB_KEY:'wrong'}));
});
test('ticket check-in rules',()=>{
 const today='2026-12-28';
 assert.equal(checkinError({cancelled:false,checked_in_at:null},today,today),null);
 assert.equal(checkinError(null,today,today),'Ticket not found.');
 assert.equal(checkinError({cancelled:true},today,today),'This booking was cancelled.');
 assert.equal(checkinError({cancelled:false,checked_in_at:'now'},today,today),'This ticket has already been checked in.');
 assert.equal(checkinError({cancelled:false,checked_in_at:null},'2026-12-29',today),'This ticket can only be checked in on its show date.');
});
test('write methods require the configured origin',async t=>{
 const server=app(cfg).listen(0);t.after(()=>server.close());
 const base='http://localhost:'+server.address().port;
 for(const method of ['PATCH','PUT','DELETE']){const r=await fetch(base+'/api/health',{method,headers:{Origin:'https://evil.example'}});assert.equal(r.status,403)}
});
test('unknown admin resources and methods are rejected before database access',async t=>{
 const server=app(cfg).listen(0);t.after(()=>server.close());
 const base='http://localhost:'+server.address().port;
 const unknown=await fetch(base+'/api/admin/not-a-table',{headers:{Origin:'http://localhost:5173'}});assert.equal(unknown.status,405);
 const wrong=await fetch(base+'/api/admin/reports',{method:'POST',headers:{Origin:'http://localhost:5173','Content-Type':'application/json'},body:'{}'});assert.equal(wrong.status,405);
});
test('refresh and private tickets require a session',async t=>{
 const server=app(cfg).listen(0);t.after(()=>server.close());
 const base='http://localhost:'+server.address().port,headers={Origin:'http://localhost:5173'};
 assert.equal((await fetch(base+'/api/account/refresh',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}'})).status,401);
 assert.equal((await fetch(base+'/api/ticket/CS-NOT-REAL',{headers})).status,401);
});
test('ticket ownership and cinema staff authorization',()=>{
 const booking={user_id:'customer-a',organization_id:'cinema-a'};
 assert.equal(canViewTicket(booking,{id:'customer-a'},null),true);
 assert.equal(canViewTicket(booking,{id:'staff-a'},{organization_id:'cinema-a'}),true);
 assert.equal(canViewTicket(booking,{id:'customer-b'},null),false);
 assert.equal(canViewTicket(booking,{id:'staff-b'},{organization_id:'cinema-b'}),false);
});
