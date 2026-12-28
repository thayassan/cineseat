const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),os=require('os'),path=require('path');
const loadEnv=require('../src/config/env'),app=require('../src/app');
test('API: booking, sign-in, permissions, database, CORS',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cs-')),cfg=loadEnv({NODE_ENV:'test',DATA_DIR:dir});
 const server=app(cfg).listen(0);t.after(()=>{server.close();fs.rmSync(dir,{recursive:true})});
 const base='http://localhost:'+server.address().port,origin='http://localhost:5173';
 const call=async(url,body,headers={})=>{const r=await fetch(base+url,body?{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)}:{headers});return{status:r.status,cookie:r.headers.get('set-cookie'),cors:r.headers.get('access-control-allow-origin'),...await r.json()}};
 assert.equal((await call('/api/health')).data.status,'ok');
 const order={film:'king',show:'1830',adult:1,child:0,seats:['B1'],email:'a@b.lk'};
 assert.equal((await call('/api/book',order)).data.total,1400);
 assert.equal((await call('/api/book',order)).status,409);
 assert.ok(fs.readFileSync(path.join(dir,'bookings.json'),'utf8').includes('B1'));
 assert.equal((await call('/api/book',order,{Origin:'https://evil.example'})).status,403);
 assert.equal((await call('/api/health',null,{Origin:'https://evil.example'})).cors,null);
 assert.equal((await call('/api/taken?key=__proto__')).status,400);
 assert.equal((await call('/api/account/me',{})).status,401);
 let code;const log=console.log;console.log=m=>{code=String(m).match(/\d{6}/)?.[0]??code};
 await call('/api/account/code',{email:'a@b.lk'});console.log=log;
 const signed=await call('/api/account/verify',{email:'a@b.lk',code});
 assert.match(signed.cookie,/HttpOnly/);
 const me=await call('/api/account/me',{},{Cookie:signed.cookie.split(';')[0]});
 assert.equal(me.data.email,'a@b.lk');
});
test('production settings are validated',()=>{
 assert.throws(()=>loadEnv({NODE_ENV:'production'}));
 assert.throws(()=>loadEnv({NODE_ENV:'production',FRONTEND_ORIGINS:'*'}));
 assert.throws(()=>loadEnv({TMDB_KEY:'wrong'}));
});
